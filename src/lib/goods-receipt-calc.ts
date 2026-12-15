/**
 * คำนวณใบรับสินค้า: ราคาทุนจากใบสั่งซื้อ หน่วยที่รับ และยอดตัวอย่างก่อนบันทึก
 * หน้าจอและ /api/inventory/goods-receipt ใช้ชุดเดียวกัน ตัวเลขบนจอจึงตรงกับที่บันทึก
 */
import { lineDiscount } from "@/lib/doc-totals";
import { roundBaht } from "@/lib/money";
import { lineBaseQty, lineUnitFields, productUnitChain, rateOf, unitsEnabled } from "@/lib/product-units";
import { spreadOtherCosts } from "@/lib/stock-lots";
import { stockText } from "@/lib/stock-packs";

type Doc = Record<string, any>;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const clean = (v: unknown) => String(v ?? "").trim();

/** ราคาทุนต่อหน่วยในใบสั่งซื้อ (หลังส่วนลดบรรทัด ก่อน VAT เป็นบาท) · null = ไม่พบบรรทัดหรือจำนวนเป็น 0 */
export function poLineUnitCost(po: Doc | null | undefined, idx: number, vatRate: number): number | null {
  const pi = (po?.items || [])[idx];
  if (!pi) return null;
  const qty = num(pi.qty ?? pi.qtyOrdered);
  if (qty <= 0) return null;
  const net = (qty * num(pi.price ?? pi.unitPrice) - lineDiscount(pi)) / qty;
  const inclusive = clean(po?.vatType).toLowerCase().startsWith("incl");
  const fx = num(po?.exchangeRate) || 1;
  return Math.round((inclusive ? (net * 100) / (100 + vatRate) : net) * fx * 10000) / 10000;
}

/** บรรทัดที่ยังรับไม่ครบของใบสั่งซื้อ สำหรับตารางหน้ารับสินค้า · หน่วยและราคาเป็นของใบสั่งซื้อ (เปลี่ยนหน่วยไม่ได้) */
export function receiptLinesFromPo(po: Doc, vatRate: number): Doc[] {
  return (po.items || [])
    .map((pi: Doc, idx: number) => {
      const cost = poLineUnitCost(po, idx, vatRate) ?? 0;
      return {
        id: `${po.id}-${idx}`,
        poLineIndex: idx,
        productId: pi.productId,
        sku: pi.sku,
        name: pi.name || pi.description,
        unit: pi.unit,
        uomConversionFactor: num(pi.uomConversionFactor) > 0 ? num(pi.uomConversionFactor) : 1,
        qty: Number(Math.max(0, num(pi.qty ?? pi.qtyOrdered) - num(pi.qtyReceived)).toPrecision(12)),
        price: cost,
        cost,
        itemType: pi.itemType || "PRODUCT",
      };
    })
    .filter((l: Doc) => l.qty > 0);
}

/**
 * ตรวจหน่วยของบรรทัดรับสินค้า · null = ใช้ได้ · ข้อความ = ห้ามบันทึก (ไม่เดาหน่วย)
 * poLine: บรรทัดในใบสั่งซื้อที่อ้าง — ต้องรับเป็นหน่วยเดียวกัน เพราะราคาและจำนวนค้างตั้งตามหน่วยนั้น
 */
export function receiptUnitError(product: Doc | null | undefined, line: Doc, poLine?: Doc | null): string | null {
  const unit = clean(line.unit), name = clean(line.name) || clean(product?.name) || "สินค้า";
  if (poLine) {
    const want = clean(poLine.unit);
    return unit && want && unit !== want ? `${name}: ใบสั่งซื้อสั่งเป็น "${want}" กรุณากรอกจำนวนรับเป็น "${want}" (ส่งมาเป็น "${unit}")` : null;
  }
  if (!unitsEnabled(product)) return null;
  const chain = productUnitChain(product);
  if (unit && rateOf(unit, chain)) return null;
  return `${name}: ${unit ? `ไม่มีหน่วย "${unit}"` : "ยังไม่ได้เลือกหน่วย"} เลือกได้: ${chain.map((l) => l.unit).reverse().join(", ")}`;
}

/**
 * ตรวจว่าสินค้าที่รับตรงกับบรรทัดในใบสั่งซื้อ · null = ใช้ได้ (ผู้ใช้ตัดสิน 2026-12-14: รับรุ่นแทนต้องแก้ใบสั่งซื้อก่อน)
 * บรรทัดใบสั่งซื้อที่ไม่ได้ผูกสินค้า (พิมพ์ชื่อเอง) เลือกสินค้าตอนรับได้
 */
