/**
 * ใบเสนอราคาโหมด "รวม VAT (บวกเพิ่ม)": ราคาต่อหน่วยถูกบวก VAT แล้วปัดขึ้นเป็นบาทเต็ม
 * ออกจากโหมดนี้ต้องได้ราคาเดิมกลับมาตรงทุกสตางค์ (จำราคาก่อนบวกไว้ในบรรทัด ไม่บันทึกลงฐานข้อมูล)
 * เปลี่ยนรูปแบบภาษีทุกแบบ ราคาและส่วนลดแบบจำนวนเงินถูกแปลงให้ยอดก่อน VAT คงเดิม
 */
import { fromSatang, rateBp, splitVatInclusive, toSatang, vatOf } from "@/lib/money";

/** ราคาก่อน VAT → ราคารวม VAT ปัดขึ้นเป็นบาทเต็ม (คิดเป็นจำนวนเต็ม: 100 + 7% = 107 ไม่ใช่ 108) */
export function priceWithVatRoundedUp(price: unknown, vatRate: number): number {
  const scaled = BigInt(toSatang(price)) * BigInt(10000 + rateBp(vatRate)); // สตางค์ × 10,000
  const oneBaht = BigInt(1000000);
  return Number(scaled / oneBaht) + (scaled % oneBaht > BigInt(0) ? 1 : 0);
}

type Markup = { before: number; after: number };
type Line = { price?: unknown; vatMarkup?: Markup; discountType?: unknown; discountValue?: unknown };

/** ราคาในโหมดนี้รวม VAT อยู่แล้วหรือไม่ (INCLUSIVE, INCLUSIVE_AUTO) */
const grossMode = (t: string) => t === "INCLUSIVE" || t === "INCLUSIVE_AUTO";

/** จำนวนเงินในโหมด from → ยอดก่อน VAT (สตางค์ตรง) */
function toBase(amount: number, from: string, vatRate: number, memo?: Markup): number {
  if (!grossMode(from)) return amount;
  // ราคาที่บวกเพิ่มแล้วยังไม่ถูกแก้ → คืนราคาเดิมตรงทุกสตางค์ · แก้แล้ว/โหลดจากใบที่บันทึก → ถอด VAT
  if (from === "INCLUSIVE_AUTO" && memo && memo.after === amount) return memo.before;
  return splitVatInclusive(amount, vatRate).subTotal;
}

/** ยอดก่อน VAT → จำนวนเงินในโหมด to · ราคาต่อหน่วยในโหมดบวกเพิ่มปัดขึ้นเป็นบาทเต็ม ส่วนลดคิดเป็นสตางค์ */
function fromBase(base: number, to: string, vatRate: number, roundUp: boolean): number {
  if (!grossMode(to)) return base;
  if (to === "INCLUSIVE_AUTO" && roundUp) return priceWithVatRoundedUp(base, vatRate);
  return fromSatang(toSatang(base) + toSatang(vatOf(base, vatRate)));
}

/** แปลงจำนวนเงิน (ส่วนลดแบบจำนวนเงิน) เมื่อเปลี่ยนรูปแบบภาษี ให้ยอดก่อน VAT คงเดิม */
export function convertAmountForTaxType(amount: unknown, from: string, to: string, vatRate: number): number {
  const value = Number(amount) || 0;
  if (!value || grossMode(from) === grossMode(to)) return value; // รวม VAT ทั้งคู่: ส่วนลดคิดเป็นสตางค์ จึงได้ค่าเดิม
  return fromBase(toBase(value, from, vatRate), to, vatRate, false);
}

