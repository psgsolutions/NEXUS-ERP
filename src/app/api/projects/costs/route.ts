import { NextResponse } from "next/server";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { canViewCost } from "@/lib/permissions";
import { PROJECT_COST_BATCH } from "@/lib/project-costs";
import { loadProjectCosts } from "@/lib/project-costs.server";

/**
 * [API-SERVER] ต้นทุนจริงของโครงการ (จากเอกสารต้นทาง) สำหรับเทียบงบประมาณ
 * POST /api/projects/costs { companyId, projectDocId }
 * -> { lines: รายการต้นทุนจริง, committed: ใบสั่งซื้อโครงการที่ยังไม่ตั้งหนี้ }
 * POST { companyId, action: "refresh", projectDocIds } -> คำนวณยอดสรุป (costSummary) บนเอกสารโครงการใหม่ สำหรับตารางรวม
 * ทั้งสองแบบเก็บยอดสรุปไว้บนเอกสารโครงการ · งบประมาณคำนวณที่หน้าจอจากรายการโครงการ (computeProjectBudget) แล้วเทียบด้วย costVsBudget
 */

const str = (v: any, max = 300) => String(v ?? "").trim().slice(0, max);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = str(body.companyId, 80);
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const apiUser = await requireApiUser(request, companyId);
    if (!canViewCost(apiUser.roles)) throw new ApiAuthError(403, "ไม่มีสิทธิ์ดูต้นทุนโครงการ");
    const validId = (id: string) => !!id && !id.includes("/");

    if (body.action === "refresh") {
      const ids = Array.from(new Set((Array.isArray(body.projectDocIds) ? body.projectDocIds : []).map((x: any) => str(x, 120)).filter(validId))).slice(0, PROJECT_COST_BATCH) as string[];
      let refreshed = 0;
      for (const id of ids) if (await loadProjectCosts(companyId, id)) refreshed++;
      return NextResponse.json({ success: true, refreshed });
    }

    const projectDocId = str(body.projectDocId, 120);
    if (!validId(projectDocId)) throw new ApiAuthError(400, "ไม่พบโครงการ");
    const result = await loadProjectCosts(companyId, projectDocId);
    if (!result) throw new ApiAuthError(404, "ไม่พบโครงการ");
    return NextResponse.json({ success: true, ...result });
  } catch (err: any) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("[PROJECT_COSTS]", err);
    return NextResponse.json({ success: false, error: "โหลดต้นทุนโครงการไม่สำเร็จ" }, { status: 500 });
  }
}
