import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "./firebase-admin";
import { inactiveReason, isSuperAdminAccount } from "./user-status";
import { effectiveRoles, primaryRole } from "./permissions";

/**
 * [API-AUTH] Server-side authentication for Next.js API routes.
 * ฝั่ง client ส่ง Firebase ID token มาใน header `Authorization: Bearer <token>` (ใช้ apiFetch จาก api-client.ts)
 */

export interface ApiUser {
  uid: string;
  email: string | null;
  /** ตำแหน่งหลัก (แสดงผล/เทียบกับ "SUPERADMIN") — ตรวจสิทธิ์ให้ใช้ can(roles, ...) */
  role: string;
  /** ทุกตำแหน่งของผู้ใช้ */
  roles: string[];
  companyId: string | null;
}

export class ApiAuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}


/**
 * Verifies the caller's ID token and (when `companyId` is given) tenant access.
 * Tenant rule mirrors firestore.rules `inCompany`: non-SUPERADMIN users must be active and bound to a
 * company (custom claim or users/{uid}.companyId); SUPERADMIN may access any company.
 */
export async function requireApiUser(request: Request, companyId?: string | null): Promise<ApiUser> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) {
    throw new ApiAuthError(401, "Unauthorized: กรุณาเข้าสู่ระบบ");
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch {
    throw new ApiAuthError(401, "Unauthorized: session หมดอายุหรือไม่ถูกต้อง");
  }

  const profile = (await adminDb.collection("users").doc(decoded.uid).get()).data() || {};
  const userCompanyId: string | null = (decoded.companyId as string) || profile.companyId || null;
  const roles: string[] = effectiveRoles({ role: decoded.role || profile.role, roles: profile.roles }, isSuperAdminAccount(decoded));
  const role = primaryRole(roles);

  if (role !== "SUPERADMIN") {
    // บัญชีรออนุมัติ/ถูกระงับ หรือยังไม่ผูกบริษัท เรียก API ไม่ได้
    const reason = inactiveReason(profile);
    if (reason) throw new ApiAuthError(403, reason);
    if (!userCompanyId) throw new ApiAuthError(403, "บัญชียังไม่ได้ผูกกับบริษัท");
  }

  if (companyId && role !== "SUPERADMIN" && userCompanyId && userCompanyId !== companyId) {
    throw new ApiAuthError(403, "[Tenant Isolation Violation] ไม่มีสิทธิ์เข้าถึงข้อมูลของบริษัทนี้");
  }

  return { uid: decoded.uid, email: decoded.email || null, role, roles, companyId: userCompanyId };
}

/** โควตาฐานข้อมูลรายวันเต็ม (Firestore code 8) */
export const isQuotaError = (err: unknown) => (err as any)?.code === 8 || /RESOURCE_EXHAUSTED/.test(String((err as any)?.message || ""));
export const QUOTA_MESSAGE = "ฐานข้อมูลใช้ครบโควตาของวันนี้แล้ว ทำรายการนี้ไม่สำเร็จ — อย่าปิดหน้านี้ แล้วลองใหม่หลังโควตารีเซ็ตราว 15:00 น.";

/** ข้อผิดพลาดที่บอกสาเหตุให้ผู้ใช้ได้ (ไม่มีสิทธิ์ ข้อมูลไม่ผ่าน โควตาเต็ม) · อย่างอื่นคืน null ให้ route ตอบเอง */
export function authErrorResponse(err: unknown): NextResponse | null {
  if (isQuotaError(err)) return NextResponse.json({ success: false, error: QUOTA_MESSAGE }, { status: 503 });
  if (err instanceof ApiAuthError) {
    return NextResponse.json({ success: false, error: err.message }, { status: err.status });
  }
  return null;
}

/**
 * For cron endpoints: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`.
 * Returns true when the request carries the configured secret.
 */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && request.headers.get("authorization") === `Bearer ${secret}`;
}
