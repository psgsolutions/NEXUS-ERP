"use client";

import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Paperclip, FileText, Trash2, UploadCloud, Download, Image as ImageIcon, Loader2 } from "lucide-react";
import { PillButton } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";
import { ATTACHMENT_MAX, prepareAttachment, type PendingFile } from "@/lib/attachments";
import { uploadAttachments } from "@/components/shared/AttachmentPicker";

/**
 * ไฟล์แนบของใบเสนอราคา — เก็บจริงผ่าน /api/attachments (ownerType "quotation")
 *  - ownerId: ใบที่บันทึกแล้ว → แสดง เปิด อัปโหลด และลบได้ทันที
 *  - ไม่มี ownerId (ใบใหม่ยังไม่บันทึก) → เก็บไว้ใน pending แล้วหน้าจออัปโหลดด้วย uploadQuotationAttachments() หลังบันทึก
 * รูปย่อในเบราว์เซอร์ก่อนส่ง · PDF ต้องไม่เกินขนาดที่ฐานข้อมูลรับได้ (ยังไม่มี Cloud Storage จึงยังไม่รองรับ DWG)
 */
export const uploadQuotationAttachments = (companyId: string, quotationId: string, files: PendingFile[], onProgress?: (done: number) => void) =>
  uploadAttachments(companyId, "quotation", quotationId, files, onProgress);

interface DocumentAttachmentsCardProps {
  ownerId?: string;
  pending?: PendingFile[];
  onPending?: (files: PendingFile[]) => void;
  readOnly?: boolean;
}

type Saved = { id: string; name: string; mime: string; size: number; uploadedByName?: string; createdAt?: string };

const PDF_MAX_KB = Math.round(ATTACHMENT_MAX / 1370);

function downloadDataUrl(data: string, name: string) {
  const a = document.createElement("a");
  a.href = data;
  a.download = name;
  a.click();
}

