import { NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireApiUser } from "@/lib/api-auth";
import { canAny } from "@/lib/permissions";
import { auditServer } from "@/services/audit.server";
import type { FieldApiAction } from "@/lib/field-service";
import { addInternalNote, checkIn, checkOut, closeWithFollowUp, fieldContext, requestCorrection, reschedule, review, reviewQueue, setSlaPaused, slaBoard, ticketDetail, todayList, type FieldCtx } from "@/lib/field-service.server";

/**
 * [API-SERVER] งานหน้างานของพนักงาน (NEXUS Field) — POST /api/field { companyId, action, ... }
 * รายการ action และ body อยู่ที่ FIELD_API_ACTIONS ใน src/lib/field-service.ts · ตรรกะอยู่ที่ src/lib/field-service.server.ts
 * - ช่างเข้าถึงเฉพาะเคสที่มีงานของตัวเอง · หัวหน้า (service:supervise / projects:approve) ตรวจคิวและดูกระดาน SLA
 * - ลูกค้า (CUSTOMER) ใช้ /api/my เท่านั้น
 * - ยังไม่เปิดใช้: sendConfirmLink (ต้องมีหน้าให้ลูกค้ากดยืนยันจากลิงก์)
 */
type Handler = (c: FieldCtx, body: any) => Promise<object>;
const READ = new Map<string, Handler>(Object.entries({
  today: async (c) => ({ items: await todayList(c) }),
  ticket: ticketDetail,
  reviewQueue: async (c) => ({ items: await reviewQueue(c) }),
  slaBoard: async (c) => ({ items: await slaBoard(c) }),
} satisfies Partial<Record<FieldApiAction, Handler>>));
const WRITE = new Map<string, Handler>(Object.entries({
  checkIn, checkOut, reschedule, closeWithFollowUp, requestCorrection, addInternalNote, review,
  pauseSla: (c, b) => setSlaPaused(c, b, true),
  resumeSla: (c, b) => setSlaPaused(c, b, false),
} satisfies Partial<Record<FieldApiAction, Handler>>));

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = String(body.companyId || "").trim();
    if (!companyId || companyId.includes("/")) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const user = await requireApiUser(request, companyId);
    if (!canAny(user.roles, ["service:field", "service:supervise", "projects:view", "projects:approve", "sales:view", "inventory:view"])) throw new ApiAuthError(403, "สิทธิ์การใช้งานไม่เพียงพอ");
    const action = String(body.action || "");
    const write = WRITE.get(action), handler = READ.get(action) || write;
    if (!handler) throw new ApiAuthError(400, "คำสั่งไม่ถูกต้อง");
    const result = await handler(await fieldContext(companyId, user), body);
    if (write) await auditServer.logUpdate(user.uid, companyId, "SERVICE_TICKET", String(body.ticketNo || ""), null, { action, ...result });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("[FIELD_ERROR]:", error);
    return NextResponse.json({ success: false, error: "ดำเนินการไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
  }
}
