import { NextResponse } from "next/server";
import { authErrorResponse, requireApiUser } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { normalizeThemePrefs } from "@/lib/theme";

/**
 * [API-SERVER] ธีมหน้าจอของตัวเอง — POST /api/account/theme { theme: { mode, darkTone, lightTone, accent, at } }
 * เก็บที่ users/{uid}.uiTheme (แก้ได้เฉพาะของตัวเอง ค่าที่ไม่รู้จักกลับเป็นค่าเริ่มต้น)
 */
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request);
    const { theme } = await request.json();
    const uiTheme = { ...normalizeThemePrefs(theme), at: Math.min(Date.now(), Number(theme?.at) || Date.now()) };
    await adminDb.doc(`users/${user.uid}`).update({ uiTheme });
    return NextResponse.json({ success: true, uiTheme });
  } catch (error: any) {
    const authResponse = authErrorResponse(error);
    if (authResponse) return authResponse;
    if (error?.code === 5) return NextResponse.json({ success: false, error: "ไม่พบโปรไฟล์ผู้ใช้" }, { status: 404 });
    console.error("[ACCOUNT_THEME_ERROR]:", error);
    return NextResponse.json({ success: false, error: "บันทึกธีมไม่สำเร็จ" }, { status: 500 });
  }
}
