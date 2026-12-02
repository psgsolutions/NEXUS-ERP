import { NextResponse } from "next/server";
import { EWALLET_METHOD } from "@/lib/payment-channels";
import * as admin from "firebase-admin";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { can } from "@/lib/permissions";
import { prepareSequence } from "@/lib/sequence-server";
import { sellerSnapshot } from "@/lib/documents/seller.server";
import { assertPeriodOpen } from "@/lib/period-close-service";
import { voidOrReverseJournal } from "@/lib/journal-reversal.server";
import { readChequeForCancel, resolveBankTarget, writeCheque } from "@/lib/bank-cheque.server";
import { priorResult, rememberResult, requestKeyOf } from "@/lib/idempotency.server";
import { getCompanySettings } from "@/lib/company-settings.server";
import { formatAmount } from "@/lib/company-settings";
import { todayIn } from "@/lib/datetime";
import { auditServer } from "@/services/audit.server";
import { depositAmounts, depositRoom, openDeposits, salesOrderTotals } from "@/lib/deposits";
import { toSatang } from "@/lib/money";

/**
 * [API-SERVER] ใบรับเงินมัดจำ / ใบกำกับภาษี (รับเงินล่วงหน้าตามใบสั่งขาย ก่อนออกใบกำกับภาษีเต็มจำนวน)
 * Endpoint: POST /api/sales/deposits
 *
 *  - { companyId, action: "create", salesOrderId, amount (ยอดที่ลูกค้าจ่ายรวม VAT ก่อนหัก ณ ที่จ่าย), paymentDate,
 *      paymentMethod: CASH|TRANSFER|CHEQUE|EWALLET, bankAccountId? | bankAccount?, chequeNo?, chequeDate?, chequeBank?,
 *      whtRate?, reference?, note?, requestKey? }
 *      เลขที่ออกจากเล่มใบเสร็จ (RE) ในทรานแซกชันเดียวกัน เก็บใน companies/{id}/receipts (docKind "deposit")
 *      บันทึกบัญชี (รออนุมัติ) ลงวันที่รับเงิน:
 *        Dr เงินสด 1111-00 / เงินฝาก 1112-00 / e-Wallet 1114-00 (เงินที่ได้รับจริง), Dr ภาษีถูกหัก 1154-00
 *        Cr เงินรับล่วงหน้าจากลูกค้า 2151-00 (ก่อน VAT), Cr ภาษีขาย 2121-00
 *      มัดจำรวมต้องไม่เกินยอดรวมของใบสั่งขาย · ใบสั่งขายที่ออกใบกำกับภาษีแล้วรับมัดจำไม่ได้
 *  - { companyId, action: "cancel", receiptNo, reason, cancelDate? }
 *      ยกเลิกได้เฉพาะมัดจำที่ยังไม่ถูกหักในใบกำกับภาษี · กลับรายการบัญชีแบบเดียวกับยกเลิกใบเสร็จ
 *
 * ตอนออกใบกำกับภาษี (/api/sales/tax-invoice) ระบบหักมัดจำที่ยังไม่ถูกหักของใบสั่งขายนั้นให้เอง
 * มัดจำไม่มีรายการใบแจ้งหนี้ (lines ว่าง) จึงยกเลิกผ่าน /api/finance/document-cancel ไม่ได้ ต้องยกเลิกที่นี่
 */

const METHODS = {
  CASH: { label: "เงินสด", account: { code: "1111-00", name: "เงินสด" } },
  TRANSFER: { label: "โอนเงิน", account: { code: "1112-00", name: "เงินฝากธนาคาร" } },
  CHEQUE: { label: "เช็ค", account: { code: "1112-00", name: "เงินฝากธนาคาร" } },
  EWALLET: EWALLET_METHOD,
} as const;
type Method = keyof typeof METHODS;

