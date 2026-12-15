import { apiFetch } from "./api-client";

/**
 * [PROC-STRATEGY-V3]
 * จัดซื้อ: การเขียนข้อมูลทำที่ server ทั้งหมด (ตรวจสิทธิ์ สถานะ วงเงินอนุมัติ และออกเลขในทรานแซกชัน)
 *  - อนุมัติ/ยกเลิกใบสั่งซื้อ   -> /api/procurement/purchase-orders
 *  - ตั้งเบิกจากใบสั่งซื้อ       -> /api/finance/expenses (fromPO)
 *  - หนังสือรับรองหัก ณ ที่จ่าย -> /api/finance/wht-certificates
 */

async function post(url: string, body: any) {
  const res = await apiFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.error || "ทำรายการไม่สำเร็จ");
  return data;
}

export async function approvePurchaseOrder(poId: string, companyId: string) {
  return post("/api/procurement/purchase-orders", { companyId, action: "approve", poId });
}

export async function cancelPurchaseOrder(poId: string, companyId: string) {
  return post("/api/procurement/purchase-orders", { companyId, action: "cancel", poId });
}

/** ตั้งเบิกค่าใช้จ่ายจากใบสั่งซื้อที่อนุมัติแล้ว (ครั้งเดียวต่อใบ) คืนเลข EXP */
export async function createExpenseFromPO(poId: string, companyId: string): Promise<string> {
  return (await post("/api/finance/expenses", { companyId, action: "fromPO", poId })).expenseId;
}

/** ออกหนังสือรับรองหัก ณ ที่จ่ายล่วงหน้าให้รายการค่าใช้จ่าย คืนเลข WHT */
export async function createWHTFromExpense(expId: string, companyId: string, whtRate: number = 3): Promise<string> {
  return (await post("/api/finance/wht-certificates", { companyId, expenseId: expId, whtRate })).whtId;
}
