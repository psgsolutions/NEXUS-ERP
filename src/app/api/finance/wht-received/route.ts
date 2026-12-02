import { NextResponse } from "next/server";
import * as admin from "firebase-admin";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { can } from "@/lib/permissions";
import { auditServer } from "@/services/audit.server";
import { getCompanySettings } from "@/lib/company-settings.server";
import { todayIn } from "@/lib/datetime";
import { summarizeWhtReceived, validateRange, validateWhtCert, whtReceivedRow, type WhtReceivedRow } from "@/lib/wht-received";

/**
 * [API-SERVER] ทะเบียนภาษีเงินได้ถูกหัก ณ ที่จ่าย (ลูกค้าหักไว้ตอนจ่ายเงินให้เรา)
 * Endpoint: POST /api/finance/wht-received
 *  - { companyId, action: "list", from, to, status?: "all" | "pending" | "received" }
 *      ใบเสร็จที่มีภาษีถูกหัก ในช่วงวันที่รับชำระ (ไม่เกิน 1 ปี) + สรุปยอดรวมและแยกลูกค้า
 *      สิทธิ์ finance:view
 *  - { companyId, action: "mark", receiptNo, certNo, receivedDate, note? }
 *      บันทึกว่าได้รับหนังสือรับรอง 50 ทวิ แล้ว (แก้เลขหรือวันที่ได้ด้วยคำสั่งเดิม) · สิทธิ์ finance:edit
 *  - { companyId, action: "clear", receiptNo }
 *      ยกเลิกสถานะได้รับหนังสือ (กรอกผิดใบ) · สิทธิ์ finance:edit
 *
 * ไม่สร้างหรือแก้รายการบัญชี: ยอดภาษีถูกหักลงบัญชี 1154-00 ไปแล้วตอนออกใบเสร็จ (/api/finance/receipts)
 * ใบเสร็จเขียนผ่าน API เท่านั้น (firestore.rules) จึงเก็บสถานะหนังสือในฟิลด์ whtCert ของใบเสร็จได้โดยไม่ต้องเพิ่มคอลเลกชันหรือกฎใหม่
 */

const str = (v: any, max = 300) => String(v ?? "").trim().slice(0, max);
const MAX_ROWS = 2000;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = str(body.companyId, 80);
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const apiUser = await requireApiUser(request, companyId);
    const action = str(body.action, 20);

    if (action === "list") {
      if (!can(apiUser.roles, "finance:view")) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอ");
      const from = str(body.from, 10), to = str(body.to, 10);
      const bad = validateRange(from, to);
      if (bad) throw new ApiAuthError(400, bad);
      const snap = await adminDb.collection(`companies/${companyId}/receipts`)
        .where("paymentDate", ">=", from).where("paymentDate", "<=", to)
        .limit(MAX_ROWS).get();
      const status = str(body.status, 10);
      const all = snap.docs
        .map((d) => whtReceivedRow(d.id, d.data()))
        .filter((r): r is WhtReceivedRow => !!r && r.paymentDate >= from && r.paymentDate <= to)
        .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.receiptNo.localeCompare(b.receiptNo));
      const rows = status === "pending" ? all.filter((r) => !r.cert) : status === "received" ? all.filter((r) => !!r.cert) : all;
      return NextResponse.json({ success: true, from, to, rows, summary: summarizeWhtReceived(all), truncated: snap.size >= MAX_ROWS });
    }

    if (action === "mark" || action === "clear") {
      if (!can(apiUser.roles, "finance:edit")) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอ");
      const receiptNo = str(body.receiptNo, 60);
      if (!receiptNo || receiptNo.includes("/")) throw new ApiAuthError(400, "เลขที่ใบเสร็จไม่ถูกต้อง");
      const { timezone } = await getCompanySettings(companyId);
      const today = todayIn(timezone);
      const ref = adminDb.doc(`companies/${companyId}/receipts/${receiptNo}`);
      const now = admin.firestore.FieldValue.serverTimestamp();

      const result = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new ApiAuthError(404, `ไม่พบใบเสร็จ ${receiptNo}`);
        const r = snap.data()!;
        const row = whtReceivedRow(snap.id, r);
        if (!row) throw new ApiAuthError(400, `ใบเสร็จ ${receiptNo} ไม่มีภาษีถูกหัก ณ ที่จ่าย หรือถูกยกเลิกแล้ว`);
        const before = r.whtCert || null;
        if (action === "clear") {
          tx.update(ref, { whtCert: admin.firestore.FieldValue.delete(), updatedAt: now, updatedBy: apiUser.uid });
          return { before, after: null };
        }
        const bad = validateWhtCert({ certNo: body.certNo, receivedDate: body.receivedDate }, row.paymentDate, today);
        if (bad) throw new ApiAuthError(400, bad);
        const after = {
          certNo: str(body.certNo, 60), receivedDate: str(body.receivedDate, 10), note: str(body.note, 300),
          recordedBy: apiUser.uid, recordedAt: now,
        };
        tx.update(ref, { whtCert: after, updatedAt: now, updatedBy: apiUser.uid });
        return { before, after: { certNo: after.certNo, receivedDate: after.receivedDate, note: after.note } };
      });

      await auditServer.logUpdate(apiUser.uid, companyId, "RECEIPT", receiptNo, { whtCert: result.before }, { whtCert: result.after });
      return NextResponse.json({ success: true, receiptNo, whtCert: result.after });
    }

    throw new ApiAuthError(400, "คำสั่งไม่ถูกต้อง");
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("[WHT_RECEIVED_ERROR]:", error);
    return NextResponse.json({ success: false, error: "ดำเนินการทะเบียนภาษีถูกหักไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
  }
}
