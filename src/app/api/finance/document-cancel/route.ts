import { NextResponse } from "next/server";
import * as admin from "firebase-admin";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { can } from "@/lib/permissions";
import { assertPeriodOpen } from "@/lib/period-close-service";
import { voidOrReverseJournal } from "@/lib/journal-reversal.server";
import { auditServer } from "@/services/audit.server";
import { applyArDelta } from "@/lib/cndn";
import { readChequeForCancel } from "@/lib/bank-cheque.server";
import { todayIn } from "@/lib/datetime";
import { getCompanySettings } from "@/lib/company-settings.server";

/**
 * [API-SERVER] ยกเลิกใบเสร็จรับเงิน / ใบสำคัญจ่าย
 * Endpoint: POST /api/finance/document-cancel
 * body: { companyId, kind: "receipt" | "payment", docNo, reason, cancelDate? (YYYY-MM-DD, ค่าเริ่มต้นวันนี้) }
 *
 * ทำใน transaction เดียว:
 *  - คืนยอดค้างให้ใบแจ้งหนี้ / รายการค่าใช้จ่าย (paidAmount, balance, สถานะ)
 *  - รายการบัญชีเดิม: ยังไม่อนุมัติ -> ยกเลิกทิ้ง, ลงบัญชีแล้ว -> สร้างรายการกลับบัญชีลงวันที่ยกเลิก
 *  - ใบสำคัญจ่าย: หนังสือรับรองหัก ณ ที่จ่ายที่ออกพร้อมการจ่ายถูกยกเลิก
 *  - เอกสารคงอยู่พร้อมสถานะ cancelled (เลขที่ไม่ถูกนำกลับมาใช้)
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const str = (v: any, max = 300) => String(v ?? "").trim().slice(0, max);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = str(body.companyId, 80);
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const apiUser = await requireApiUser(request, companyId);
    const { timezone: tz } = await getCompanySettings(companyId);
    if (!can(apiUser.roles, "finance:edit")) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอสำหรับการยกเลิกเอกสาร");

    const kind = body.kind === "payment" ? "payment" : body.kind === "receipt" ? "receipt" : "";
    const docNo = str(body.docNo, 120);
    const reason = str(body.reason, 300);
    const cancelDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.cancelDate || "")) ? body.cancelDate : todayIn(tz);
    if (!kind || !docNo) throw new ApiAuthError(400, "ไม่พบเอกสารที่ต้องการยกเลิก");
    if (!reason) throw new ApiAuthError(400, "กรุณาระบุเหตุผลการยกเลิก");

    const isReceipt = kind === "receipt";
    const docRef = adminDb.doc(`companies/${companyId}/${isReceipt ? "receipts" : "payments"}/${docNo}`);
    const label = isReceipt ? "ใบเสร็จ" : "ใบสำคัญจ่าย";
    const now = admin.firestore.FieldValue.serverTimestamp();

    // งวดของวันที่ยกเลิกต้องเปิดอยู่ (รายการกลับบัญชีลงวันนี้)
    await assertPeriodOpen(companyId, cancelDate);

    const result = await adminDb.runTransaction(async (tx) => {
      // ---- อ่าน ----
      const snap = await tx.get(docRef);
      if (!snap.exists) throw new ApiAuthError(404, `ไม่พบ${label} ${docNo}`);
      const d = snap.data()!;
      if (d.isSample) throw new ApiAuthError(400, `${docNo} เป็นเอกสารตัวอย่าง`);
      if (String(d.status || "").toLowerCase() === "cancelled") throw new ApiAuthError(409, `${docNo} ถูกยกเลิกไปแล้ว`);
      const lines: any[] = Array.isArray(d.lines) ? d.lines : [];
      if (!lines.length) throw new ApiAuthError(400, `${docNo} ไม่มีรายการที่ระบบบันทึกไว้ จึงยกเลิกอัตโนมัติไม่ได้`);

      const targetRefs = lines.map((l) => adminDb.doc(`companies/${companyId}/${isReceipt ? "invoices" : "expenses"}/${isReceipt ? l.invoiceDocId : l.expenseDocId}`));
      const targetSnaps = await tx.getAll(...targetRefs);
      const journalSnap = d.journalId ? await tx.get(adminDb.doc(`companies/${companyId}/journal_entries/${d.journalId}`)) : null;
      // เช็คที่ผูกกับเอกสาร (ถ้ามี) ถูกยกเลิกไปพร้อมกัน
      const cheque = await readChequeForCancel(tx, companyId, docNo);

      const certs: string[] = isReceipt ? [] : Array.isArray(d.whtCertificates) ? d.whtCertificates : [];

      // ---- เขียน ----
      if (cheque && !["CANCELLED", "BOUNCED"].includes(String(cheque.data.status))) {
        tx.update(cheque.ref, { status: "CANCELLED", history: admin.firestore.FieldValue.arrayUnion({ status: "CANCELLED", at: new Date().toISOString(), by: apiUser.uid, note: "ยกเลิกเอกสาร " }), updatedAt: now });
      }
      const restored = lines.map((l, i) => {
        const t = targetSnaps[i];
        const no = isReceipt ? l.invoiceNo : l.expenseNo;
        if (!t.exists) return { no, skipped: true };
        const x = t.data()!;
        const total = round2(Number(isReceipt ? x.grandTotal : x.totalAmount) || 0);
        const paid = round2(Math.max(0, (Number(x.paidAmount) || 0) - (Number(l.amount) || 0)));
        // คืนยอดค้างจากยอดปัจจุบัน (คงผลของใบลดหนี้/ใบเพิ่มหนี้) — เอกสารรุ่นเก่าที่ไม่มี balance ใช้ยอดรวม - ชำระแล้ว
        const currentBalance = x.balance !== undefined ? Number(x.balance) : total - (Number(x.paidAmount) || 0);
        // ใบแจ้งหนี้: หักกลบกับยอดค้างคืนลูกค้า (เกิดจากใบลดหนี้หลังชำระ) ก่อน
        const ar = isReceipt
          ? applyArDelta(currentBalance, Number(x.refundDue) || 0, Number(l.amount) || 0)
          : { balance: round2(Math.max(0, currentBalance + (Number(l.amount) || 0))), refundDue: 0 };
        const balance = ar.balance;
        const paymentStatus = paid <= 0.009 ? "unpaid" : balance <= 0.009 ? "paid" : "partial";
        const update: Record<string, any> = {
          paidAmount: paid,
          balance,
          paymentStatus,
          updatedAt: now,
          updatedBy: apiUser.uid,
        };
        if (isReceipt) {
          update.receiptRefs = admin.firestore.FieldValue.arrayRemove(docNo);
          update.refundDue = ar.refundDue;
          // ใบเสร็จ/ใบกำกับภาษี (VAT เกิดตอนรับเงิน): คืนยอด VAT ที่รับรู้แล้ว (รายการบัญชีกลับด้วยการยกเลิก/กลับรายการบัญชีด้านล่าง)
          if (l.vatOnReceipt) update.vatRealized = round2(Math.max(0, (Number(x.vatRealized) || 0) - (Number(l.vat) || 0)));
        } else {
          update.paymentRefs = admin.firestore.FieldValue.arrayRemove(docNo);
          update.status = paid <= 0.009 ? "Awaiting Payment" : balance <= 0.009 ? "Paid" : "Partially Paid";
          update.whtPaidAmount = round2(Math.max(0, (Number(x.whtPaidAmount) || 0) - (Number(l.whtAmount) || 0)));
          if (certs.length) update.paymentWhtIds = admin.firestore.FieldValue.arrayRemove(...certs);
        }
        tx.update(targetRefs[i], update);
        return { no, paymentStatus };
      });

      const journal = voidOrReverseJournal(tx, companyId, journalSnap, {
        date: cancelDate,
        description: `[AUTO] ยกเลิก${label} ${docNo}${isReceipt ? ` (${d.customerName || ""})` : ` (${d.payeeName || ""})`}: ${reason}`,
        reference: docNo,
        uid: apiUser.uid,
        reason,
      });

      certs.forEach((c) => tx.set(adminDb.doc(`companies/${companyId}/withholding_taxes/${c}`), {
        status: "Cancelled", isDeleted: true, cancelReason: `ยกเลิก${label} ${docNo}: ${reason}`, cancelledBy: apiUser.uid, cancelledAt: now, updatedAt: now,
      }, { merge: true }));

      tx.update(docRef, {
        status: "cancelled",
        cancelReason: reason,
        cancelDate,
        cancelledBy: apiUser.uid,
        cancelledAt: now,
        journalAction: journal.mode,
        ...(journal.reversalId ? { reversalJournalId: journal.reversalId } : {}),
        updatedAt: now,
      });

      return { docNo, journal: journal.mode, reversalJournalId: journal.reversalId || null, restored, cancelledCertificates: certs };
    });

    await auditServer.logUpdate(apiUser.uid, companyId, isReceipt ? "RECEIPT" : "PAYMENT", docNo, { status: "posted" }, { status: "cancelled", reason, journal: result.journal });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    if (String(error?.message || "").includes("ปิดงบ")) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    console.error("[DOCUMENT_CANCEL_ERROR]:", error);
    return NextResponse.json({ success: false, error: "ยกเลิกเอกสารไม่สำเร็จ" }, { status: 500 });
  }
}
