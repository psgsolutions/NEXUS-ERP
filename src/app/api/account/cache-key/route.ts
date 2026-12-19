import { NextResponse } from "next/server";
import { hkdfSync } from "node:crypto";
import { authErrorResponse, requireApiUser } from "@/lib/api-auth";

/**
 * GET /api/account/cache-key — กุญแจเข้ารหัสข้อมูลที่เก็บในเบราว์เซอร์ของผู้ใช้คนนี้ (src/lib/delta-sync.client.ts)
 * คำนวณจากความลับของ server + uid: คนเดิมได้กุญแจเดิมทุกครั้ง คนอื่นหรือบัญชีที่ถูกระงับขอไม่ได้ ไม่ต้องเก็บในฐานข้อมูล
 */
export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request);
    const secret = process.env.FIREBASE_PRIVATE_KEY;
    if (!secret) return NextResponse.json({ success: false, error: "ยังไม่ได้ตั้งค่า server" }, { status: 503 });
    const key = Buffer.from(hkdfSync("sha256", secret, "nexus-browser-cache", user.uid, 32)).toString("base64");
    return NextResponse.json({ success: true, key }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return authErrorResponse(e) || NextResponse.json({ success: false, error: "ขอกุญแจไม่สำเร็จ" }, { status: 500 });
  }
}
