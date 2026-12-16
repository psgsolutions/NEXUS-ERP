import { roundBaht, sumBaht } from "./money";

/**
 * ยอดค้างของลูกหนี้และวงเงินเครดิต — หน้าจอและ server (credit-limit.server.ts) ใช้กติกาเดียวกัน
 */
export const isCancelled = (x: any): boolean => ["cancelled", "void", "voided"].includes(String(x?.status || "").toLowerCase());

/** ยอดค้างของใบกำกับภาษี: ใช้ยอดคงเหลือหลังรับชำระ/ลดหนี้ · ยกเลิก ลบ หรือใบตัวอย่าง = 0 */
export function invoiceOutstanding(inv: any): number {
  if (!inv || inv.isDeleted === true || inv.isSample === true || isCancelled(inv)) return 0;
  if (inv.balance !== undefined && inv.balance !== null) return roundBaht(inv.balance);
  if (inv.paymentStatus === "paid" || String(inv.status || "").toLowerCase() === "paid") return 0;
  return sumBaht([inv.grandTotal ?? inv.totalAmount, -(Number(inv.paidAmount) || 0)]);
}

/** วงเงินเครดิตคงเหลือเทียบยอดใหม่ (วงเงิน 0 หรือไม่ระบุ = ไม่จำกัด) */
export function creditStatus(customer: any, invoices: any[], newAmount: number): { limit: number; hasLimit: boolean; outstanding: number; remaining: number; exceeded: boolean } {
  const limit = roundBaht(customer?.creditLimit ?? customer?.credit_limit ?? 0);
  const outstanding = sumBaht(invoices.map(invoiceOutstanding));
  const remaining = sumBaht([limit, -outstanding]);
  return { limit, hasLimit: limit > 0, outstanding, remaining, exceeded: limit > 0 && roundBaht(newAmount) > remaining };
}