const str = (v: any, max = 300) => String(v ?? "").trim().slice(0, max);
const isDate = (v: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = str(body.companyId, 80);
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const apiUser = await requireApiUser(request, companyId);
    if (!can(apiUser.roles, "finance:edit") && !can(apiUser.roles, "sales:billing")) {
      throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอสำหรับการรับเงินมัดจำ");
    }
    const { timezone, vatRate, whtRates, locale } = await getCompanySettings(companyId);
    const today = todayIn(timezone);
    const action = str(body.action, 20);
    const now = admin.firestore.FieldValue.serverTimestamp();

    // ---------------- รับมัดจำ ----------------
    if (action === "create") {
      const soId = str(body.salesOrderId, 120);
      if (!soId || soId.includes("/")) throw new ApiAuthError(400, "กรุณาเลือกใบสั่งขาย");
      const method = (str(body.paymentMethod).toUpperCase() || "TRANSFER") as Method;
      if (!METHODS[method]) throw new ApiAuthError(400, "วิธีรับชำระไม่ถูกต้อง");
      const paymentDate = isDate(body.paymentDate) ? String(body.paymentDate) : today;
      if (paymentDate > today) throw new ApiAuthError(400, "วันที่รับเงินต้องไม่เป็นวันในอนาคต");
      const amountIn = Number(body.amount);
      if (!Number.isFinite(amountIn) || toSatang(amountIn) <= 0) throw new ApiAuthError(400, "กรุณาระบุยอดมัดจำ");
      const whtRate = whtRates.includes(Number(body.whtRate)) ? Number(body.whtRate) : 0;
      const bank = await resolveBankTarget(companyId, method, body, "รับเงิน");
      await assertPeriodOpen(companyId, paymentDate);

      const soRef = adminDb.doc(`companies/${companyId}/sales_orders/${soId}`);
      const depositsQuery = adminDb.collection(`companies/${companyId}/receipts`).where("salesOrderId", "==", soId);
      const journalRef = adminDb.collection(`companies/${companyId}/journal_entries`).doc();
      const [takeNumber, seller] = await Promise.all([prepareSequence("RE", companyId), sellerSnapshot(companyId)]);
      const requestKey = requestKeyOf(body.requestKey);

      type Done = { receiptNo: string; salesOrderNo: string; gross: number; base: number; vat: number; wht: number; cash: number; remaining: number; replayed?: boolean };
      const result = await adminDb.runTransaction(async (tx): Promise<Done> => {
        const prior = await priorResult<Done>(tx, companyId, "deposit", requestKey);
        if (prior) return { ...prior, replayed: true };
        // ---- อ่าน ----
        const soSnap = await tx.get(soRef);
        if (!soSnap.exists) throw new ApiAuthError(404, "ไม่พบใบสั่งขาย");
        const so = soSnap.data()!;
        const soNo = String(so.documentNo || so.soId || so.orderId || soId);
        if (so.isSample) throw new ApiAuthError(400, `${soNo} เป็นเอกสารตัวอย่าง`);
        if (so.isDeleted === true || String(so.status || "").toUpperCase() === "CANCELLED") throw new ApiAuthError(409, `${soNo} ถูกยกเลิกแล้ว`);
        if (so.invoiceNo || String(so.status || "").toUpperCase() === "COMPLETED") throw new ApiAuthError(409, `${soNo} ออกใบกำกับภาษีแล้ว รับมัดจำเพิ่มไม่ได้ ให้รับชำระที่ใบแจ้งหนี้แทน`);
        const existing = openDeposits((await tx.get(depositsQuery)).docs.map((d) => ({ id: d.id, data: d.data() })));
        const seq = await takeNumber(tx);

        // ---- คำนวณ ----
        const totals = salesOrderTotals(so, vatRate);
        if (!(totals.grandTotal > 0)) throw new ApiAuthError(400, `${soNo} ไม่มียอดขาย`);
        const room = depositRoom(totals.grandTotal, existing);
        if (toSatang(amountIn) > toSatang(room)) throw new ApiAuthError(400, `ยอดมัดจำเกินยอดที่รับได้ของ ${soNo} (รับได้อีก ${formatAmount(room, locale)} บาท)`);
        const a = depositAmounts(amountIn, totals.vatType, vatRate, whtRate);
        const customerName = String(so.customerName || so.customerSnapshot?.name || "");
        const receiptNo = seq.number;
        const account = METHODS[method].account;
        const description = `เงินมัดจำตามใบสั่งขาย ${soNo}`;

        // ---- เขียน ----
        seq.commit();
        tx.create(adminDb.doc(`companies/${companyId}/receipts/${receiptNo}`), {
          companyId, docKind: "deposit",
          sellerSnapshot: seller,
          receiptNo, documentNo: receiptNo,
          customerId: String(so.customerId || ""), customerName,
          customerSnapshot: so.customerSnapshot || null,
          salesOrderId: soId, salesOrderNo: soNo,
          referenceNo: so.referenceNo || so.customerPoNo || "", customerPoNo: so.customerPoNo || "",
          projectId: so.projectId || "", projectName: so.projectName || "",
          paymentDate,
          paymentMethod: method, paymentMethodLabel: METHODS[method].label,
          bankAccountId: bank.bankAccountId, bankAccount: bank.bankAccount,
          ...(bank.cheque ? { cheque: bank.cheque } : {}),
          reference: str(body.reference, 120), note: str(body.note, 500),
          // ไม่มีรายการใบแจ้งหนี้ (มัดจำยังไม่ผูกหนี้) · items ใช้พิมพ์เอกสาร
          lines: [],
          items: [{ lineNo: 1, name: description, qty: 1, unit: "รายการ", price: a.base, amount: a.base }],
          vatType: totals.vatType,
          depositGross: a.gross, depositBase: a.base,
          amount: a.gross, totalApplied: 0, totalWht: a.wht, whtRate, cashReceived: a.cash,
          // ใบรับเงินมัดจำเป็นใบกำกับภาษีด้วย (ภาษีขายเกิดตอนรับเงิน) — รายงานภาษีขายนับจากใบนี้
          ...(a.vat > 0 ? { isTaxInvoice: true } : {}), taxBase: a.base, vatAmount: a.vat,
          appliedInvoiceNo: "",
          journalId: journalRef.id,
          status: "posted", isSample: false, isDeleted: false,
          createdBy: apiUser.uid, createdAt: now, updatedAt: now,
        });
        tx.update(soRef, { depositReceiptNos: admin.firestore.FieldValue.arrayUnion(receiptNo), updatedAt: now, updatedBy: apiUser.uid });
        writeCheque(tx, companyId, bank, { direction: "IN", docKind: "receipt", docNo: receiptNo, docDate: paymentDate, party: customerName, amount: a.cash, uid: apiUser.uid });
        tx.set(journalRef, {
          companyId, date: paymentDate, bookType: "RV",
          description: `[AUTO] รับเงินมัดจำ ${receiptNo} จาก ${customerName} (${soNo})`,
          reference: receiptNo,
          items: [
            { accountCode: account.code, accountName: account.name, debit: a.cash, credit: 0 },
            ...(a.wht > 0 ? [{ accountCode: "1154-00", accountName: "ภาษีเงินได้ถูกหัก ณ ที่จ่าย", debit: a.wht, credit: 0 }] : []),
            { accountCode: "2151-00", accountName: "เงินรับล่วงหน้าจากลูกค้า", debit: 0, credit: a.base },
            ...(a.vat > 0 ? [{ accountCode: "2121-00", accountName: "ภาษีขาย", debit: 0, credit: a.vat }] : []),
          ],
          totalDebit: a.gross, totalCredit: a.gross,
          isOfficialTax: a.vat > 0, status: "draft",
          createdBy: apiUser.uid, createdAt: now, updatedAt: now, isDeleted: false,
        });
        const done: Done = { receiptNo, salesOrderNo: soNo, gross: a.gross, base: a.base, vat: a.vat, wht: a.wht, cash: a.cash, remaining: depositRoom(totals.grandTotal, [...existing, { receiptNo, gross: a.gross, base: a.base, vat: a.vat, wht: a.wht }]) };
        rememberResult(tx, companyId, "deposit", requestKey, apiUser.uid, done);
        return done;
      });
      if (!result.replayed) await auditServer.logCreate(apiUser.uid, companyId, "RECEIPT", result.receiptNo, { kind: "deposit", salesOrderId: soId, ...result });
      return NextResponse.json({ success: true, ...result });
    }

    // ---------------- ยกเลิกมัดจำ ----------------
    if (action === "cancel") {
      if (!can(apiUser.roles, "finance:edit")) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอสำหรับการยกเลิกเอกสาร");
      const receiptNo = str(body.receiptNo, 60);
      const reason = str(body.reason, 300);
      if (!receiptNo || receiptNo.includes("/")) throw new ApiAuthError(400, "เลขที่ใบรับเงินมัดจำไม่ถูกต้อง");
      if (!reason) throw new ApiAuthError(400, "กรุณาระบุเหตุผลการยกเลิก");
      const cancelDate = isDate(body.cancelDate) ? String(body.cancelDate) : today;
      await assertPeriodOpen(companyId, cancelDate);
      const ref = adminDb.doc(`companies/${companyId}/receipts/${receiptNo}`);

      const result = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new ApiAuthError(404, `ไม่พบใบรับเงินมัดจำ ${receiptNo}`);
        const d = snap.data()!;
        if (d.docKind !== "deposit") throw new ApiAuthError(400, `${receiptNo} ไม่ใช่ใบรับเงินมัดจำ`);
        if (String(d.status || "").toLowerCase() === "cancelled") throw new ApiAuthError(409, `${receiptNo} ถูกยกเลิกไปแล้ว`);
        if (d.appliedInvoiceNo) throw new ApiAuthError(409, `${receiptNo} ถูกหักในใบกำกับภาษี ${d.appliedInvoiceNo} แล้ว ยกเลิกไม่ได้`);
        const journalSnap = d.journalId ? await tx.get(adminDb.doc(`companies/${companyId}/journal_entries/${d.journalId}`)) : null;
        const cheque = await readChequeForCancel(tx, companyId, receiptNo);
        const soRef = d.salesOrderId ? adminDb.doc(`companies/${companyId}/sales_orders/${d.salesOrderId}`) : null;
        const soSnap = soRef ? await tx.get(soRef) : null;

        if (cheque && !["CANCELLED", "BOUNCED"].includes(String(cheque.data.status))) {
          tx.update(cheque.ref, { status: "CANCELLED", history: admin.firestore.FieldValue.arrayUnion({ status: "CANCELLED", at: new Date().toISOString(), by: apiUser.uid, note: "ยกเลิกเอกสาร " }), updatedAt: now });
        }
        const journal = voidOrReverseJournal(tx, companyId, journalSnap, {
          date: cancelDate,
          description: `[AUTO] ยกเลิกใบรับเงินมัดจำ ${receiptNo} (${d.customerName || ""}): ${reason}`,
          reference: receiptNo, uid: apiUser.uid, reason,
        });
        if (soRef && soSnap?.exists) tx.update(soRef, { depositReceiptNos: admin.firestore.FieldValue.arrayRemove(receiptNo), updatedAt: now, updatedBy: apiUser.uid });
        tx.update(ref, {
          status: "cancelled", cancelReason: reason, cancelDate, cancelledBy: apiUser.uid, cancelledAt: now,
          journalAction: journal.mode, ...(journal.reversalId ? { reversalJournalId: journal.reversalId } : {}),
          updatedAt: now,
        });
        return { receiptNo, journal: journal.mode, reversalJournalId: journal.reversalId || null };
      });
      await auditServer.logUpdate(apiUser.uid, companyId, "RECEIPT", receiptNo, { status: "posted" }, { status: "cancelled", reason, journal: result.journal });
      return NextResponse.json({ success: true, ...result });
    }

    throw new ApiAuthError(400, "คำสั่งไม่ถูกต้อง");
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    if (String(error?.message || "").includes("ปิดงบ")) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    console.error("[DEPOSIT_API_ERROR]:", error);
    return NextResponse.json({ success: false, error: "บันทึกเงินมัดจำไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
  }
}
