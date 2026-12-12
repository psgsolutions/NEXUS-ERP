"use client";

import React from "react";
import { createPortal } from "react-dom";
import { Paperclip, FileText, Trash2, UploadCloud, Download, Image as ImageIcon, Loader2 } from "lucide-react";
import { FormCard, PillButton } from "@/components/ui/Base";
import { ATTACHMENT_PDF_MAX_KB, type PendingFile } from "@/lib/attachments";
import { uploadAttachments } from "@/components/shared/AttachmentPicker";
import { useAttachments } from "@/hooks/useAttachments";

/**
 * ไฟล์แนบของใบเสนอราคา: หน้าตาอย่างเดียว ตรรกะอยู่ที่ useAttachments() (src/hooks/useAttachments.ts)
 *  - ownerId: ใบที่บันทึกแล้ว แสดง เปิด อัปโหลด และลบได้ทันที
 *  - ไม่มี ownerId (ใบใหม่): เก็บใน pending แล้วหน้าจออัปโหลดด้วย uploadQuotationAttachments() หลังบันทึก
 * ยังไม่มี Cloud Storage จึงรองรับเฉพาะ PDF/JPG/PNG/WebP (รูปย่อให้อัตโนมัติ · PDF จำกัดขนาด)
 */
export const uploadQuotationAttachments = (companyId: string, quotationId: string, files: PendingFile[], onProgress?: (done: number) => void) =>
  uploadAttachments(companyId, "quotation", quotationId, files, onProgress);

interface DocumentAttachmentsCardProps {
  ownerId?: string;
  pending?: PendingFile[];
  onPending?: (files: PendingFile[]) => void;
  readOnly?: boolean;
}

function downloadDataUrl(data: string, name: string) {
  const a = document.createElement("a");
  a.href = data;
  a.download = name;
  a.click();
}

export function DocumentAttachmentsCard({ ownerId, pending = [], onPending, readOnly = false }: DocumentAttachmentsCardProps) {
  const { rows, busy, error: errorMsg, addFiles, open, openingKey, remove, view, closeView } = useAttachments("quotation", ownerId, pending, onPending);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    void addFiles(list);
  };

  const getFileIcon = (mime: string) =>
    mime === "application/pdf" ? <FileText size={15} className="text-danger shrink-0" /> : <ImageIcon size={15} className="text-nexus-teal shrink-0" />;

  return (
    <FormCard
      title="เอกสารแนบในเอกสารนี้"
      icon={<Paperclip size={16} className="text-nexus-teal" />}
      accent="teal"
      cleanForm={false}
      headerRight={
        <span className="text-[11px] font-mono text-white/55 bg-white/[0.04] px-2.5 py-0.5 rounded-full border border-white/10 whitespace-nowrap">
          {rows.length} ไฟล์
        </span>
      }
      className="overflow-hidden space-y-2.5"
    >

      {errorMsg && (
        <div className="px-3 py-2 bg-danger/10 border border-danger/30 rounded-2xl text-[12px] text-danger font-bold flex items-center gap-2">
          <span>⚠️ {errorMsg}</span>
        </div>
      )}

      {/* Upload Zone: แถบเดียวกะทัดรัดรวมคำอธิบายชนิดไฟล์ */}
      {!readOnly && (
        <label className="min-h-[48px] border border-dashed border-white/20 hover:border-nexus-teal/60 bg-white/[0.01] hover:bg-white/[0.03] rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-all group">
          <span className="flex items-center gap-2.5 min-w-0">
            {busy ? <Loader2 size={18} className="text-nexus-teal animate-spin shrink-0" /> : <UploadCloud size={18} className="text-nexus-teal/70 group-hover:text-nexus-teal transition-colors shrink-0" />}
            <span className="text-[12px] font-bold text-white/85 group-hover:text-white transition-colors">
              {busy || "คลิกเพื่อเลือกไฟล์ (เลือกได้หลายไฟล์)"}
            </span>
          </span>
          <span className="text-[11px] text-white/50 whitespace-nowrap">
            รองรับ <strong className="text-nexus-teal">.PDF, .JPG, .PNG</strong> (PDF ไม่เกิน {ATTACHMENT_PDF_MAX_KB} KB · รูปย่อให้อัตโนมัติ)
          </span>
          <input
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            onChange={handleFileUpload}
            disabled={!!busy}
            className="hidden"
          />
        </label>
      )}

      {/* Attachments List: แถวละบรรทัดเดียวกะทัดรัด */}
      {rows.length > 0 ? (
        <div className="space-y-1.5 max-h-[200px] overflow-y-auto custom-scrollbar">
          {rows.map((file) => (
            <div
              key={file.key}
              className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl bg-white/[0.02] border border-white/10 hover:border-nexus-teal/40 transition-colors group/file"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {getFileIcon(file.mime)}
                <p className="text-[12px] font-bold text-white truncate group-hover/file:text-nexus-teal transition-colors" title={file.name}>
                  {file.name}
                </p>
                <span className="text-[11px] font-mono text-white/45 whitespace-nowrap shrink-0">
                  {file.size ? `${Math.max(1, Math.round(file.size / 1024))} KB` : "ไม่ทราบขนาด"}{file.note ? ` • ${file.note}` : ""}
                </span>
              </div>

              <div data-compact-controls="" className="flex items-center gap-1.5 shrink-0">
                <PillButton
                  type="button"
                  variant="ghost"
                  onClick={() => open(file)}
                  className="h-8 w-8 px-0 text-nexus-teal"
                  title="เปิดดูและดาวน์โหลด"
                  aria-label={`เปิด ${file.name}`}
                >
                  {openingKey === file.key ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                </PillButton>
                {!readOnly && (
                  <PillButton
                    type="button"
                    variant="ghost"
                    onClick={() => remove(file)}
                    className="h-8 w-8 px-0 text-danger/70 hover:text-danger"
                    title="ลบไฟล์แนบ"
                    aria-label={`ลบ ${file.name}`}
                  >
                    <Trash2 size={13} />
                  </PillButton>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : readOnly ? (
        <div className="py-2 text-center text-white/35 text-[12px]">
          ยังไม่มีเอกสารแนบในรายการนี้
        </div>
      ) : null}

      {view && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4" onClick={closeView}>
          <div className="absolute inset-0 bg-black/85" />
          <div className="relative max-w-[95vw] max-h-[92vh] flex flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
            {view.mime === "application/pdf"
              ? <iframe title={view.name} src={view.data} className="w-[90vw] h-[85vh] rounded-xl bg-white" />
              // eslint-disable-next-line @next/next/no-img-element -- ไฟล์แนบ (data URL)
              : <img src={view.data} alt={view.name} className="max-w-[92vw] max-h-[85vh] rounded-xl" />}
            <div className="flex gap-2">
              <PillButton variant="glass" className="h-9 px-4 text-xs" onClick={() => downloadDataUrl(view.data, view.name)}>ดาวน์โหลด</PillButton>
              <PillButton variant="glass" className="h-9 px-4 text-xs" onClick={closeView}>ปิด</PillButton>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </FormCard>
  );
}