export function receiptProductError(line: Doc, po: Doc | null | undefined): string | null {
  if (!po || line.poLineIndex === null || line.poLineIndex === undefined) return null;
  const poLine = (po.items || [])[Number(line.poLineIndex)];
  if (!poLine) return `${clean(line.name) || "สินค้า"}: ไม่พบบรรทัดนี้ในใบสั่งซื้อ กรุณาเลือกใบสั่งซื้อใหม่`;
  const want = clean(poLine.productId);
  if (!want || want === clean(line.productId)) return null;
  const ordered = clean(poLine.name) || clean(poLine.description) || clean(poLine.sku) || `รายการ ${Number(line.poLineIndex) + 1}`;
  return `สินค้าที่รับไม่ตรงกับใบสั่งซื้อ: สั่ง "${ordered}" แต่เลือกรับ "${clean(line.name) || clean(line.sku) || "สินค้าอื่น"}" ถ้าผู้ขายส่งรุ่นอื่นแทน กรุณาแก้ใบสั่งซื้อก่อน`;
}

export interface ReceiptLineSummary {
  line: Doc;
  qty: number;
  unit: string;
  /** ราคาซื้อต่อหน่วยที่รับ ก่อนกระจายต้นทุนอื่น */
  unitCost: number;
  /** ต้นทุนต่อหน่วยที่รับ หลังกระจายต้นทุนอื่น */
  landedCost: number;
  /** จำนวนที่จะเข้าคลัง เช่น "2 ขด" (total = "610 เมตร" เมื่อเป็นสินค้าหลายหน่วย) */
  stockIn: ReturnType<typeof stockText>;
  /** ข้อความเตือนสินค้าหรือหน่วย (ห้ามบันทึก) · null = ใช้ได้ */
  error: string | null;
}

export interface ReceiptSummary {
  lines: ReceiptLineSummary[];
  goodsCost: number;
  otherCosts: number;
  /** มูลค่าเข้าคลังรวม = ยอดที่ server บันทึก */
  totalCost: number;
}

/** มูลค่าใบรับ (บาท) จากจำนวนและต้นทุนหลังกระจาย */
export const receiptTotal = (lines: { qty: number; landedCost: number }[]): number =>
  roundBaht(lines.reduce((s, l) => s + l.qty * l.landedCost, 0));

/**
 * ยอดตัวอย่างก่อนบันทึก · นับเฉพาะบรรทัดที่มีสินค้าและจำนวนมากกว่า 0
 * productOf: สินค้าตัวเต็มจาก useProducts() · po: ใบสั่งซื้อที่อ้าง (โหมดรับตามใบสั่งซื้อ)
 */
export function receiptSummary(items: Doc[], otherCostsIn: unknown, productOf: (id: string) => Doc | null | undefined, po?: Doc | null): ReceiptSummary {
  const rows = items.filter((it) => it.itemType !== "GROUP_HEADER" && it.productId && num(it.qty) > 0);
  const otherCosts = roundBaht(Math.max(0, num(otherCostsIn)));
  const costs = rows.map((it) => ({ qty: num(it.qty), unitCost: Math.max(0, num(it.price)) }));
  const landed = spreadOtherCosts(costs, otherCosts);
  const lines = rows.map((line, i): ReceiptLineSummary => {
    const product = productOf(String(line.productId)) ?? null;
    const poLine = po && line.poLineIndex !== null && line.poLineIndex !== undefined ? (po.items || [])[Number(line.poLineIndex)] : null;
    const factor = poLine ? num(poLine.uomConversionFactor) || 1 : lineUnitFields(product, clean(line.unit)).uomConversionFactor;
    const shown = product ?? { unit: clean(line.unit) };
    return {
      line, ...costs[i], unit: clean(line.unit), landedCost: landed[i],
      stockIn: stockText(shown, lineBaseQty({ qty: costs[i].qty, uomConversionFactor: factor })),
      error: receiptProductError(line, po) ?? receiptUnitError(product, line, poLine),
    };
  });
  return { lines, goodsCost: roundBaht(costs.reduce((s, c) => s + c.qty * c.unitCost, 0)), otherCosts, totalCost: receiptTotal(lines) };
}
