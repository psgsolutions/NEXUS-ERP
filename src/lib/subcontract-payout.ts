/** ตั้งเบิกค่าแรงช่าง/ผู้รับเหมาช่วงจากใบสั่งขาย (ฟังก์ชันล้วน) */
import { fromSatang, toSatang, whtOf } from "./money";

/** อัตราหัก ณ ที่จ่ายของค่าจ้างทำของ */
export const SUBCONTRACT_WHT_RATE = 3;

export interface PayoutLine { key: string; name: string; qty: number; unit: string; payoutAmount: number }

export const payoutOrderNo = (so: any): string => String(so?.documentNo || so?.soCode || so?.soId || so?.id || "");

/** ใบสั่งขายที่อ้างอิงตั้งเบิกได้ */
export const isPayoutOrder = (so: any): boolean => !!so && so.isDeleted !== true && !so.isSample && String(so.status || "").toLowerCase() !== "cancelled";

/**
 * รายการค่าแรงและงานบริการของใบสั่งขาย
 * ยอดตั้งต้น: ค่าแรง = ต้นทุน × จำนวน (ไม่ใช่ราคาขาย) · งานบริการมีวัสดุรวมอยู่ จึงให้กรอกเอง · ผู้ไม่มีสิทธิ์ดูต้นทุนกรอกเองทุกรายการ
 */
export function payoutLinesOf(so: any, canSeeCost: boolean): PayoutLine[] {
  return (Array.isArray(so?.items) ? so.items : [])
    .map((it: any, i: number) => ({ it, kind: String(it?.itemType || "").toUpperCase(), key: String(it?.lineNo ?? i + 1) }))
    .filter(({ it, kind }: any) => (kind === "LABOR" || kind === "SERVICE") && !it.isOptional && Number(it.qty) > 0)
    .map(({ it, kind, key }: any) => ({
      key, name: String(it.name || it.productName || "ค่าแรง"), qty: Number(it.qty), unit: String(it.unit || ""),
      payoutAmount: kind === "LABOR" && canSeeCost ? fromSatang(toSatang(Number(it.qty) * Math.max(0, Number(it.cost) || 0))) : 0,
    }));
}

export function payoutSummary(lines: { payoutAmount: number }[]): { subTotal: number; whtAmount: number; net: number } {
  const subS = lines.reduce((s, l) => s + Math.max(0, toSatang(l.payoutAmount)), 0);
  const whtAmount = whtOf(fromSatang(subS), SUBCONTRACT_WHT_RATE);
  return { subTotal: fromSatang(subS), whtAmount, net: fromSatang(subS - toSatang(whtAmount)) };
}
