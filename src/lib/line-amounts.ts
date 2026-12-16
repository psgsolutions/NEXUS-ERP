/**
 * ยอดของบรรทัดเอกสารเดียว (ใบเสนอราคา ใบสั่งขาย ใบสั่งซื้อ รับของ ฯลฯ) ใช้ร่วมกันทุกหน้า (AGENTS.md ข้อ A14)
 * กติกาส่วนลดบรรทัด: discountType "AMOUNT" = บาทต่อบรรทัด · ค่าอื่นหรือว่าง = % (ตรงกับ server, PDF และ doc-totals)
 * คิดเป็นสตางค์ผ่าน money.ts · ส่วนลดไม่ติดลบและไม่เกินยอดบรรทัด · หัวข้อกลุ่ม = 0
 */
import { fromSatang, percentOfSatang, roundBaht, sumBaht, toSatang } from "@/lib/money";

export type LineDiscountType = "PERCENT" | "AMOUNT";

/** ประเภทส่วนลดบรรทัด: "AMOUNT" เท่านั้นที่เป็นจำนวนเงิน นอกนั้น (รวมค่าว่าง) = % */
export function lineDiscountTypeOf(v: unknown): LineDiscountType {
  return String(v ?? "").toUpperCase() === "AMOUNT" ? "AMOUNT" : "PERCENT";
}

export interface LineAmountInput {
  qty?: unknown;
  price?: unknown;
  unitPrice?: unknown;
  itemType?: string;
  isGroupHeader?: boolean;
  discountType?: unknown;
  discountValue?: unknown;
}

/** ยอดรวมของหลายบรรทัด (จำนวน × ราคาหรือต้นทุนต่อหน่วย ปัดสตางค์รายบรรทัดแล้วรวม) */
export const linesTotal = (lines: { qty: unknown; price: unknown }[]): number => sumBaht(lines.map((l) => roundBaht(n(l.qty) * n(l.price))));

/** จำนวน × ราคา ของบรรทัดเดียว ปัดสตางค์ */
export const lineTotal = (qty: unknown, price: unknown): number => linesTotal([{ qty, price }]);

/** % กำไรขั้นต้นจากราคาขาย (ไม่ปัด) · ไม่มีราคาขาย = null */
export function grossMarginPct(price: unknown, cost: unknown): number | null {
  const p = n(price);
  return p > 0 ? ((p - n(cost)) / p) * 100 : null;
}

/** ราคาต่ำกว่าราคามาตรฐานเกิน warnPct % หรือไม่ (ราคาก่อน VAT ทั้งคู่ · ไม่มีราคาใดราคาหนึ่ง = ไม่เตือน) */
export function priceBelowStandard(price: number, standard: number, warnPct: number): { below: boolean; percent: number } {
  const below = standard > 0 && price > 0 && price * 100 < standard * (100 - warnPct);
  return { below, percent: below ? Math.round(((standard - price) / standard) * 100) : 0 };
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** ยอดก่อนส่วนลด ส่วนลด และยอดสุทธิของบรรทัด (บาท) */
export function lineAmounts(l: LineAmountInput): { gross: number; discount: number; net: number } {
  if (l.isGroupHeader || l.itemType === "GROUP_HEADER") return { gross: 0, discount: 0, net: 0 };
  const grossS = toSatang(n(l.price ?? l.unitPrice) * n(l.qty));
  const value = Math.max(0, n(l.discountValue));
  const discS = lineDiscountTypeOf(l.discountType) === "AMOUNT" ? toSatang(value) : percentOfSatang(grossS, value);
  const capped = Math.max(0, Math.min(grossS, discS));
  return { gross: fromSatang(grossS), discount: fromSatang(capped), net: fromSatang(grossS - capped) };
}
