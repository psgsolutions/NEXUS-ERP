"use client";

import React, { useMemo, useState } from "react";
import { FileText, Loader2, RefreshCw, Save } from "lucide-react";
import { FormCard, FormField, PillButton, PillInput, PillSelect, PillTextarea, cn } from "@/components/ui/Base";
import { useSystemDialog } from "@/context/DialogContext";
import { apiFetch } from "@/lib/api-client";
import { DocumentPdfModal } from "@/components/documents/DocumentPdfViewer";
import { useRealtimeDocument } from "@/hooks/useRealtimeDocument";
import { documentProfileOf } from "@/lib/documents/profile";
import type { DocumentModel } from "@/lib/documents/model";
import { GUARANTEE_LABELS, warrantyEnd, type ProjectContract } from "@/lib/gov-contract";
import { LETTER_LABELS, buildLetter, type LetterKind } from "@/lib/letters";
import { todayIn } from "@/lib/datetime";

/**
 * ทำหนังสือจากข้อมูลโครงการ: เลือกชนิด → ระบบเติมข้อความให้ → แก้ได้ → ดูตัวอย่าง/พิมพ์/ดาวน์โหลด
 * "บันทึกหนังสือที่ออก" เก็บไว้ในระบบ (เลขที่ไม่ซ้ำ) — ดูย้อนหลัง/พิมพ์ซ้ำได้ที่ ประวัติเอกสาร
 */
const todayBkk = () => todayIn();
const area = "min-h-[150px] rounded-2xl px-4 py-3 text-[14px] leading-[1.9]";

