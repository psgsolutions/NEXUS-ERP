import { NextResponse } from "next/server";
import * as admin from "firebase-admin";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { can } from "@/lib/permissions";
import { prepareSequence } from "@/lib/sequence-server";
import { assertPeriodOpen } from "@/lib/period-close-service";
import { resolveBankTarget } from "@/lib/bank-cheque.server";
import { priorResult, rememberResult, requestKeyOf } from "@/lib/idempotency.server";
import { getCompanySettings } from "@/lib/company-settings.server";
import { formatAmount } from "@/lib/company-settings";
import { todayIn } from "@/lib/datetime";
import { fromSatang, toSatang } from "@/lib/money";
import { auditServer } from "@/services/audit.server";
import { adjustLimit, fundJournal, normalizeVoucherItems, replenishmentJournal, voucherTotals, type FundSource, type VoucherItem } from "@/lib/petty-cash";

/**
 * [API-SERVER] เงินสดย่อยแบบกำหนดวงเงิน
 * Endpoint: POST /api/finance/petty-cash   { companyId, action, ... }
 * ข้อมูล: companies/{c}/petty_cash/{fundId} (กองทุน) และ companies/{c}/petty_cash/{fundId}/vouchers/{PCV...} (ใบสำคัญจ่าย)
 *
 *  - list         { fundId? }  กองทุนทั้งหมด (ฝ่ายบัญชี) หรือเฉพาะที่ตนถือ · ระบุ fundId = ใบสำคัญจ่ายของกองทุนนั้น (ล่าสุด 200 ใบ)
 *  - setup        { name, custodianUid, custodianName, limit, source: CASH|TRANSFER, bankAccountId?|bankAccount?, date }
 *                 Dr เงินสดย่อย 1111-01 / Cr เงินสด-เงินฝาก (ร่าง)
 *  - adjust       { fundId, limit, source, bank..., date }   ปรับวงเงิน (เพิ่ม: จ่ายเข้า, ลด: คืนเงิน ไม่เกินเงินในมือ)
 *  - spend        { fundId, date, payee, items: [{ accountCode, description, amount, vat, taxInvoiceNo? }], requestKey? }
 *                 ผู้ถือเงินหรือฝ่ายบัญชีบันทึกใบสำคัญจ่ายเงินสดย่อย (เลข PCV) ยังไม่ลงบัญชี · ยอดรวมต้องไม่เกินเงินในมือ
 *  - cancelVoucher { fundId, voucherNo, reason }   ยกเลิกใบที่ยังไม่เบิกชดเชย (เงินในมือคืน)
 *  - replenish    { fundId, voucherNos?, source, bank..., date }  เบิกชดเชย (ไม่ระบุ = ทุกใบที่ค้าง)
 *                 Dr ค่าใช้จ่ายตามรายการ + ภาษีซื้อ 1151-00 / Cr เงินสด-เงินฝาก (ร่าง)
 *  - close        { fundId, source, bank..., date }  ปิดกองทุน (ต้องไม่มีใบค้าง) คืนเงินในมือ Dr เงินสด-เงินฝาก / Cr 1111-01
 * ฝ่ายบัญชี (finance:edit) ทำได้ทุกคำสั่ง · ผู้ถือเงินทำได้ list / spend / cancelVoucher ของกองทุนตัวเอง
 * รายการบัญชีเป็นร่างรอฝ่ายบัญชีอนุมัติ · งวดที่ปิดแล้วบันทึกไม่ได้
 */

