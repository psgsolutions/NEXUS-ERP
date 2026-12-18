"use client";

import React, { useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { where } from "firebase/firestore";
import { ArrowLeft, Edit3 } from "lucide-react";
import { DocumentPageHeader, FormCard, FormField, ReadonlyFieldValue, NexusTable, NexusTableCell, NexusTableRow, PillButton, StatusBadge, cn } from "@/components/ui/Base";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { can } from "@/lib/permissions";
import { EMPLOYEE_STATUS, EMPLOYMENT_TYPES, employeeName, employeeStatus } from "@/lib/hr";
import { RecordDeleteButton } from "@/components/shared/RecordDeleteButton";
import { addDays, thisMonthIn, todayIn } from "@/lib/datetime";

const baht = (n: any) => (Number(n) || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thDate = (d?: string) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" }) : "-");
const mask = (s?: string, keep = 4) => (s ? `${"•".repeat(Math.max(0, s.length - keep))}${s.slice(-keep)}` : "-");

function tenure(join?: string) {
  if (!join) return "-";
  const a = new Date(`${join}T00:00:00`);
  const b = new Date();
  let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) m--;
  if (m < 0) return "ยังไม่เริ่มงาน";
  return `${Math.floor(m / 12) ? `${Math.floor(m / 12)} ปี ` : ""}${m % 12} เดือน`;
}

export default function EmployeeDetailPage() {
  const router = useRouter();
  const key = decodeURIComponent(String(useParams()?.employeeId || "")).trim();
  const { role, roles } = useAuth();
  const canEdit = can(roles, "hr:edit");
  const canSeePay = can(roles, "hr:view");
  const { data: employees, loading } = useRealtimeCollection<any>("employees");
  const e = employees.find((x: any) => x.id === key || String(x.employeeId || "").trim() === key) || null;

  // เวลาทำงาน 60 วันล่าสุด
  const since = useMemo(() => addDays(todayIn(), -60), []);
  const filter = useMemo(() => (e ? [where("employeeDocId", "==", e.id)] : [where("employeeDocId", "==", "__none__")]), [e?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: recs } = useRealtimeCollection<any>("attendance", filter);
  const days = useMemo(() => {
    const m = new Map<string, { date: string; in?: any; out?: any }>();
    recs.filter((r: any) => r.date >= since).forEach((r: any) => {
      const d: { date: string; in?: any; out?: any } = m.get(r.date) || { date: r.date };
      if (r.type === "IN") d.in = r; else d.out = r;
      m.set(r.date, d);
    });
    return Array.from(m.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [recs, since]);
  const month = thisMonthIn();
  const monthDays = days.filter((d) => d.date.startsWith(month));

  if (loading) return <div className="p-10 text-center text-white/50 text-sm">กำลังโหลดข้อมูลพนักงาน...</div>;
  if (!e) {
    return (
      <div className="p-10 flex flex-col items-center gap-4">
        <p className="text-white/60 text-sm">ไม่พบข้อมูลพนักงาน {key}</p>
        <PillButton variant="glass" onClick={() => router.push("/hr")}>กลับหน้าบุคลากร</PillButton>
      </div>
    );
  }
  const st = EMPLOYEE_STATUS[employeeStatus(e)];

  const header = (
    <DocumentPageHeader
      title={<>{employeeName(e)}{e.nickname ? <span className="text-white/50 text-lg"> ({e.nickname})</span> : null}</>}
      docNumber={e.employeeId || e.id}
      copyDocNumber
      badges={<StatusBadge status={st.badge} label={st.label} />}
      subtitle={`${e.position || "-"} · ${e.department || "-"}`}
      actions={
        <>
          <RecordDeleteButton kind="employees" id={e.id} name={employeeName(e)} record={e} onDeleted={() => router.push("/hr")} />
          {can(roles, "users:manage") && (
            <PillButton variant="glass" className="h-9 px-4 text-xs" title="สร้างบัญชีเข้าระบบ (รหัสเริ่มต้น 0000 · เลือกได้หลายตำแหน่ง)"
              onClick={() => router.push(`/settings/users?create=1&name=${encodeURIComponent(employeeName(e))}&email=${encodeURIComponent(e.email || "")}`)} data-create-login>
              สร้างบัญชีเข้าระบบ
            </PillButton>
          )}
          {canEdit && (
            <PillButton variant="confirm" onClick={() => router.push(`/hr/employees/new?edit=${encodeURIComponent(e.id)}`)} className="h-9 px-4 text-xs font-bold">
              <Edit3 size={14} className="mr-1.5" /> แก้ไขข้อมูล
            </PillButton>
          )}
        </>
      }
    />
  );

  const row = (k: string, v: React.ReactNode, mono = false) => (
    <FormField label={k}>
      <ReadonlyFieldValue mono={mono}>{v || "-"}</ReadonlyFieldValue>
    </FormField>
  );

  const left = (
    <div className="space-y-4 pb-10">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <FormCard title="การจ้างงาน" accent="teal">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            {row("ประเภท", EMPLOYMENT_TYPES[e.employmentType] || e.type || "-")}
            {row("วันที่เริ่มงาน", thDate(e.joinDate))}
            {row("อายุงาน", tenure(e.joinDate))}
            {row("สถานที่ทำงาน", e.workLocation || e.location)}
          </div>
        </FormCard>
        <FormCard title="ติดต่อ" accent="blue">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            {row("โทรศัพท์", e.phone || "-", true)}
            {row("อีเมล", e.email)}
            {row("เลขบัตรประชาชน", mask(e.citizenId), true)}
            {row("บัญชีผู้ใช้", e.email ? "ลงเวลาเองได้ด้วยอีเมลนี้" : "ยังไม่ผูกอีเมล")}
          </div>
        </FormCard>
        <FormCard title="เงินเดือน" accent="emerald">
          {canSeePay ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              {row(e.employmentType === "daily" ? "ค่าจ้างต่อวัน" : "เงินเดือน", e.salary ? baht(e.salary) : "-", true)}
              {row("ประกันสังคม", e.socialSecurity === false ? "ไม่หัก" : "หัก")}
              {row("ธนาคาร", e.bankName)}
              {row("เลขที่บัญชี", mask(e.bankAccount), true)}
            </div>
          ) : <p className="text-[12px] text-white/50">ไม่มีสิทธิ์ดูข้อมูลเงินเดือน</p>}
        </FormCard>
      </div>

      <FormCard
        title="เวลาทำงาน 60 วันล่าสุด"
        headerRight={<span className="text-[12px] text-white/55">เดือนนี้มาทำงาน {monthDays.filter((d) => d.in).length} วัน · สาย {monthDays.filter((d) => d.in?.status === "late").length} ครั้ง</span>}
        cleanForm={false}
      >
        <NexusTable headers={["วันที่", "เข้างาน", "ออกงาน", "จำนวนชั่วโมง", "สถานที่", "สถานะ"]}>
          {days.length === 0 && <NexusTableRow><NexusTableCell colSpan={6} className="text-center py-8 text-white/40">ยังไม่มีการลงเวลา</NexusTableCell></NexusTableRow>}
          {days.map((d) => {
            const hrs = d.in && d.out ? (() => { const [h1, m1] = d.in.time.split(":").map(Number); const [h2, m2] = d.out.time.split(":").map(Number); return ((h2 * 60 + m2) - (h1 * 60 + m1)) / 60; })() : null;
            return (
              <NexusTableRow key={d.date}>
                <NexusTableCell className="text-white/80">{thDate(d.date)}</NexusTableCell>
                <NexusTableCell mono className="text-white">{d.in?.time || "-"}</NexusTableCell>
                <NexusTableCell mono className="text-white">{d.out?.time || "-"}</NexusTableCell>
                <NexusTableCell mono className="text-white/70">{hrs === null ? "-" : hrs.toFixed(1)}</NexusTableCell>
                <NexusTableCell className="text-white/60">{d.in?.location || "-"}</NexusTableCell>
                <NexusTableCell>
                  <span className={cn("text-[12px] font-bold", d.in?.status === "late" ? "text-warning" : d.in ? "text-nexus-teal" : "text-white/50")}>
                    {d.in?.status === "late" ? "เข้าสาย" : d.in ? "ตรงเวลา" : "ไม่มีเวลาเข้า"}{d.in?.method === "manual" ? " · ลงแทน" : ""}
                  </span>
                </NexusTableCell>
              </NexusTableRow>
            );
          })}
        </NexusTable>
      </FormCard>
    </div>
  );

  return <NexusPageLayout header={header} leftContent={left} />;
}
