"use client";

import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Download, Eye, FileText, Image as ImageIcon, Loader2, Paperclip, Trash2, UploadCloud, X } from "lucide-react";
import { FormCard, PillButton, cn } from "@/components/ui/Base";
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

  useEffect(() => {
    if (!view) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeView();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, closeView]);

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
        <div role="alert" className="px-3 py-2 bg-danger/10 border border-danger/30 rounded-2xl text-[12px] text-danger font-bold flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span className="min-w-0 break-words">{errorMsg}</span>
        </div>
      )}

      {/* Upload Zone: แถบเดียวกะทัดรัดรวมคำอธิบายชนิดไฟล์ */}
      {!readOnly && (
        <label
          className={cn(
            "min-h-[48px] border border-dashed rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-2 transition-all group",
            busy
              ? "border-nexus-teal/40 bg-nexus-teal/5 cursor-wait opacity-80"
              : "border-white/20 hover:border-nexus-teal/60 bg-white/[0.01] hover:bg-white/[0.03] cursor-pointer"
          )}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {busy ? <Loader2 size={18} className="text-nexus-teal animate-spin shrink-0" /> : <UploadCloud size={18} className="text-nexus-teal/70 group-hover:text-nexus-teal transition-colors shrink-0" />}
            <span className="text-[12px] font-bold text-white/85 group-hover:text-white transition-colors">
              {busy || "คลิกเพื่อเลือกไฟล์ (เลือกได้หลายไฟล์)"}
            </span>
          </span>
          <span className="text-[11px] text-white/50">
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
          {rows.map((file) => {
            const sizeLabel = file.size ? `${Math.max(1, Math.round(file.size / 1024))} KB` : "ไม่ทราบขนาด";
            const isOpening = openingKey === file.key;
            return (
              <div
                key={file.key}
                className={cn(
                  "flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl border transition-colors group/file",
                  file.pending
                    ? "bg-warning/[0.04] border-warning/25 hover:border-warning/50"
                    : "bg-white/[0.02] border-white/10 hover:border-nexus-teal/40"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {getFileIcon(file.mime)}
                  <p className="text-[12px] font-bold text-white truncate group-hover/file:text-nexus-teal transition-colors min-w-0" title={file.name}>
                    {file.name}
                  </p>
                  {file.pending && (
                    <span
                      className="px-2 py-0.5 rounded-full bg-warning/15 border border-warning/30 text-warning text-[11px] font-bold whitespace-nowrap shrink-0"
                      title={file.note || "รออัปโหลดเมื่อบันทึก"}
                    >
                      รออัปโหลด
                    </span>
                  )}
                  <span
                    className="text-[11px] font-mono text-white/45 truncate max-w-[260px] shrink-0"
                    title={file.note ? `${sizeLabel} • ${file.note}` : sizeLabel}
                  >
                    {file.pending ? sizeLabel : `${sizeLabel}${file.note ? ` • ${file.note}` : ""}`}
                  </span>
                </div>

                <div data-compact-controls="" className="flex items-center gap-1.5 shrink-0">
                  <PillButton
                    type="button"
                    variant="ghost"
                    disabled={isOpening}
                    onClick={() => open(file)}
                    className="h-8 w-8 px-0 text-nexus-teal disabled:opacity-50"
                    title="เปิดดูไฟล์"
                    aria-label={`เปิดดู ${file.name}`}
                  >
                    {isOpening ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />}
                  </PillButton>
                  {!readOnly && (
                    <PillButton
                      type="button"
                      variant="ghost"
                      disabled={!!busy || isOpening}
                      onClick={() => remove(file)}
                      className="h-8 w-8 px-0 text-danger/70 hover:text-danger disabled:opacity-40"
                      title="ลบไฟล์แนบ"
                      aria-label={`ลบ ${file.name}`}
                    >
                      <Trash2 size={13} />
                    </PillButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : readOnly ? (
        <div className="py-2 text-center text-white/35 text-[12px]">
          ยังไม่มีเอกสารแนบในรายการนี้
        </div>
      ) : null}

      {view && typeof document !== "undefined" && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={view.name}
          className="fixed inset-0 z-[100000] flex items-center justify-center p-4"
          onClick={closeView}
        >
          <div className="absolute inset-0 bg-black/85 backdrop-blur-sm" />
          <div
            className="relative w-full max-w-[95vw] max-h-[92vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-[90vw] flex items-center justify-between gap-3 px-4 py-2 rounded-2xl bg-surface-1/95 border border-white/15 shadow-2xl">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {getFileIcon(view.mime)}
                <p className="text-[14px] font-bold text-white truncate" title={view.name}>
                  {view.name}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <PillButton
                  type="button"
                  variant="primary"
                  className="h-8 px-3.5 text-[12px]"
                  onClick={() => downloadDataUrl(view.data, view.name)}
                >
                  <Download size={13} /> ดาวน์โหลด
                </PillButton>
                <PillButton
                  type="button"
                  variant="glass"
                  className="h-8 w-8 px-0"
                  onClick={closeView}
                  title="ปิด"
                  aria-label="ปิดหน้าต่างดูไฟล์"
                >
                  <X size={15} />
                </PillButton>
              </div>
            </div>
            {view.mime === "application/pdf"
              ? <iframe title={view.name} src={view.data} className="w-[90vw] h-[78vh] rounded-xl bg-white border border-white/10" />
              // eslint-disable-next-line @next/next/no-img-element -- ไฟล์แนบ (data URL)
              : <img src={view.data} alt={view.name} className="max-w-[90vw] max-h-[78vh] rounded-xl border border-white/10 object-contain" />}
          </div>
        </div>,
        document.body,
      )}
    </FormCard>
  );
}