/**
 * เปลี่ยนรูปแบบภาษีของใบ: แปลงราคาต่อหน่วยและส่วนลดแบบจำนวนเงินของทุกบรรทัด ให้ยอดก่อน VAT ของแต่ละบรรทัดคงเดิม
 * (เช่น ราคาก่อน VAT 100 → รวม VAT 107 → บวกเพิ่ม 107 → ไม่รวม VAT 100) ส่วนลดแบบ % ไม่เปลี่ยน
 * ราคาบวกเพิ่มปัดขึ้นเป็นบาทเต็ม จึงจำราคาก่อนบวกไว้ในบรรทัด (vatMarkup ไม่บันทึกลงฐานข้อมูล) ให้ออกจากโหมดแล้วได้ราคาเดิมตรงทุกสตางค์
 */
export function repriceForTaxType<T extends Line>(lines: T[], from: string, to: string, vatRate: number): T[] {
  if (from === to) return lines;
  const touchesAuto = from === "INCLUSIVE_AUTO" || to === "INCLUSIVE_AUTO";
  if (grossMode(from) === grossMode(to) && !touchesAuto) return lines; // ไม่รวม VAT ↔ ไม่มี VAT: ราคาเดิม
  return lines.map((line) => {
    const { vatMarkup, ...rest } = line;
    const next = { ...(rest as T) };
    const price = Number(line.price) || 0;
    if (price) {
      const base = toBase(price, from, vatRate, vatMarkup);
      const after = fromBase(base, to, vatRate, true);
      next.price = after;
      if (to === "INCLUSIVE_AUTO") next.vatMarkup = { before: base, after };
    } else if (to === "INCLUSIVE_AUTO" && vatMarkup) next.vatMarkup = vatMarkup;
    if (String(line.discountType || "PERCENT").toUpperCase() === "AMOUNT" && Number(line.discountValue)) {
      next.discountValue = convertAmountForTaxType(line.discountValue, from, to, vatRate);
    }
    return next;
  });
}

/**
 * ราคาที่ระบบใส่ให้เอง (เลือกสินค้า / สูตร BOM / ประวัติราคา) เป็นราคาก่อน VAT — ใบที่ราคารวม VAT ต้องบวกก่อนใส่ลงบรรทัด
 *  markupVatRate = โหมดรวม VAT ต่อชิ้น (INCLUSIVE_AUTO) ปัดขึ้นเป็นบาทเต็ม · includedVatRate = โหมดรวม VAT (INCLUSIVE) บวกตรงสตางค์
 */
export function withAutoPrice<T extends { price?: unknown }>(fields: T, markupVatRate: number | undefined, includedVatRate = 0): T & { vatMarkup?: { before: number; after: number } } {
  const before = Number(fields.price) || 0;
  if (!before) return fields;
  if (markupVatRate === undefined) return includedVatRate ? { ...fields, price: fromBase(before, "INCLUSIVE", includedVatRate, false) } : fields;
  const after = priceWithVatRoundedUp(before, markupVatRate);
  return { ...fields, price: after, vatMarkup: { before, after } };
}

/** ราคาในบรรทัดตรงกับราคาก่อน VAT ที่ระบบจะใส่ให้หรือไม่ (เทียบหลังบวก VAT และปัดแบบเดียวกับ withAutoPrice) */
export const isAutoPriceApplied = (linePrice: unknown, basePrice: unknown, markupVatRate: number | undefined, includedVatRate = 0): boolean =>
  toSatang(linePrice) === toSatang(withAutoPrice({ price: basePrice }, markupVatRate, includedVatRate).price);

/** อัตรา VAT ที่แฝงอยู่ในราคาต่อหน่วยของใบ (0 = ราคาที่กรอกยังไม่รวม VAT) */
export const vatIncludedRate = (taxType: unknown, vatRate: number): number => (String(taxType ?? "").toUpperCase().startsWith("INCLUSIVE") ? vatRate : 0);

/** ยอดก่อน VAT ของราคาที่กรอก — ใช้คิดกำไร/markup เสมอ (VAT ไม่ใช่รายได้) */
export const exVat = (amount: unknown, includedRate: number): number => (includedRate ? splitVatInclusive(amount, includedRate).subTotal : Number(amount) || 0);
