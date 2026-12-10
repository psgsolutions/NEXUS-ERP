import { normalizeRecipe } from "./service-recipe";
import { DEFAULT_VAT_RATE, divRound, fromSatang, percentOfSatang, rateBp, roundBaht, splitVatInclusiveSatang, toSatang, vatOnBaseSatang } from "./money";
import { THAI_DEFAULTS } from "./company-settings";
/**
 * ยอดเอกสารซื้อ/ขายจากรายการ — server คำนวณซ้ำเสมอ (ไม่เชื่อตัวเลขจากหน้าจอ)
 * ใช้กับ ใบขอซื้อ / ใบสั่งซื้อ / ใบสั่งขาย
 */

export type VatMode = "exclusive" | "inclusive" | "none";

/** รับค่ารูปแบบต่าง ๆ ที่หน้าจอใช้ (Exclusive / exclude / Exclude VAT / EXCLUSIVE ...) */
export function normalizeVatMode(v: any): VatMode {
  const s = String(v ?? "").toLowerCase();
  if (s.startsWith("incl")) return "inclusive";
  if (s.startsWith("none") || s.startsWith("non") || s === "no" || s === "novat") return "none";
  return "exclusive";
}

const num = (v: any) => {
  const n = Number(typeof v === "string" ? v.replace(/,/g, "") : v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = roundBaht;
const str = (v: any, max = 300) => String(v ?? "").trim().slice(0, max);

/** ส่วนลดของบรรทัด: discountType/discountValue หรือรูปแบบเก่า "10%" / จำนวนเงิน */
export function lineDiscount(it: any): number {
  const gross = Math.max(0, num(it.qty)) * Math.max(0, num(it.price));
  if (it.discountType || it.discountValue !== undefined) {
    const v = Math.max(0, num(it.discountValue));
    return Math.min(gross, it.discountType === "AMOUNT" ? v : gross * (v / 100));
  }
  const s = str(it.discount);
  if (!s) return 0;
  return Math.min(gross, s.endsWith("%") ? gross * (num(s.slice(0, -1)) / 100) : Math.max(0, num(s)));
}

/** ทำความสะอาดรายการ (เก็บเฉพาะฟิลด์ที่ใช้) — ตัดหัวข้อกลุ่มและบรรทัดจำนวน 0 ออก */
export function sanitizeLines(raw: any, max = 300, whtRates: readonly number[] = THAI_DEFAULTS.whtRates): any[] {
  return (Array.isArray(raw) ? raw : []).slice(0, max)
    .filter((it: any) => it && it.itemType !== "GROUP_HEADER" && num(it.qty) > 0)
    .map((it: any, i: number) => ({
      lineNo: i + 1,
      productId: it.productId ? str(it.productId, 120) : null,
      sku: str(it.sku, 120),
      name: str(it.name || it.productName, 300),
      details: str(it.details || it.description, 2000),
      itemType: str(it.itemType || "PRODUCT", 30).toUpperCase(),
      qty: r2(num(it.qty)),
      unit: str(it.unit || it.uom || "ชิ้น", 30),
      price: r2(Math.max(0, num(it.price ?? it.unitPrice))),
      cost: r2(Math.max(0, num(it.cost ?? it.costPrice))),
      discountType: it.discountType === "AMOUNT" ? "AMOUNT" : "PERCENT",
      discountValue: r2(Math.max(0, num(it.discountValue ?? (str(it.discount).endsWith("%") ? str(it.discount).slice(0, -1) : 0)))),
      whtRate: whtRates.includes(num(it.whtRate)) ? num(it.whtRate) : 0,
      isOptional: !!it.isOptional,
      // สูตรงานบริการ: วัสดุต่อหน่วย (เบิกตอนส่งของ = สูตร × จำนวน)
      recipe: str(it.itemType).toUpperCase() === "SERVICE" ? normalizeRecipe(it.recipe) : null,
      // BOM: ราคาที่ปรับเอง (ไม่ให้ราคาตาม markup ทับ) / บรรทัดเหมาส่วนต่างปัดทั้งงาน — ส่งต่อ QT → SO → ใบแจ้งหนี้
      ...(it.priceManual ? { priceManual: true } : {}),
      ...(it.bomRounding ? { bomRounding: true } : {}),
    }))
    .filter((it) => it.name);
}

export interface DocTotals {
  gross: number;        // ก่อนส่วนลด
  discount: number;
  afterDiscount: number;
  subTotal: number;     // ก่อน VAT
  vatAmount: number;
  grandTotal: number;   // รวม VAT
  whtAmount: number;    // ภาษีหัก ณ ที่จ่าย (คิดจากยอดก่อน VAT)
  netPayable: number;   // grandTotal − WHT
  cost: number;
}

/**
 * whtRate: อัตราหัก ณ ที่จ่ายทั้งเอกสาร · "lines" = ใช้อัตรารายบรรทัด (line.whtRate) เช่น ค่าบริการ 3% ในใบเดียวกับสินค้า (ใบสั่งขาย)
 * docDiscount: ส่วนลดท้ายบิล (บาท) หักก่อนคิด VAT — กระจายตามสัดส่วนเมื่อคิดหัก ณ ที่จ่ายรายบรรทัด
 * vatRate: อัตรา VAT (%) ของบริษัท (settings.vatRate) ไม่ส่ง = 7%
 */
export function computeDocTotals(lines: any[], vatMode: VatMode, whtRate: number | "lines" = 0, docDiscount = 0, vatRate: number = DEFAULT_VAT_RATE): DocTotals {
  // ยอดรวมรายการคำนวณแบบเดิม (ไม่ปัดรายบรรทัด) แล้วแปลงเป็นสตางค์ครั้งเดียว — VAT / หัก ณ ที่จ่าย / ยอดสุทธิ
  // คำนวณจากสตางค์ (จำนวนเต็ม) ทั้งหมด จึงไม่เพี้ยนจากทศนิยมลอยตัว และ ยอดรวม = ก่อน VAT + VAT พอดีเสมอ (src/lib/money.ts)
  const counted = lines.filter((l) => !l.isOptional);
  const grossF = counted.reduce((s, l) => s + num(l.qty) * num(l.price), 0);
  const lineDiscF = counted.reduce((s, l) => s + lineDiscount(l), 0);
  const beforeDocF = Math.max(0, grossF - lineDiscF);
  const docDiscF = Math.min(beforeDocF, Math.max(0, num(docDiscount)));
  const afterDiscount = toSatang(Math.max(0, beforeDocF - docDiscF));
  let subTotal = afterDiscount, vatAmount = 0, grandTotal = afterDiscount;
  if (vatMode === "exclusive") { vatAmount = vatOnBaseSatang(afterDiscount, vatRate); grandTotal = afterDiscount + vatAmount; }
  else if (vatMode === "inclusive") { const split = splitVatInclusiveSatang(afterDiscount, vatRate); subTotal = split.base; vatAmount = split.vat; }
  let whtAmount = 0;
  if (whtRate !== "lines") {
    whtAmount = percentOfSatang(subTotal, Math.max(0, num(whtRate)));
  } else {
    // Σ ยอดบรรทัด × อัตรา × (หลังส่วนลดท้ายบิล ÷ ก่อนส่วนลดท้ายบิล) [÷ (1 + VAT%) ถ้ารวม VAT]
    // ยอดบรรทัดเก็บละเอียด 1/10,000 สตางค์ (ไม่ปัดรายบรรทัด) แล้วหารเป็นเศษส่วนจำนวนเต็ม ปัดครั้งเดียว
    const inclusive = vatMode === "inclusive";
    let weighted = BigInt(0), beforeDoc = BigInt(0);
    for (const l of counted) {
      const lineNet = toFine(Math.max(0, num(l.qty) * num(l.price) - lineDiscount(l)));
      beforeDoc += lineNet;
      weighted += lineNet * BigInt(rateBp(Math.max(0, num(l.whtRate))));
    }
    if (beforeDoc > BigInt(0)) {
      const numerator = weighted * BigInt(afterDiscount) * BigInt(inclusive ? 10000 : 1);
      const denominator = BigInt(10000) * beforeDoc * BigInt(inclusive ? 10000 + rateBp(vatRate) : 1);
      whtAmount = divRound(numerator, denominator);
    }
  }
  return {
    gross: roundBaht(grossF), discount: roundBaht(lineDiscF + docDiscF), afterDiscount: fromSatang(afterDiscount),
    subTotal: fromSatang(subTotal), vatAmount: fromSatang(vatAmount), grandTotal: fromSatang(grandTotal),
    whtAmount: fromSatang(whtAmount), netPayable: fromSatang(grandTotal - whtAmount),
    cost: roundBaht(counted.reduce((s, l) => s + num(l.qty) * num(l.cost), 0)),
  };
}

/** บาท → หน่วย 1/10,000 สตางค์ (BigInt) สำหรับยอดบรรทัดที่ยังไม่ปัด */
function toFine(baht: number): bigint {
  return BigInt(Math.round(Number((baht * 1e6).toPrecision(15))));
}
