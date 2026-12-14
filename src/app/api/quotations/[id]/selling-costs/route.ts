import { NextResponse } from "next/server";
import { ApiAuthError, authErrorResponse, requireApiUser } from "@/lib/api-auth";
import { getCompanySettings } from "@/lib/company-settings.server";
import { adminDb } from "@/lib/firebase-admin";
import { toSatang } from "@/lib/money";
import { can, canViewCost } from "@/lib/permissions";
import { approveSellingCosts, buildSellingCosts, readSellingCostInput, sellingCostRef } from "@/lib/selling-costs.server";

/**
 * [API-SERVER] ค่าใช้จ่ายการขาย (ภายใน) ของใบเสนอราคา · เห็นเฉพาะผู้มีสิทธิ์ดูต้นทุน
 * GET  /api/quotations/{id}/selling-costs?companyId=...        -> { lines, summary, status, history, canApprove }
 * POST /api/quotations/{id}/selling-costs
 *   { companyId, action: "save", lines }              แก้หลังส่งลูกค้าแล้วได้ (ไม่กระทบเอกสารลูกค้า) แก้แล้วต้องอนุมัติใหม่
 *   { companyId, action: "approve", expectedTotal }   ผู้บริหาร (sales:approve) เท่านั้น
 * ใบร่างส่ง sellingCosts ไปพร้อม /api/quotations/create หรือ /save ได้ (ทรานแซกชันเดียว)
 */
const view = (d: Record<string, any> | undefined, roles: string[]) => ({
  lines: d?.lines || [], summary: d?.summary || null, status: d?.status || "NONE", history: d?.history || [], canApprove: can(roles, "sales:approve"),
});

const fail = (error: unknown) => {
  const authRes = authErrorResponse(error);
  if (authRes) return authRes;
  console.error("[SELLING_COSTS_ERROR]:", error);
  return NextResponse.json({ success: false, error: "ทำรายการค่าใช้จ่ายการขายไม่สำเร็จ" }, { status: 500 });
};

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const companyId = String(new URL(request.url).searchParams.get("companyId") || "").trim();
    if (!companyId || !id) throw new ApiAuthError(400, "ข้อมูลไม่ครบ");
    const apiUser = await requireApiUser(request, companyId);
    if (!canViewCost(apiUser.roles)) throw new ApiAuthError(403, "ไม่มีสิทธิ์ดูค่าใช้จ่ายการขาย");
    return NextResponse.json({ success: true, ...view((await sellingCostRef(companyId, id).get()).data(), apiUser.roles) });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const companyId = String(body.companyId || "").trim();
    if (!companyId || !id) throw new ApiAuthError(400, "ข้อมูลไม่ครบ");
    const apiUser = await requireApiUser(request, companyId);
    if (!canViewCost(apiUser.roles)) throw new ApiAuthError(403, "ไม่มีสิทธิ์ดูค่าใช้จ่ายการขาย");
    const approve = body.action === "approve";
    if (!approve && body.action !== "save") throw new ApiAuthError(400, "คำสั่งไม่ถูกต้อง");
    if (!can(apiUser.roles, approve ? "sales:approve" : "sales:edit")) {
      throw new ApiAuthError(403, approve ? "ค่าใช้จ่ายการขายต้องให้ผู้บริหารอนุมัติ" : "สิทธิ์การใช้งานไม่เพียงพอ");
    }
    const input = approve ? undefined : await readSellingCostInput(companyId, apiUser.roles, body.lines ?? null);
    const { vatRate } = await getCompanySettings(companyId);

    const ref = adminDb.doc(`companies/${companyId}/quotations/${id}`);
    const costRef = sellingCostRef(companyId, id);
    const saved = await adminDb.runTransaction(async (tx) => {
      const [snap, costSnap] = await tx.getAll(ref, costRef);
      if (!snap.exists) throw new ApiAuthError(404, "ไม่พบใบเสนอราคา");
      const q = snap.data()!, prev = costSnap.data();
      if (["SUPERSEDED", "VOID", "CANCELLED"].includes(String(q.status || "").toUpperCase())) {
        throw new ApiAuthError(409, "ฉบับนี้ถูกแทนที่หรือยกเลิกแล้ว กรุณาแก้ที่ฉบับล่าสุด");
      }
      let next: Record<string, any> | null;
      if (approve) {
        if (prev?.status !== "PENDING") throw new ApiAuthError(409, "ไม่มีค่าใช้จ่ายการขายที่รออนุมัติ");
        if (toSatang(body.expectedTotal) !== toSatang(prev.summary?.total)) throw new ApiAuthError(409, "ยอดเปลี่ยนไปจากที่คุณเห็น กรุณาโหลดหน้าใหม่ก่อนอนุมัติ");
        next = { ...prev, ...approveSellingCosts(prev, apiUser) };
      } else {
        const quoteLines = (await tx.get(ref.collection("lines"))).docs.map((d) => d.data());
        next = buildSellingCosts({ quotationId: id, companyId, header: q, quoteLines, vatRate, prev, input, user: apiUser });
      }
      if (!next) return undefined;
      tx.set(costRef, next);
      // ประวัติของใบทุกคนในบริษัทอ่านได้: ไม่ใส่ยอดและชื่อผู้รับ (รายละเอียดอยู่ใน history ของค่าใช้จ่ายการขาย)
      tx.set(ref.collection("audit_logs").doc(), {
        userId: apiUser.uid, userName: apiUser.email || apiUser.uid, action: approve ? "APPROVE_SELLING_COSTS" : "UPDATE_SELLING_COSTS",
        channel: "SYSTEM", timestamp: new Date().toISOString(), details: approve ? "อนุมัติข้อมูลภายใน" : "แก้ไขข้อมูลภายใน",
      });
      return next;
    });
    return NextResponse.json({ success: true, ...view(saved, apiUser.roles) });
  } catch (error) {
    return fail(error);
  }
}
