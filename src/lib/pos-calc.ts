import { fromSatang, roundBaht, toSatang, vatOf } from "./money";
import { productBaseUnit, productUnitChain, unitPrice, unitsEnabled } from "./product-units";

/**
 * ราคาและยอดบิลขายหน้าร้าน — หน้าจอ POS และ server (posBatch.service) ใช้ชุดเดียวกัน
 * ยอดที่แคชเชียร์เห็น ยอดใน QR พร้อมเพย์ และยอดที่บันทึกจึงตรงกันเสมอ
 */

/** ราคาขายหน้าร้านต่อหน่วยเล็กสุด (ก่อน VAT) · สินค้าหลายหน่วยใช้ตารางหน่วย (รวมบวกปลีกและค่าที่แก้เอง) */
export function posUnitPrice(p: Record<string, any> | null | undefined): number {
  const table = unitsEnabled(p) ? unitPrice(productUnitChain(p), p!.unitPricing, productBaseUnit(p)) : null;
  return table ?? (Number(p?.pricing?.pricePOS ?? p?.price ?? p?.unitPrice ?? 0) || 0);
}

/** จำนวนขาย: จำนวนเต็ม ไม่ติดลบ */
export const posQty = (qty: unknown): number => Math.max(0, Math.floor(Number(qty) || 0));

export const posLineAmount = (l: { price: number; qty: number }): number => roundBaht(l.price * l.qty);

/** ยอดบิล: รวมยอดรายบรรทัดที่ปัดแล้ว − ส่วนลด (ไม่เกินยอดรวม) + VAT */
export function posTotals(lines: Array<{ price: number; qty: number }>, discountBaht: unknown, vatRate: number) {
  const sub = lines.reduce((s, l) => s + toSatang(posLineAmount(l)), 0);
  const disc = Math.max(0, Math.min(sub, toSatang(Number(discountBaht) || 0)));
  const netBeforeVat = fromSatang(sub - disc);
  const vatAmount = vatOf(netBeforeVat, vatRate);
  return {
    subTotal: fromSatang(sub), discount: fromSatang(disc), netBeforeVat, vatAmount,
    grandTotal: fromSatang(sub - disc + toSatang(vatAmount)),
    items: lines.reduce((s, l) => s + l.qty, 0),
  };
}

/** เงินทอน (ติดลบ = รับเงินมาไม่พอ) */
export const posChange = (received: unknown, total: number): number => fromSatang(toSatang(Number(received) || 0) - toSatang(total));

/** ใส่ราคาปัจจุบันให้รายการในบิล (บิลที่พักไว้อาจเก็บราคาเก่า) · ไม่พบสินค้า = คงราคาเดิม */
export function repriceCart<T extends { id: string; price: number }>(cart: T[], products: Array<Record<string, any>>): T[] {
  const byId = new Map(products.map((p) => [String(p.id), p]));
  return cart.map((l) => {
    const p = byId.get(l.id);
    const price = p ? posUnitPrice(p) : l.price;
    return price === l.price ? l : { ...l, price };
  });
}