const str = (v: any, max = 300) => String(v ?? "").trim().slice(0, max);
const isDate = (v: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const idOk = (v: string) => !!v && !v.includes("/");
const MAX_LIMIT = 1_000_000;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = str(body.companyId, 80);
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const apiUser = await requireApiUser(request, companyId);
    const action = str(body.action, 20);
    const base = `companies/${companyId}`;
    const finance = can(apiUser.roles, "finance:edit");
    const { timezone, locale } = await getCompanySettings(companyId);
    const today = todayIn(timezone);
    const now = admin.firestore.FieldValue.serverTimestamp();
    const date = isDate(body.date) ? String(body.date) : today;
    if (date > today) throw new ApiAuthError(400, "วันที่ต้องไม่เป็นวันในอนาคต");
    const baht = (n: number) => formatAmount(n, locale);
    const fundRef = (id: string) => adminDb.doc(`${base}/petty_cash/${id}`);
    const fundId = str(body.fundId, 120);

    // ---------------- ดูข้อมูล ----------------
    if (action === "list") {
      const canView = can(apiUser.roles, "finance:view");
      if (fundId) {
        if (!idOk(fundId)) throw new ApiAuthError(400, "ไม่พบกองทุนเงินสดย่อย");
        const f = await fundRef(fundId).get();
        if (!f.exists) throw new ApiAuthError(404, "ไม่พบกองทุนเงินสดย่อย");
        if (!canView && f.data()!.custodianUid !== apiUser.uid) throw new ApiAuthError(403, "ดูได้เฉพาะผู้ถือเงินและฝ่ายบัญชี");
        const vs = await fundRef(fundId).collection("vouchers").orderBy("date", "desc").limit(200).get();
        return NextResponse.json({ success: true, fund: { id: f.id, ...f.data() }, vouchers: vs.docs.map((d) => ({ id: d.id, ...d.data() })) });
      }
      const q = canView ? adminDb.collection(`${base}/petty_cash`) : adminDb.collection(`${base}/petty_cash`).where("custodianUid", "==", apiUser.uid);
      const fs = await q.get();
      return NextResponse.json({ success: true, funds: fs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((f: any) => f.isDeleted !== true) });
    }

    // ---------------- ใบสำคัญจ่ายเงินสดย่อย ----------------
    if (action === "spend") {
      if (!idOk(fundId)) throw new ApiAuthError(400, "ไม่พบกองทุนเงินสดย่อย");
      const parsed = normalizeVoucherItems(body.items);
      if (parsed.error !== undefined) throw new ApiAuthError(400, parsed.error);
      const items = parsed.items;
      const payee = str(body.payee, 200);
      if (!payee) throw new ApiAuthError(400, "ระบุผู้รับเงิน");
      const t = voucherTotals(items);
      const take = await prepareSequence("PCV", companyId);
      const requestKey = requestKeyOf(body.requestKey);
      type Done = { voucherNo: string; total: number; balance: number; replayed?: boolean };
      const result = await adminDb.runTransaction(async (tx): Promise<Done> => {
        const prior = await priorResult<Done>(tx, companyId, "petty_cash", requestKey);
        if (prior) return { ...prior, replayed: true };
        const snap = await tx.get(fundRef(fundId));
        if (!snap.exists) throw new ApiAuthError(404, "ไม่พบกองทุนเงินสดย่อย");
        const f = snap.data()!;
        if (f.custodianUid !== apiUser.uid && !finance) throw new ApiAuthError(403, "บันทึกได้เฉพาะผู้ถือเงินและฝ่ายบัญชี");
        if (f.status !== "ACTIVE") throw new ApiAuthError(409, `${f.name} ปิดแล้ว`);
        if (date < String(f.openDate || "")) throw new ApiAuthError(400, "วันที่จ่ายต้องไม่ก่อนวันที่ตั้งกองทุน");
        if (toSatang(t.total) > toSatang(f.balance)) throw new ApiAuthError(400, `ยอดจ่ายเกินเงินสดในมือ (คงเหลือ ${baht(Number(f.balance) || 0)} บาท) ให้เบิกชดเชยก่อน`);
        const seq = await take(tx);
        const balance = fromSatang(toSatang(f.balance) - toSatang(t.total));
        seq.commit();
        tx.create(fundRef(fundId).collection("vouchers").doc(seq.number), {
          companyId, fundId, fundName: f.name, voucherNo: seq.number, date, payee, items,
          total: t.total, vat: t.vat, net: t.net, status: "PENDING", note: str(body.note, 500),
          createdBy: apiUser.uid, createdAt: now, updatedAt: now, isDeleted: false,
        });
        tx.update(snap.ref, { balance, pendingTotal: fromSatang(toSatang(f.pendingTotal) + toSatang(t.total)), pendingCount: (Number(f.pendingCount) || 0) + 1, updatedAt: now });
        const done: Done = { voucherNo: seq.number, total: t.total, balance };
        rememberResult(tx, companyId, "petty_cash", requestKey, apiUser.uid, done);
        return done;
      });
      if (!result.replayed) await auditServer.logCreate(apiUser.uid, companyId, "PETTY_CASH_VOUCHER", result.voucherNo, { fundId, total: result.total });
      return NextResponse.json({ success: true, ...result });
    }

    if (action === "cancelVoucher") {
      const voucherNo = str(body.voucherNo, 60);
      const reason = str(body.reason, 300);
      if (!idOk(fundId) || !idOk(voucherNo)) throw new ApiAuthError(400, "ไม่พบใบสำคัญจ่าย");
      if (!reason) throw new ApiAuthError(400, "กรุณาระบุเหตุผลการยกเลิก");
      const vRef = fundRef(fundId).collection("vouchers").doc(voucherNo);
      const result = await adminDb.runTransaction(async (tx) => {
        const [fs, vs] = await tx.getAll(fundRef(fundId), vRef);
        if (!fs.exists || !vs.exists) throw new ApiAuthError(404, `ไม่พบใบสำคัญจ่าย ${voucherNo}`);
        const f = fs.data()!, v = vs.data()!;
        if (f.custodianUid !== apiUser.uid && !finance) throw new ApiAuthError(403, "ยกเลิกได้เฉพาะผู้ถือเงินและฝ่ายบัญชี");
        if (v.status !== "PENDING") throw new ApiAuthError(409, `${voucherNo} ${v.status === "REIMBURSED" ? "เบิกชดเชยแล้ว ยกเลิกไม่ได้" : "ถูกยกเลิกไปแล้ว"}`);
        const balance = fromSatang(toSatang(f.balance) + toSatang(v.total));
        tx.update(vRef, { status: "CANCELLED", cancelReason: reason, cancelledBy: apiUser.uid, cancelledAt: now, updatedAt: now });
        tx.update(fs.ref, { balance, pendingTotal: fromSatang(Math.max(0, toSatang(f.pendingTotal) - toSatang(v.total))), pendingCount: Math.max(0, (Number(f.pendingCount) || 0) - 1), updatedAt: now });
        return { voucherNo, balance };
      });
      await auditServer.logUpdate(apiUser.uid, companyId, "PETTY_CASH_VOUCHER", voucherNo, { status: "PENDING" }, { status: "CANCELLED", reason });
      return NextResponse.json({ success: true, ...result });
    }

    // ---------------- งานของฝ่ายบัญชี ----------------
    if (!["setup", "adjust", "replenish", "close"].includes(action)) throw new ApiAuthError(400, "ไม่รู้จักคำสั่ง");
    if (!finance) throw new ApiAuthError(403, "จัดการกองทุนเงินสดย่อยได้เฉพาะฝ่ายบัญชี/การเงิน");
    const source: FundSource = body.source === "CASH" ? "CASH" : "TRANSFER";
    const bank = await resolveBankTarget(companyId, source, body, action === "close" ? "รับเงิน" : "จ่ายเงิน");
    await assertPeriodOpen(companyId, date);
    const journalRef = adminDb.collection(`${base}/journal_entries`).doc();
    const writeJournal = (tx: FirebaseFirestore.Transaction, j: ReturnType<typeof fundJournal>, bookType: "PV" | "RV", reference: string, description: string) => {
      if (!j.balanced) throw new Error(`บัญชีไม่สมดุล ${j.totalDebit}/${j.totalCredit}`);
      tx.set(journalRef, {
        companyId, date, bookType, status: "draft", reference, description: `[AUTO] ${description}`.slice(0, 500),
        items: j.lines, totalDebit: j.totalDebit, totalCredit: j.totalCredit,
        createdBy: apiUser.uid, createdAt: now, updatedAt: now, isDeleted: false,
      });
    };
    const sourceInfo = { source, bankAccountId: bank.bankAccountId, bankAccount: bank.bankAccount };

    if (action === "setup") {
      const name = str(body.name, 120);
      const custodianUid = str(body.custodianUid, 128);
      const limit = toSatang(body.limit);
      if (!name) throw new ApiAuthError(400, "ระบุชื่อกองทุน เช่น เงินสดย่อยสำนักงาน");
      if (!idOk(custodianUid)) throw new ApiAuthError(400, "เลือกผู้ถือเงินสดย่อย");
      if (!(limit > 0) || limit > toSatang(MAX_LIMIT)) throw new ApiAuthError(400, "ระบุวงเงินให้ถูกต้อง");
      const ref = adminDb.collection(`${base}/petty_cash`).doc();
      const amount = fromSatang(limit);
      await adminDb.runTransaction(async (tx) => {
        tx.create(ref, {
          companyId, name, custodianUid, custodianName: str(body.custodianName, 120) || custodianUid,
          limit: amount, balance: amount, pendingTotal: 0, pendingCount: 0, status: "ACTIVE", openDate: date,
          ...sourceInfo, setupJournalId: journalRef.id,
          createdBy: apiUser.uid, createdAt: now, updatedAt: now, isDeleted: false,
        });
        writeJournal(tx, fundJournal(amount, source), "PV", name, `ตั้งวงเงิน${name} ${baht(amount)} บาท`);
      });
      await auditServer.logCreate(apiUser.uid, companyId, "PETTY_CASH_FUND", ref.id, { name, limit: amount, custodianUid });
      return NextResponse.json({ success: true, fundId: ref.id, limit: amount, balance: amount });
    }

    if (!idOk(fundId)) throw new ApiAuthError(400, "ไม่พบกองทุนเงินสดย่อย");

    if (action === "adjust") {
      const result = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(fundRef(fundId));
        if (!snap.exists) throw new ApiAuthError(404, "ไม่พบกองทุนเงินสดย่อย");
        const f = snap.data()!;
        if (f.status !== "ACTIVE") throw new ApiAuthError(409, `${f.name} ปิดแล้ว`);
        if (toSatang(body.limit) > toSatang(MAX_LIMIT)) throw new ApiAuthError(400, "ระบุวงเงินให้ถูกต้อง");
        const r = adjustLimit({ limit: Number(f.limit) || 0, balance: Number(f.balance) || 0 }, Number(body.limit));
        if ("error" in r) throw new ApiAuthError(400, r.error);
        const limit = fromSatang(toSatang(body.limit));
        writeJournal(tx, fundJournal(r.delta, source), r.delta > 0 ? "PV" : "RV", f.name, `${r.delta > 0 ? "เพิ่ม" : "ลด"}วงเงิน${f.name} จาก ${baht(Number(f.limit) || 0)} เป็น ${baht(limit)} บาท`);
        tx.update(snap.ref, {
          limit, balance: r.balance, updatedAt: now,
          limitHistory: admin.firestore.FieldValue.arrayUnion({ from: Number(f.limit) || 0, to: limit, date, journalId: journalRef.id, by: apiUser.uid }),
        });
        return { from: Number(f.limit) || 0, limit, balance: r.balance };
      });
      await auditServer.logUpdate(apiUser.uid, companyId, "PETTY_CASH_FUND", fundId, { limit: result.from }, { limit: result.limit });
      return NextResponse.json({ success: true, ...result });
    }

    if (action === "replenish") {
      const wanted: string[] = Array.isArray(body.voucherNos) ? body.voucherNos.map((x: any) => str(x, 60)).filter(idOk).slice(0, 200) : [];
      const pendingQuery = fundRef(fundId).collection("vouchers").where("status", "==", "PENDING");
      const result = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(fundRef(fundId));
        if (!snap.exists) throw new ApiAuthError(404, "ไม่พบกองทุนเงินสดย่อย");
        const f = snap.data()!;
        if (f.status !== "ACTIVE") throw new ApiAuthError(409, `${f.name} ปิดแล้ว`);
        const pending = (await tx.get(pendingQuery)).docs;
        const chosen = wanted.length ? pending.filter((d) => wanted.includes(d.id)) : pending;
        if (wanted.length && chosen.length !== wanted.length) throw new ApiAuthError(409, "มีใบสำคัญจ่ายที่เลือกถูกเบิกชดเชยหรือยกเลิกไปแล้ว");
        if (!chosen.length) throw new ApiAuthError(400, "ไม่มีใบสำคัญจ่ายที่รอเบิกชดเชย");
        const vouchers = chosen.map((d) => d.data() as { items: VoucherItem[]; date: string; voucherNo: string; total: number });
        if (vouchers.some((v) => String(v.date) > date)) throw new ApiAuthError(400, "วันที่เบิกชดเชยต้องไม่ก่อนวันที่ของใบสำคัญจ่าย");
        const j = replenishmentJournal(vouchers, source);
        const nos = vouchers.map((v) => v.voucherNo).sort();
        writeJournal(tx, j, "PV", nos.length === 1 ? nos[0] : `${nos[0]}–${nos[nos.length - 1]}`, `เบิกชดเชย${f.name} ${nos.length} ใบ (${nos.join(", ")})`);
        for (const d of chosen) tx.update(d.ref, { status: "REIMBURSED", replenishJournalId: journalRef.id, replenishDate: date, reimbursedBy: apiUser.uid, updatedAt: now });
        const balance = fromSatang(toSatang(f.balance) + toSatang(j.total));
        if (toSatang(balance) > toSatang(f.limit)) throw new Error(`เงินในมือเกินวงเงิน ${balance}/${f.limit}`);
        tx.update(snap.ref, {
          balance, pendingTotal: fromSatang(Math.max(0, toSatang(f.pendingTotal) - toSatang(j.total))), pendingCount: Math.max(0, (Number(f.pendingCount) || 0) - chosen.length),
          lastReplenishDate: date, updatedAt: now,
        });
        return { voucherNos: nos, total: j.total, vat: j.vat, balance, journalId: journalRef.id };
      });
      await auditServer.logUpdate(apiUser.uid, companyId, "PETTY_CASH_FUND", fundId, {}, { replenished: result.voucherNos, total: result.total });
      return NextResponse.json({ success: true, ...result });
    }

    // close
    const reason = str(body.reason, 300);
    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(fundRef(fundId));
      if (!snap.exists) throw new ApiAuthError(404, "ไม่พบกองทุนเงินสดย่อย");
      const f = snap.data()!;
      if (f.status !== "ACTIVE") throw new ApiAuthError(409, `${f.name} ปิดไปแล้ว`);
      const pending = await tx.get(fundRef(fundId).collection("vouchers").where("status", "==", "PENDING").limit(1));
      if (!pending.empty) throw new ApiAuthError(409, "ยังมีใบสำคัญจ่ายที่รอเบิกชดเชย ให้เบิกชดเชยหรือยกเลิกก่อนปิดกองทุน");
      const cash = Number(f.balance) || 0;
      // เงินในมือต้องเท่าวงเงินเมื่อไม่มีใบค้าง (ถ้าไม่ตรง แปลว่าข้อมูลผิดปกติ ให้ตรวจก่อน)
      if (toSatang(cash) !== toSatang(f.limit)) throw new ApiAuthError(409, `เงินในมือ (${baht(cash)}) ไม่เท่าวงเงิน (${baht(Number(f.limit) || 0)}) ตรวจสอบก่อนปิด`);
      writeJournal(tx, fundJournal(-cash, source), "RV", f.name, `ปิด${f.name} คืนเงิน ${baht(cash)} บาท${reason ? `: ${reason}` : ""}`);
      tx.update(snap.ref, { status: "CLOSED", balance: 0, limit: 0, closeDate: date, closeReason: reason, closeJournalId: journalRef.id, closedBy: apiUser.uid, ...sourceInfo, updatedAt: now });
      return { returned: cash };
    });
    await auditServer.logUpdate(apiUser.uid, companyId, "PETTY_CASH_FUND", fundId, { status: "ACTIVE" }, { status: "CLOSED", ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    if (String(error?.message || "").includes("ปิดงบ")) return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    console.error("[PETTY_CASH_ERROR]:", error);
    return NextResponse.json({ success: false, error: "บันทึกเงินสดย่อยไม่สำเร็จ" }, { status: 500 });
  }
}
