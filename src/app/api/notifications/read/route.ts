import { NextResponse } from "next/server";
import * as admin from "firebase-admin";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";

/**
 * [API-SERVER] ทำเครื่องหมายว่าอ่านแจ้งเตือนแล้ว (เก็บต่อคนใน readBy)
 * Endpoint: POST /api/notifications/read
 * body: { companyId, ids: string[] } · สูงสุด 400 รายการต่อครั้ง · แจ้งเตือนที่ไม่มีอยู่ข้ามไป
 * เขียนแค่ uid ของผู้เรียกลง readBy ไม่แตะช่องอื่น
 */
const MAX_IDS = 400;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = String(body?.companyId ?? "").trim().slice(0, 80);
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const apiUser = await requireApiUser(request, companyId);
    const ids = [...new Set((Array.isArray(body?.ids) ? body.ids : [])
      .map((v: unknown) => String(v ?? "").trim())
      .filter((v: string) => v && v.length <= 120 && !v.includes("/")))].slice(0, MAX_IDS) as string[];
    if (!ids.length) return NextResponse.json({ success: true, updated: 0 });

    const col = adminDb.collection(`companies/${companyId}/notifications`);
    const snaps = await adminDb.getAll(...ids.map((id) => col.doc(id)));
    const batch = adminDb.batch();
    let updated = 0;
    for (const s of snaps) {
      if (!s.exists) continue;
      batch.update(s.ref, { readBy: admin.firestore.FieldValue.arrayUnion(apiUser.uid) });
      updated++;
    }
    if (updated) await batch.commit();
    return NextResponse.json({ success: true, updated });
  } catch (error) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("[NOTIFICATION_READ_ERROR]:", error);
    return NextResponse.json({ success: false, error: "บันทึกสถานะอ่านแล้วไม่สำเร็จ" }, { status: 500 });
  }
}
