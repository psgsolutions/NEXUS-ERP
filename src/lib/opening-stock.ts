import { fromSatang, toSatang } from "@/lib/money";

export interface OpeningStock { qty: number; unitCost: number; /** มูลค่ารวม (บาท 2 ตำแหน่ง) ที่ลงบัญชี */ amount: number }

const MAX_QTY = 10_000_000;

/**
 * ยอดยกมาของสินค้าใหม่ (หน่วยเล็กสุด): เก็บเศษตามจริง เช่น 0.5 ขด × 305 = 152.5 เมตร ไม่ปัดทิ้ง
 * ตัดแค่เศษลอยตัวแบบเดียวกับ toBaseMovement() · สินค้าคุมหมายเลขเครื่องต้องเป็นจำนวนเต็ม
 * ค่าไม่ถูกต้อง = throw Error ข้อความไทย (ผู้เรียกแปลงเป็น 400)
 */
export function parseOpeningStock(raw: { qty?: unknown; unitCost?: unknown } | null | undefined, opts: { serialized?: boolean } = {}): OpeningStock {
  const qty = Number((Number(raw?.qty) || 0).toPrecision(12));
  const unitCost = Math.max(0, Number(raw?.unitCost) || 0);
  if (!(qty >= 0 && qty <= MAX_QTY)) throw new Error("จำนวนยกมาไม่ถูกต้อง");
  if (!Number.isFinite(unitCost)) throw new Error("ต้นทุนยกมาไม่ถูกต้อง");
  if (opts.serialized && !Number.isInteger(qty)) throw new Error(`สินค้าคุมหมายเลขเครื่องต้องมีจำนวนยกมาเป็นจำนวนเต็ม (ได้ ${qty})`);
  return { qty, unitCost, amount: fromSatang(toSatang(qty * unitCost)) };
}
