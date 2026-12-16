import { NextResponse } from "next/server";
import * as admin from "firebase-admin";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { can } from "@/lib/permissions";
import { prepareSequence } from "@/lib/sequence-server";
import { auditServer } from "@/services/audit.server";
import { EXPENSE_ACCOUNTS, suggestExpenseAccount } from "@/lib/payables";
import { SUBCONTRACT_WHT_RATE } from "@/lib/subcontract-payout";
import { createExpenseClaim } from "@/lib/expenses.server";
import { todayIn } from "@/lib/datetime";
import { getCompanySettings } from "@/lib/company-settings.server";
import { markProjectCostStale } from "@/lib/project-costs.server";

/**
 * [API-SERVER] ตั้งค่าใช้จ่ายรอจ่าย (companies/{id}/expenses) — จ่ายจริงผ่าน /api/finance/payments
 * Endpoint: POST /api/finance/expenses
 *  - { action: "claim", employeeId, expenseAccountCode, description, hasVat, subtotal }      เบิกพนักงาน
 *  - { action: "fromPO", poId }                                                              ตั้งเบิกจากใบสั่งซื้อที่อนุมัติแล้ว (ครั้งเดียว)
 *  - { action: "subcontract", soId, soCode, subcontractorName, subcontractorTaxId, remarks, items: [{ description, payoutAmount }] }
 *                                                                                            ค่าแรงช่าง/ผู้รับเหมาช่วง (หัก ณ ที่จ่าย 3% ตอนจ่าย)
 * เลข EXP ออกในทรานแซกชันเดียวกับการบันทึก (ไม่ข้าม); ยอดคำนวณที่ server
 */

