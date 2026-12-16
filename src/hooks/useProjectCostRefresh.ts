"use client";

import { useEffect, useRef } from "react";
import { apiFetch } from "@/lib/api-client";
import { PROJECT_COST_BATCH, projectCostState } from "@/lib/project-costs";

/**
 * คำนวณยอดต้นทุนจริงของโครงการที่ข้อมูลเก่าแล้ว (ยังไม่เคยคำนวณ / มีเอกสารต้นทุนเปลี่ยน / เกินรอบ)
 * ผลถูกเก็บบนเอกสารโครงการ หน้าจอได้ยอดใหม่เองจากข้อมูลโครงการที่อ่านอยู่
 * แต่ละโครงการขอครั้งเดียวต่อการเปลี่ยนแปลง และหยุดเมื่อ server ตอบผิดพลาด (ไม่ยิงซ้ำให้เปลืองโควตา)
 */
export function useProjectCostRefresh(companyId: string | null | undefined, projects: any[], enabled: boolean) {
  const asked = useRef(new Set<string>());
  const busy = useRef(false);
  const latest = useRef<any[]>(projects);
  latest.current = projects;

  useEffect(() => {
    if (!enabled || !companyId || busy.current) return;
    const next = () => {
      const now = Date.now();
      return latest.current.filter((p) => !p.isLegacyRoot && projectCostState(p, now).stale && !asked.current.has(`${companyId}/${p.id}/${p.costStaleAt || 0}`)).slice(0, PROJECT_COST_BATCH);
    };
    const run = async () => {
      busy.current = true;
      try {
        for (let batch = next(); batch.length; batch = next()) {
          batch.forEach((p) => asked.current.add(`${companyId}/${p.id}/${p.costStaleAt || 0}`));
          const res = await apiFetch("/api/projects/costs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "refresh", projectDocIds: batch.map((p) => p.id) }) });
          if (!res.ok) break;
        }
      } catch (e) {
        console.error("[PROJECT_COST_REFRESH]", e);
      } finally {
        busy.current = false;
      }
    };
    void run();
  }, [companyId, projects, enabled]);
}