export function DocumentAttachmentsCard({ ownerId, pending = [], onPending, readOnly = false }: DocumentAttachmentsCardProps) {
  const { companyId } = useAuth();
  const live = !!ownerId;
  const [saved, setSaved] = useState<Saved[]>([]);
  const [busy, setBusy] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [view, setView] = useState<{ name: string; mime: string; data: string } | null>(null);

  const post = useCallback(async (body: Record<string, any>) => {
    const res = await apiFetch("/api/attachments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, ...body }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.success) throw new Error(d.error || "ไม่สำเร็จ");
    return d;
  }, [companyId]);

  const reload = useCallback(async () => {
    if (!live || !companyId) { setSaved([]); return; }
    setSaved((await post({ action: "list", ownerType: "quotation", ownerId })).files || []);
  }, [live, companyId, ownerId, post]);
  useEffect(() => { reload().catch((e: any) => setErrorMsg(`โหลดไฟล์แนบไม่สำเร็จ: ${e.message}`)); }, [reload]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (!list.length) return;
    setErrorMsg("");
    const prepared: PendingFile[] = [];
    const errors: string[] = [];
    for (const [i, f] of list.entries()) {
      setBusy(`กำลังเตรียมไฟล์ ${i + 1}/${list.length}…`);
      try { prepared.push(await prepareAttachment(f)); } catch (err: any) { errors.push(err.message); }
    }
    if (live && companyId && prepared.length) {
      try { await uploadQuotationAttachments(companyId, ownerId!, prepared); } catch (err: any) { errors.push(err.message); }
      await reload().catch((err: any) => errors.push(`โหลดไฟล์แนบไม่สำเร็จ: ${err.message}`));
    } else if (prepared.length) {
      onPending?.([...pending, ...prepared]);
    }
    setErrorMsg(errors.join(" · "));
    setBusy("");
  };

  const openSaved = async (f: Saved) => {
    try { setView((await post({ action: "get", id: f.id })).file); } catch (err: any) { setErrorMsg(err.message); }
  };
  const removeSaved = async (f: Saved) => {
    try { await post({ action: "remove", id: f.id }); await reload(); } catch (err: any) { setErrorMsg(err.message); }
  };
  const removePending = (index: number) => onPending?.(pending.filter((_, i) => i !== index));

  const getFileIcon = (mime: string) =>
    mime === "application/pdf" ? <FileText size={16} className="text-danger" /> : <ImageIcon size={16} className="text-nexus-teal" />;

  const rows: { key: string; name: string; mime: string; size: number; note: string; open: () => void; remove: () => void }[] = [
    ...saved.map((f) => ({
      key: f.id, name: f.name, mime: f.mime, size: f.size,
      note: [f.uploadedByName, f.createdAt ? f.createdAt.slice(0, 10) : ""].filter(Boolean).join(" • "),
      open: () => openSaved(f), remove: () => removeSaved(f),
    })),
    ...pending.map((f, i) => ({
      key: `pending-${i}-${f.name}`, name: f.name, mime: f.mime, size: f.size, note: "รออัปโหลดเมื่อบันทึก",
      open: () => setView({ name: f.name, mime: f.mime, data: f.data }), remove: () => removePending(i),
    })),
  ];

  return (
    <div className="bg-neutral-900/90 border border-white/15 rounded-3xl overflow-hidden shadow-2xl border-l-4 border-l-nexus-teal p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-nexus-teal/10 border border-nexus-teal/30 flex items-center justify-center text-nexus-teal font-bold text-xs">
            04
          </div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Paperclip size={18} className="text-nexus-teal" />
            เอกสารแนบในเอกสารนี้
          </h3>
        </div>
        <span className="text-[11px] font-mono text-white/50 bg-white/[0.04] px-2.5 py-1 rounded-full border border-white/10">
          {rows.length} ไฟล์
        </span>
      </div>

      <div className="text-[12px] text-white/60">
        รองรับไฟล์ประเภท: <strong className="text-nexus-teal">.PDF, .JPG, .PNG</strong> (PDF ไม่เกิน {PDF_MAX_KB} KB · รูปย่อให้อัตโนมัติ · สูงสุด 20 ไฟล์)
      </div>

      {errorMsg && (
        <div className="p-3 bg-danger/10 border border-danger/30 rounded-2xl text-[12px] text-danger font-bold">
          {errorMsg}
        </div>
      )}

      {!readOnly && (
        <label className="border-2 border-dashed border-white/20 hover:border-nexus-teal/60 bg-white/[0.01] hover:bg-white/[0.03] rounded-2xl p-4 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all group">
          {busy ? <Loader2 size={24} className="text-nexus-teal animate-spin" /> : <UploadCloud size={24} className="text-nexus-teal/60 group-hover:text-nexus-teal transition-colors" />}
          <span className="text-[12px] font-bold text-white/80 group-hover:text-white transition-colors">
            {busy || "คลิกเพื่อเลือกไฟล์ (เลือกได้หลายไฟล์)"}
          </span>
          <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={handleFileUpload} disabled={!!busy} className="hidden" />
        </label>
      )}

      <div className="space-y-2 max-h-[220px] overflow-y-auto custom-scrollbar">
        {rows.map((file) => (
          <div key={file.key} className="flex items-center justify-between p-3 rounded-2xl bg-black/40 border border-white/10 hover:border-nexus-teal/40 transition-all group/file">
            <div className="flex items-center gap-3 min-w-0">
              {getFileIcon(file.mime)}
              <div className="min-w-0">
                <p className="text-[12px] font-bold text-white truncate group-hover/file:text-nexus-teal transition-colors" title={file.name}>{file.name}</p>
                <p className="text-[11px] font-mono text-white/40 truncate">
                  {file.size ? `${Math.max(1, Math.round(file.size / 1024))} KB` : "ไม่ทราบขนาด"}{file.note ? ` • ${file.note}` : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <PillButton variant="primary" onClick={file.open} className="h-8 w-8 p-0 flex items-center justify-center" title="เปิดดูและดาวน์โหลด" aria-label={`เปิด ${file.name}`}>
                <Download size={14} />
              </PillButton>
              {!readOnly && (
                <PillButton variant="danger" onClick={file.remove} className="h-8 w-8 p-0 flex items-center justify-center" title="ลบไฟล์แนบ" aria-label={`ลบ ${file.name}`}>
                  <Trash2 size={14} />
                </PillButton>
              )}
            </div>
          </div>
        ))}

        {rows.length === 0 && (
          <div className="py-4 text-center text-white/30 text-[12px]">ยังไม่มีเอกสารแนบในรายการนี้</div>
        )}
      </div>

      {view && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4" onClick={() => setView(null)}>
          <div className="absolute inset-0 bg-black/85" />
          <div className="relative max-w-[95vw] max-h-[92vh] flex flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
            {view.mime === "application/pdf"
              ? <iframe title={view.name} src={view.data} className="w-[90vw] h-[85vh] rounded-xl bg-white" />
              // eslint-disable-next-line @next/next/no-img-element -- ไฟล์แนบ (data URL)
              : <img src={view.data} alt={view.name} className="max-w-[92vw] max-h-[85vh] rounded-xl" />}
            <div className="flex gap-2">
              <PillButton variant="glass" className="h-9 px-4 text-xs" onClick={() => downloadDataUrl(view.data, view.name)}>ดาวน์โหลด</PillButton>
              <PillButton variant="glass" className="h-9 px-4 text-xs" onClick={() => setView(null)}>ปิด</PillButton>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
