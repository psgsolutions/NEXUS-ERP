/**
 * ใบเสนอราคาโหมด "รวม VAT (บวกเพิ่ม)": ราคาต่อหน่วยถูกบวก VAT แล้วปัดขึ้นเป็นบาทเต็ม
 * ออกจากโหมดนี้ต้องได้ราคาเดิมกลับมาตรงทุกสตางค์ (จำราคาก่อนบวกไว้ในบรรทัด ไม่บันทึกลงฐานข้อมูล)
 */
import { rateBp, splitVatInclusive, toSatang } from "@/lib/money";

/** ราคาก่อน VAT → ราคารวม VAT ปัดขึ้นเป็นบาทเต็ม (คิดเป็นจำนวนเต็ม: 100 + 7% = 107 ไม่ใช่ 108) */
export function priceWithVatRoundedUp(price: unknown, vatRate: number): number {
  const scaled = BigInt(toSatang(price)) * BigInt(10000 + rateBp(vatRate)); // สตางค์ × 10,000
  const oneBaht = BigInt(1000000);
  return Number(scaled / oneBaht) + (scaled % oneBaht > BigInt(0) ? 1 : 0);
}

type Line = { price?: unknown; vatMarkup?: { before: number; after: number } };

/** ปรับราคาต่อหน่วยของทุกบรรทัดเมื่อเปลี่ยนรูปแบบภาษี (เปลี่ยนเฉพาะตอนเข้า/ออกโหมดบวกเพิ่ม) */
export function repriceForTaxType<T extends Line>(lines: T[], from: string, to: string, vatRate: number): T[] {
  const entering = to === "INCLUSIVE_AUTO" && from !== "INCLUSIVE_AUTO";
  const leaving = from === "INCLUSIVE_AUTO" && to !== "INCLUSIVE_AUTO";
  if (!entering && !leaving) return lines;
  return lines.map((line) => {
    const price = Number(line.price) || 0;
    if (!price) return line;
    if (entering) {
      const after = priceWithVatRoundedUp(price, vatRate);
      return { ...line, price: after, vatMarkup: { before: price, after } };
    }
    const { vatMarkup, ...rest } = line;
    // ราคาไม่ถูกแก้ระหว่างอยู่ในโหมดบวกเพิ่ม → คืนราคาเดิม · แก้แล้ว/โหลดจากใบที่บันทึก → ถอด VAT จากราคาปัจจุบัน
    const back = vatMarkup && vatMarkup.after === price ? vatMarkup.before : splitVatInclusive(price, vatRate).subTotal;
    return { ...(rest as T), price: back };
  });
}

/** ราคาที่ระบบใส่ให้เอง (เลือกสินค้า / สูตร BOM / ประวัติราคา) เป็นราคาก่อน VAT — โหมดบวกเพิ่มต้องบวกก่อนใส่ลงบรรทัด */
export function withAutoPrice<T extends { price?: unknown }>(fields: T, markupVatRate: number | undefined): T & { vatMarkup?: { before: number; after: number } } {
  const before = Number(fields.price) || 0;
  if (markupVatRate === undefined || !before) return fields;
  const after = priceWithVatRoundedUp(before, markupVatRate);
  return { ...fields, price: after, vatMarkup: { before, after } };
}

/** อัตรา VAT ที่แฝงอยู่ในราคาต่อหน่วยของใบ (0 = ราคาที่กรอกยังไม่รวม VAT) */
export const vatIncludedRate = (taxType: unknown, vatRate: number): number => (String(taxType ?? "").toUpperCase().startsWith("INCLUSIVE") ? vatRate : 0);

/** ยอดก่อน VAT ของราคาที่กรอก — ใช้คิดกำไร/markup เสมอ (VAT ไม่ใช่รายได้) */
export const exVat = (amount: unknown, includedRate: number): number => (includedRate ? splitVatInclusive(amount, includedRate).subTotal : Number(amount) || 0);
