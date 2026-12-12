import { NextResponse } from "next/server";
import * as admin from "firebase-admin";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { can } from "@/lib/permissions";
import { prepareSequence } from "@/lib/sequence-server";
import { sellerSnapshot } from "@/lib/documents/seller.server";
import { assertPeriodOpen } from "@/lib/period-close-service";
import { auditServer } from "@/services/audit.server";
import { computeDocTotals, normalizeVatMode } from "@/lib/doc-totals";
import { roundBaht } from "@/lib/money";
import { deductionProblem, invoiceAfterDeposit, openDeposits, salesOrderTotals, sumDeposits } from "@/lib/deposits";
import { splitRevenueByAccount } from "@/lib/revenue-accounts";
import { getCompanySettings } from "@/lib/company-settings.server";
import { addDays, todayIn } from "@/lib/datetime";

/**
 * [API-SERVER] ออกใบกำกับภาษี/ใบแจ้งหนี้ + ใบวางบิล จากใบสั่งขาย
 * Endpoint: POST /api/sales/tax-invoice  { companyId, salesOrderId }
 *
 * ทำในทรานแซกชันเดียว:
 *  - เลขใบกำกับภาษี (IV) และใบวางบิล (BL) ออกพร้อมการบันทึก -> เลขเรียงต่อเนื่อง ไม่ข้าม (ข้อกำหนดสรรพากร)
 *    รูปแบบเลขตั้งได้ที่ ตั้งค่า > รูปแบบเลขที่ (companies/{id}/settings/sequence_formats)
 *  - เก็บข้อมูลผู้ขาย ณ วันที่ออก (sellerSnapshot) สำหรับพิมพ์ซ้ำตาม ม.86/4
 *  - ใบสั่งขายออกใบกำกับได้ครั้งเดียว (กดซ้ำ/สองคนพร้อมกันไม่ได้ใบซ้ำ)
 *  - บันทึกบัญชี (รออนุมัติ) ลงวันที่ออกใบ: Dr ลูกหนี้ 1131-00 / Cr รายได้, Cr ภาษีขาย 2121-00
 *    รายได้แยกตามชนิดรายการ: สินค้า 4111-00 / งานบริการและค่าแรง 4112-00 (src/lib/revenue-accounts.ts)
 *  - วันที่ออก วันครบกำหนด และอัตรา VAT มาจากตั้งค่าบริษัท (เขตเวลา, vatRate)
 *  - ใบแจ้งหนี้มียอดค้าง (balance) ให้รับชำระผ่าน /api/finance/receipts
 *  - หักเงินมัดจำที่รับไว้ (/api/sales/deposits) อัตโนมัติ: ภาษีขายของใบนี้ = VAT ทั้งใบ − VAT ที่ออกกับมัดจำแล้ว
 *    Dr 1131-00 (ยอดรวม − มัดจำ), Dr 2151-00 (มัดจำก่อน VAT) / Cr รายได้ (ทั้งใบ), Cr 2121-00 (VAT ที่เหลือ)
 */