const str = (v: any, max = 300) => String(v ?? "").trim().slice(0, max);
const r2 = (n: number) => Math.round(n * 100) / 100;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = str(body.companyId, 80);
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const apiUser = await requireApiUser(request, companyId);
    const { timezone: tz } = await getCompanySettings(companyId);
    const action = str(body.action, 20);
    const now = admin.firestore.FieldValue.serverTimestamp();
    const base = { companyId, createdBy: apiUser.uid, createdByEmail: apiUser.email || "", createdAt: now, updatedAt: now, isDeleted: false, status: "Awaiting Payment" };
    // แนะนำรหัสบัญชีจากประวัติค่าใช้จ่าย 300 รายการล่าสุดของบริษัท (ไม่ออกเลข ไม่บันทึกอะไร)
    if (action === "suggestAccount") {
      if (!["finance:edit", "projects:edit", "inventory:edit", "sales:edit", "hr:edit", "procurement:edit"].some((p) => can(apiUser.roles, p as any))) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอ");
      const snap = await adminDb.collection(`companies/${companyId}/expenses`).orderBy("createdAt", "desc").limit(300).get();
      const suggestion = suggestExpenseAccount(snap.docs.map((d) => d.data()).filter((x) => x.isDeleted !== true), { description: str(body.description, 500), vendor: str(body.vendor, 200) });
      return NextResponse.json({ success: true, suggestion });
    }
    const take = await prepareSequence("EXP", companyId);

    if (action === "claim") {
      if (!["finance:edit", "projects:edit", "inventory:edit", "sales:edit", "hr:edit"].some((p) => can(apiUser.roles, p as any))) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอ");
      const id = await createExpenseClaim(apiUser, companyId, { employeeId: str(body.employeeId, 120), expenseAccountCode: str(body.expenseAccountCode), description: str(body.description, 1000), hasVat: !!body.hasVat, subtotal: Number(body.subtotal) || 0, projectId: str(body.projectId, 120) });
      return NextResponse.json({ success: true, expenseId: id });
    }

    if (action === "fromPO") {
      if (!["finance:edit", "inventory:edit"].some((p) => can(apiUser.roles, p as any))) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอ");
      const poRef = adminDb.doc(`companies/${companyId}/purchase_orders/${str(body.poId, 120)}`);
      let projectId = "";
      const id = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(poRef);
        if (!snap.exists) throw new ApiAuthError(404, "ไม่พบใบสั่งซื้อ");
        const po = snap.data()!;
        projectId = po.projectId || "";
        const st = String(po.status || "").toUpperCase();
        if (po.expenseId) throw new ApiAuthError(409, `ใบสั่งซื้อนี้ตั้งเบิกแล้ว (${po.expenseId})`);
        if (!["APPROVED", "RECEIVED", "COMPLETED"].includes(st)) throw new ApiAuthError(409, "ตั้งเบิกได้เฉพาะใบสั่งซื้อที่อนุมัติแล้ว");
        const seq = await take(tx); const code = seq.number; seq.commit();
        const term = Number(String(po.paymentTerm || "").match(/\d+/)?.[0]) || 30;
        tx.create(adminDb.doc(`companies/${companyId}/expenses/${code}`), {
          ...base, id: code, expenseId: code, documentType: "Expense", poRef: snap.id,
          supplierId: po.supplierId || "", supplierName: po.supplierName || "", vendor: po.supplierName || "",
          projectId: po.projectId || "", items: po.items || [],
          subTotal: r2(Number(po.subTotal) || 0), vatAmount: r2(Number(po.vatAmount) || 0), totalAmount: r2(Number(po.totalAmount) || 0),
          ...(po.supplierSnapshot ? { supplierSnapshot: po.supplierSnapshot } : {}),
          ...(Number(po.whtAmount) > 0 ? { whtAmount: r2(Number(po.whtAmount)), netPayable: r2(Number(po.netPayable) || (Number(po.totalAmount) || 0) - Number(po.whtAmount)) } : {}),
          poDate: po.date || "", reference: po.reference || "",
          issuedAt: now, dueDate: addDays(todayIn(tz), term),
        });
        tx.update(poRef, { expenseId: code, updatedAt: now, updatedBy: apiUser.uid });
        return code;
      });
      await markProjectCostStale(companyId, projectId);
      await auditServer.logCreate(apiUser.uid, companyId, "EXPENSE", id, { po: poRef.id });
      return NextResponse.json({ success: true, expenseId: id });
    }

    if (action === "subcontract") {
      if (!["finance:edit", "projects:edit"].some((p) => can(apiUser.roles, p as any))) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอ");
      const name = str(body.subcontractorName, 200);
      const items = (Array.isArray(body.items) ? body.items : []).slice(0, 100)
        .map((it: any) => ({ description: str(it.description || it.name, 300), payoutAmount: r2(Math.max(0, Number(it.payoutAmount) || 0)) }))
        .filter((it: any) => it.description && it.payoutAmount > 0);
      if (!name) throw new ApiAuthError(400, "กรุณาระบุชื่อช่าง/ผู้รับเหมาช่วง");
      if (!items.length) throw new ApiAuthError(400, "ต้องมีรายการค่าแรงอย่างน้อย 1 รายการ");
      const soRef = adminDb.doc(`companies/${companyId}/sales_orders/${str(body.soId, 120)}`);
      const subTotal = r2(items.reduce((s: number, it: any) => s + it.payoutAmount, 0));
      let projectId = "";
      const id = await adminDb.runTransaction(async (tx) => {
        const so = await tx.get(soRef);
        if (!so.exists) throw new ApiAuthError(400, "กรุณาเลือกใบสั่งขายที่อ้างอิง");
        projectId = so.data()!.projectId || "";
        const seq = await take(tx); const code = seq.number; seq.commit();
        tx.create(adminDb.doc(`companies/${companyId}/expenses/${code}`), {
          ...base, id: code, expenseId: code, documentType: "Subcontract",
          supplierName: name, vendor: name, taxId: str(body.subcontractorTaxId, 20), vendorType: "INDIVIDUAL",
          soId: so.id, soCode: str(so.data()!.documentNo || body.soCode, 60), projectId: so.data()!.projectId || "",
          expenseAccountCode: "5121-00", description: str(body.remarks, 1000) || `ค่าแรงช่าง ${name}`, items,
          subTotal, vatAmount: 0, totalAmount: subTotal, defaultWhtRate: SUBCONTRACT_WHT_RATE, dueDate: todayIn(tz),
        });
        return code;
      });
      await markProjectCostStale(companyId, projectId);
      await auditServer.logCreate(apiUser.uid, companyId, "EXPENSE_SUBCONTRACT", id, { total: subTotal });
      return NextResponse.json({ success: true, expenseId: id, subTotal });
    }

    throw new ApiAuthError(400, "คำสั่งไม่ถูกต้อง");
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("[EXPENSE_ERROR]:", error);
    return NextResponse.json({ success: false, error: "บันทึกค่าใช้จ่ายไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
  }
}
