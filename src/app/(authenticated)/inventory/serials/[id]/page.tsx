"use client";

import React, { useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import { where } from "firebase/firestore";
import { ArrowLeft } from "lucide-react";
import { DocumentPageHeader, FormCard, FormField, ReadonlyFieldValue, NexusTable, NexusTableCell, NexusTableRow, PillButton, StatusBadge, cn } from "@/components/ui/Base";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useProducts } from "@/hooks/useProducts";
import { useRealtimeDocument } from "@/hooks/useRealtimeDocument";
import { SERIAL_STATUS, toMs, warrantyState } from "@/lib/serials";

const thDate = (v: any, time = false) => {
  const t = toMs(v);
  return t ? new Date(t).toLocaleString("th-TH", time ? { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" }) : "-";
};
const MOVE_TH: Record<string, { label: string; tone: string }> = {
  IN: { label: "รับเข้า", tone: "text-nexus-teal" },
  OUT: { label: "เบิกออก", tone: "text-warning" },
  TRANSFER: { label: "โอนย้าย", tone: "text-nexus-blue" },
};

export default function SerialDetailPage() {
  const router = useRouter();
  const sn = decodeURIComponent(String(useParams()?.id || ""));
  const { companyId } = useAuth();
  const { data: s, loading } = useRealtimeDocument<any>(companyId && sn ? `companies/${companyId}/serial_numbers/${sn}` : null);
  const { data: companyProducts } = useProducts<any>();
  const product = companyProducts.find((p: any) => p.id === s?.productId) || null;
  const filter = useMemo(() => [where("snList", "array-contains", sn)], [sn]);
  const { data: moves } = useRealtimeCollection<any>(companyId ? `companies/${companyId}/stock_movements` : "", filter, false);
  const history = [...moves].sort((a: any, b: any) => toMs(b.createdAt) - toMs(a.createdAt));

  if (!loading && !s) {
    return (
      <div className="p-10 flex flex-col items-center gap-4">
        <p className="text-white/60 text-sm">ไม่พบหมายเลขเครื่อง {sn}</p>
        <PillButton variant="glass" onClick={() => router.push("/inventory/serials")}>ไปหน้ารายการหมายเลขเครื่อง</PillButton>
      </div>
    );
  }
  const st = SERIAL_STATUS[s?.status || "available"] || SERIAL_STATUS.available;
  const w = warrantyState(s);

  const header = (
    <DocumentPageHeader
      title={product?.name || product?.productName || s?.productId || "-"}
      docNumber={sn}
      copyDocNumber={Boolean(sn)}
      badges={s ? <StatusBadge status={st.badge} label={st.label} /> : undefined}
      subtitle={product?.sku || undefined}
    />
  );

  const row = (k: string, v: React.ReactNode, mono = false) => (
    <FormField label={k}>
      <ReadonlyFieldValue mono={mono}>{v || "-"}</ReadonlyFieldValue>
    </FormField>
  );

  const left = (
    <div className="space-y-4 pb-10">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <FormCard title="ตำแหน่งปัจจุบัน" accent="teal">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {row("สถานะ", st.label)}
            {row("ตำแหน่งล่าสุด", s?.lastLocation || s?.location)}
            {row("เอกสารอ้างอิงล่าสุด", s?.lastReference || "-", true)}
            {row("โครงการ", s?.currentProjectId)}
            {row("อัปเดตล่าสุด", thDate(s?.updatedAt, true))}
          </div>
        </FormCard>
        <FormCard title="การรับประกันและบำรุงรักษา" accent="blue">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {row("สถานะประกัน", <span className={cn("font-bold", w.tone)}>{w.label}</span>)}
            {row("เริ่มประกัน", thDate(s?.warrantyStartDate))}
            {row("สิ้นสุดประกัน", thDate(s?.warrantyEndDate))}
            {row("รอบบำรุงรักษา", s?.pmFrequency ? `ทุก ${s.pmFrequency} วัน` : "-")}
            {row("บำรุงรักษาล่าสุด", thDate(s?.lastMaintenanceDate))}
          </div>
        </FormCard>
      </div>
      <FormCard title="ประวัติการเคลื่อนไหว" cleanForm={false}>
        <NexusTable headers={["วันเวลา", "ประเภท", "จาก", "ไป", "เอกสารอ้างอิง"]}>
          {!history.length && <NexusTableRow><NexusTableCell colSpan={5} className="text-center py-8 text-white/40">ยังไม่มีประวัติ</NexusTableCell></NexusTableRow>}
          {history.map((m: any) => {
            const t = MOVE_TH[m.type] || { label: m.type || "-", tone: "text-white/60" };
            return (
              <NexusTableRow key={m.id}>
                <NexusTableCell className="text-white/70">{thDate(m.createdAt, true)}</NexusTableCell>
                <NexusTableCell><span className={cn("text-[12px] font-bold", t.tone)}>{t.label}</span></NexusTableCell>
                <NexusTableCell className="text-white/60">{m.fromLocation || "-"}</NexusTableCell>
                <NexusTableCell className="text-white/60">{m.toLocation || "-"}</NexusTableCell>
                <NexusTableCell className="font-mono text-[12px] text-white/70">{m.referenceId || m.transactionId || "-"}</NexusTableCell>
              </NexusTableRow>
            );
          })}
        </NexusTable>
      </FormCard>
    </div>
  );

  return <NexusPageLayout header={header} leftContent={left} />;
}