const r2 = roundBaht;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = String(body.companyId || "").trim();
    const soId = String(body.salesOrderId || "").trim();
    if (!companyId || !soId) throw new ApiAuthError(400, "ข้อมูลไม่ครบ");
    const apiUser = await requireApiUser(request, companyId);
    if (!can(apiUser.roles, "sales:billing") && !can(apiUser.roles, "finance:edit")) throw new ApiAuthError(403, "ออกเอกสารเรียกเก็บเงินได้เฉพาะฝ่ายบัญชี/การเงินหรือฝ่ายขายที่มีสิทธิ์วางบิล");

    const { timezone, vatRate } = await getCompanySettings(companyId);
    const issueDate = todayIn(timezone);
    await assertPeriodOpen(companyId, issueDate);

    const soRef = adminDb.doc(`companies/${companyId}/sales_orders/${soId}`);
    const invRef = adminDb.collection(`companies/${companyId}/invoices`).doc();
    const bnRef = adminDb.collection(`companies/${companyId}/billing_notes`).doc();
    const journalRef = adminDb.collection(`companies/${companyId}/journal_entries`).doc();
    const [takeInv, takeBn, seller] = await Promise.all([prepareSequence("IV", companyId), prepareSequence("BL", companyId), sellerSnapshot(companyId)]);
    const now = admin.firestore.FieldValue.serverTimestamp();

    const result = await adminDb.runTransaction(async (tx) => {
      // ---- อ่าน ----
      const snap = await tx.get(soRef);
      if (!snap.exists) throw new ApiAuthError(404, "ไม่พบใบสั่งขาย");
      const so = snap.data()!;
      const soNo = so.documentNo || so.soId || so.orderId || soId;
      if (so.isSample) throw new ApiAuthError(400, `${soNo} เป็นเอกสารตัวอย่าง`);
      if (so.isDeleted === true || String(so.status || "").toUpperCase() === "CANCELLED") throw new ApiAuthError(409, `${soNo} ถูกยกเลิกแล้ว`);
      if (so.invoiceNo || String(so.status || "").toUpperCase() === "COMPLETED") throw new ApiAuthError(409, `${soNo} ออกใบกำกับภาษีไปแล้ว (${so.invoiceNo || "-"})`);
      const depSnap = await tx.get(adminDb.collection(`companies/${companyId}/receipts`).where("salesOrderId", "==", soId));
      const deposits = openDeposits(depSnap.docs.map((d) => ({ id: d.id, data: d.data() })));
      const depositByNo = new Map(depSnap.docs.map((d) => [String(d.data().receiptNo || d.id), d.ref]));
      const inv = await takeInv(tx);
      const bn = await takeBn(tx);

      // ---- คำนวณ ----
      const doc = salesOrderTotals(so, vatRate);
      const { vatType, subTotal, vatAmount, grandTotal } = doc;
      if (!(grandTotal > 0)) throw new ApiAuthError(400, `${soNo} ไม่มียอดขาย`);
      const dep = sumDeposits(deposits);
      const depProblem = deductionProblem(doc, dep);
      if (depProblem) throw new ApiAuthError(409, `${soNo}: ${depProblem}`);
      const termDays = Number(so.paymentTermDays ?? so.paymentTermDay ?? 30);
      const dueDate = addDays(issueDate, Number.isFinite(termDays) ? termDays : 30);
      const customerName = so.customerName || so.customerSnapshot?.name || "";
      const isVatRegistered = (so.isVatRegistered ?? true) && vatType !== "Non-VAT";
      const ref = { referenceNo: so.referenceNo || so.customerPoNo || so.quotationRefNo || "", customerPoNo: so.customerPoNo || so.referenceNo || "" };
      // หัก ณ ที่จ่ายที่ลูกค้าจะหัก (ค่าบริการ ฯลฯ) ตามใบสั่งขาย — ใบสั่งขายรุ่นเก่าคำนวณจากรายการ
      const whtFull = r2(Math.min(subTotal, Number.isFinite(Number(so.whtAmount)) && so.whtAmount !== undefined
        ? Number(so.whtAmount)
        : computeDocTotals(Array.isArray(so.items) ? so.items : [], normalizeVatMode(vatType), "lines", Number(so.docDiscountAmount) || 0, vatRate).whtAmount));
      // หลังหักมัดจำ: ยอดค้าง, หัก ณ ที่จ่ายที่เหลือ, ยอดลงบัญชี
      const after = invoiceAfterDeposit(doc, dep, whtFull);
      const { whtAmount, netPayable } = after;
      const depositDeducted = dep.receiptNos.length ? { depositDeducted: dep } : {};
      // อัตราตั้งต้นตอนรับชำระ: ทุกบรรทัดหักอัตราเดียวกัน (เช่น งานบริการล้วน 3%) — รายการผสมให้ผู้รับเงินเลือกเอง
      const soItems: any[] = Array.isArray(so.items) ? so.items : [];
      const rates = new Set(soItems.map((l) => Number(l.whtRate) || 0));
      const expectedWhtRate = whtFull > 0 && rates.size === 1 ? Array.from(rates)[0] : 0;
      const extra = {
        quotationNo: so.quotationNo || "", contactPerson: so.contactPerson || "", contactPhone: so.contactPhone || "", contactEmail: so.contactEmail || "",
        remark: so.remark || "", deliveryAddress: so.deliveryAddress || "", paymentTerms: so.paymentTerms || "", projectId: so.projectId || "", projectName: so.projectName || "",
      };

      // ---- เขียน ----
      inv.commit();
      bn.commit();
      tx.create(invRef, {
        id: invRef.id, companyId,
        invoiceId: inv.number, invoiceNo: inv.number, documentNo: inv.number, docNumber: inv.number,
        orderRefNo: soNo, salesOrderId: soId, ...ref,
        customerSnapshot: so.customerSnapshot || null, customerId: so.customerId || "", customerName,
        sellerSnapshot: seller,
        // พนักงานขาย (จากใบเสนอราคา/ใบสั่งขาย) — รายงานกำไรรายพนักงานขาย
        salesPersonId: String(so.salesPersonId || so.createdBy || ""), salespersonName: String(so.salespersonName || so.createdByEmail || ""),
        issueDate, dueDate,
        items: so.items || [], ...extra,
        isVatRegistered, vatType,
        subTotal, vatAmount, grandTotal, totalDiscount: Number(so.totalDiscount) || 0, whtAmount, netPayable, ...(expectedWhtRate ? { expectedWhtRate } : {}),
        paidAmount: after.paidAmount, balance: after.balance, paymentStatus: after.paymentStatus, ...depositDeducted,
        billingNoteNo: bn.number, journalId: journalRef.id,
        status: "issued",
        createdBy: apiUser.uid, updatedBy: apiUser.uid, createdAt: now, updatedAt: now, isDeleted: false,
      });
      tx.create(bnRef, {
        id: bnRef.id, companyId,
        billingNoteNo: bn.number, documentNo: bn.number, docNumber: bn.number,
        invoiceRefNo: inv.number, invoiceDocId: invRef.id, salesOrderRefNo: soNo, ...ref,
        customerSnapshot: so.customerSnapshot || null, customerId: so.customerId || "", customerName,
        sellerSnapshot: seller,
        issueDate, dueDate, totalAmount: after.balance, whtAmount, netPayable, ...depositDeducted, ...extra,
        status: "issued",
        createdBy: apiUser.uid, updatedBy: apiUser.uid, createdAt: now, updatedAt: now, isDeleted: false,
      });
      tx.update(soRef, { status: "COMPLETED", statusBeforeInvoice: so.status || "Confirmed", invoiceNo: inv.number, invoiceDocId: invRef.id, billingNoteNo: bn.number, updatedAt: now, updatedBy: apiUser.uid });
      for (const no of dep.receiptNos) {
        const ref = depositByNo.get(no);
        if (ref) tx.update(ref, { appliedInvoiceNo: inv.number, appliedInvoiceDocId: invRef.id, appliedAt: now, updatedAt: now });
      }
      const items = [
        ...(after.arDebit > 0 ? [{ accountCode: "1131-00", accountName: "ลูกหนี้การค้า", debit: after.arDebit, credit: 0 }] : []),
        ...(after.depositDebit > 0 ? [{ accountCode: "2151-00", accountName: "เงินรับล่วงหน้าจากลูกค้า", debit: after.depositDebit, credit: 0 }] : []),
        ...splitRevenueByAccount(soItems, subTotal).map((r) => ({ accountCode: r.accountCode, accountName: r.accountName, debit: 0, credit: r.amount })),
        ...(after.vatCredit > 0 ? [{ accountCode: "2121-00", accountName: "ภาษีขาย", debit: 0, credit: after.vatCredit }] : []),
      ];
      tx.set(journalRef, {
        companyId, date: issueDate, bookType: "SV",
        description: `[AUTO] ใบกำกับภาษี ${inv.number} ขายให้ ${customerName}`,
        reference: inv.number, items, totalDebit: after.total, totalCredit: after.total,
        isOfficialTax: isVatRegistered, status: "draft",
        createdBy: apiUser.uid, createdAt: now, updatedAt: now, isDeleted: false,
      });
      return { taxInvoiceId: invRef.id, taxInvoiceNo: inv.number, billingNoteId: bnRef.id, billingNoteNo: bn.number, subTotal, vatAmount, grandTotal, vatType, soNo, depositDeducted: dep.gross, balance: after.balance };
    });

    await auditServer.logCreate(apiUser.uid, companyId, "TAX_INVOICE", result.taxInvoiceNo, { salesOrder: result.soNo, grandTotal: result.grandTotal });
    await auditServer.logCreate(apiUser.uid, companyId, "BILLING_NOTE", result.billingNoteNo, { invoice: result.taxInvoiceNo });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    if (String(error?.message || "").includes("ปิดงบ")) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    console.error("[TAX_INVOICE_ERROR]:", error);
    return NextResponse.json({ success: false, error: "ออกใบกำกับภาษีไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
  }
}