export function LetterBuilder({ companyId, project, contract }: { companyId: string; project: any; contract: ProjectContract }) {
  const { data: company } = useRealtimeDocument<any>(companyId ? `companies/${companyId}` : null);
  const seller = useMemo(() => documentProfileOf(company), [company]);
  const [kind, setKind] = useState<LetterKind | "">("");
  const [to, setTo] = useState("");
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(todayBkk());
  const [signer, setSigner] = useState("");
  const [signerTitle, setSignerTitle] = useState("กรรมการผู้จัดการ");
  const [from, setFrom] = useState(todayBkk());
  const [until, setUntil] = useState(todayBkk());
  const [location, setLocation] = useState("");
  const [workers, setWorkers] = useState("");
  const [vehicles, setVehicles] = useState("");
  const [gIndex, setGIndex] = useState(0);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [extra, setExtra] = useState<{ refs: string[]; attachments: string[] }>({ refs: [], attachments: [] });
  const [preview, setPreview] = useState<DocumentModel | null>(null);
  const { showAlert } = useSystemDialog();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const res = await apiFetch("/api/documents/letters", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "save", letter: {
        kind, number, date, to, subject, refs: extra.refs, attachments: extra.attachments, body: body.split("\n").map((p) => p.trim()).filter(Boolean), signerName: signer, signerTitle, projectId: String(project?.id || ""),
      } }) });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "บันทึกหนังสือไม่สำเร็จ");
      showAlert(`บันทึกหนังสือเลขที่ ${number} แล้ว — ดูย้อนหลังและพิมพ์ซ้ำได้ที่เมนู "ประวัติเอกสาร"`);
    } catch (e: any) { showAlert(e.message, "บันทึกไม่สำเร็จ", "error"); } finally { setSaving(false); }
  };

  const returnable = contract.guarantees.filter((g) => !g.returned);
  const generate = (k: LetterKind = kind as LetterKind) => {
    if (!k) return;
    const g = returnable[gIndex] || contract.guarantees[0];
    const content = buildLetter(k, {
      customerName: String(project?.customerName || project?.customer?.name || "ลูกค้า"),
      projectName: String(project?.projectName || project?.name || ""),
      contractNo: contract.contractNo, orderNo: contract.orderNo, signDate: contract.signDate, contractValue: contract.contractValue,
      handoverDate: contract.handoverDate, warrantyEnd: warrantyEnd(contract) || undefined,
      guarantee: g ? { label: GUARANTEE_LABELS[g.type], number: g.number, issuer: g.issuer, amount: g.amount } : undefined,
      from, to: until, location, vehicles, workers: workers.split("\n").map((w) => w.trim()).filter(Boolean),
      sellerName: seller.name || "บริษัทฯ",
    });
    setSubject(content.subject);
    setBody(content.body.join("\n"));
    setExtra({ refs: content.refs, attachments: content.attachments });
  };
  const pick = (k: LetterKind) => {
    setKind(k);
    if (!to) setTo(String(project?.customerName || ""));
    generate(k);
  };

  const open = () => setPreview({
    type: "letter", title: LETTER_LABELS[kind as LetterKind], number, date, meta: [], seller, lines: [], totals: [], signatures: [],
    letter: { to, subject, refs: extra.refs, attachments: extra.attachments, body: body.split("\n").map((p) => p.trim()).filter(Boolean), signerName: signer, signerTitle },
  });

  return (
    <FormCard
      title="ทำหนังสือ"
      icon={<FileText size={15} />}
      headerRight={
        <div className="flex flex-wrap gap-2">
          {(Object.keys(LETTER_LABELS) as LetterKind[]).map((k) => (
            <PillButton key={k} variant={kind === k ? "primary" : "glass"} className="h-8 px-3 text-xs" onClick={() => pick(k)}>{LETTER_LABELS[k]}</PillButton>
          ))}
        </div>
      }
    >
      {!kind ? (
        <p className="text-[12px] text-white/55">เลือกชนิดหนังสือ ระบบเติมข้อมูลโครงการ สัญญา และหลักประกันให้ แล้วแก้ข้อความได้ก่อนพิมพ์</p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            <FormField label="เรียน" className="md:col-span-2"><PillInput value={to} onChange={(e) => setTo(e.target.value)} placeholder="เช่น ผู้อำนวยการโรงพยาบาล..." className="w-full h-9 text-sm" /></FormField>
            <FormField label="เลขที่หนังสือ"><PillInput value={number} onChange={(e) => setNumber(e.target.value)} placeholder="เช่น PSG 012/2569" className="w-full h-9 text-sm" /></FormField>
            <FormField label="วันที่"><PillInput type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full h-9 text-sm font-mono" /></FormField>
            <FormField label="ผู้ลงนาม"><PillInput value={signer} onChange={(e) => setSigner(e.target.value)} className="w-full h-9 text-sm" /></FormField>
            <FormField label="ตำแหน่ง"><PillInput value={signerTitle} onChange={(e) => setSignerTitle(e.target.value)} className="w-full h-9 text-sm" /></FormField>
            {kind === "SITE_ACCESS" && (
              <>
                <FormField label="เข้าพื้นที่ตั้งแต่"><PillInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full h-9 text-sm font-mono" /></FormField>
                <FormField label="ถึง"><PillInput type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="w-full h-9 text-sm font-mono" /></FormField>
                <FormField label="สถานที่" className="md:col-span-2"><PillInput value={location} onChange={(e) => setLocation(e.target.value)} placeholder="อาคาร/ชั้น/ห้อง" className="w-full h-9 text-sm" /></FormField>
                <FormField label="ทะเบียนรถ" className="md:col-span-2"><PillInput value={vehicles} onChange={(e) => setVehicles(e.target.value)} className="w-full h-9 text-sm" /></FormField>
                <FormField label="รายชื่อผู้ปฏิบัติงาน (บรรทัดละคน: ชื่อ-นามสกุล เลขบัตร)" className="md:col-span-2 xl:col-span-4">
                  <PillTextarea value={workers} onChange={(e) => setWorkers(e.target.value)} className={cn(area, "min-h-[90px]")} />
                </FormField>
              </>
            )}
            {kind === "GUARANTEE_RETURN" && returnable.length > 1 && (
              <FormField label="หลักประกันที่ขอคืน" className="md:col-span-2">
                <PillSelect noUsageSort value={String(gIndex)} onChange={(e) => setGIndex(Number(e.target.value))} className="w-full h-9 text-sm">
                  {returnable.map((g, i) => <option key={g.id} value={i}>{GUARANTEE_LABELS[g.type]} {g.number || ""}</option>)}
                </PillSelect>
              </FormField>
            )}
          </div>
          <FormField label="เรื่อง"><PillInput value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full h-9 text-sm" /></FormField>
          <FormField
            label="เนื้อความ (บรรทัดละย่อหน้า)"
            action={
              <button type="button" onClick={() => generate()} className="flex items-center gap-1 text-[11px] font-bold text-nexus-teal hover:underline"><RefreshCw size={12} /> สร้างข้อความใหม่จากข้อมูลล่าสุด</button>
            }
          >
            <PillTextarea value={body} onChange={(e) => setBody(e.target.value)} className={area} />
          </FormField>
          <div className="flex justify-end gap-2">
            <PillButton variant="glass" onClick={save} disabled={saving || !to.trim() || !subject.trim() || !number.trim()} title={!number.trim() ? "ใส่เลขที่หนังสือก่อนบันทึก" : "เก็บหนังสือนี้ไว้ในระบบ (ประวัติเอกสาร)"} className="h-9 px-5 text-xs">{saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} บันทึกหนังสือที่ออก</PillButton>
            <PillButton variant="primary" onClick={open} disabled={!to.trim() || !subject.trim()} className="h-9 px-5 text-xs">ดูตัวอย่าง / พิมพ์</PillButton>
          </div>
        </div>
      )}
      <DocumentPdfModal open={!!preview} onClose={() => setPreview(null)} model={preview || undefined} title={preview ? `${preview.title} ${number}`.trim() : ""} />
    </FormCard>
  );
}
