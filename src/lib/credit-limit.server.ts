import { adminDb } from "@/lib/firebase-admin";
import { ApiAuthError } from "@/lib/api-auth";
import { getRecord } from "@/lib/master-store.server";
import { creditStatus } from "@/lib/receivables";

/** ลูกค้าของบริษัท (ข้อมูลกลางของเครือ + ของบริษัท, หรือ root รุ่นเก่าของบริษัทเดียวกัน) — คืนรูปแบบเดียวกับ snapshot */
export async function getCompanyCustomer(companyId: string, customerId: string) {
  const rec = await getRecord("customers", companyId, customerId);
  if (rec) return { id: rec.id, ref: rec.ref, exists: true as const, data: () => rec.data };
  const legacy = await adminDb.doc(`customers/${customerId}`).get();
  if (legacy.exists && legacy.data()!.companyId === companyId) return { id: legacy.id, ref: legacy.ref, exists: true as const, data: () => legacy.data()! };
  return null;
}

/**
 * วงเงินเครดิต: ยอดค้างของใบกำกับภาษีที่ยังไม่ชำระครบ + ยอดใหม่ ต้องไม่เกินวงเงิน
 * (วงเงิน 0 หรือไม่ระบุ = ไม่จำกัด)
 */
export async function assertCreditAvailable(companyId: string, customerId: string, customer: any, amount: number) {
  if (!creditStatus(customer, [], 0).hasLimit) return;
  const inv = await adminDb.collection(`companies/${companyId}/invoices`).where("customerId", "==", customerId).get();
  const { exceeded, remaining } = creditStatus(customer, inv.docs.map((d) => d.data()), amount);
  if (exceeded) {
    throw new ApiAuthError(409, `ยอดเกินวงเงินเครดิตคงเหลือ (${remaining.toLocaleString("th-TH")} บาท) ยืนยันไม่ได้ — บันทึกเป็นร่างได้`);
  }
}
