"use client";

import React, { useState } from "react";
import { Paperclip, FileText, Trash2, UploadCloud, Download, Image as ImageIcon, FileCode } from "lucide-react";
import { PillButton, cn } from "@/components/ui/Base";
import { DocumentAttachment } from "@/types/database";

interface DocumentAttachmentsCardProps {
  attachments?: DocumentAttachment[];
  onChange?: (attachments: DocumentAttachment[]) => void;
  isLocked?: boolean;
  readOnly?: boolean;
}

const ALLOWED_EXTENSIONS = [".pdf", ".dwg", ".jpg", ".jpeg", ".png"];
const MAX_FILE_SIZE_MB = 10;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

export function DocumentAttachmentsCard({
  attachments = [],
  onChange,
  isLocked = false,
  readOnly = false
}: DocumentAttachmentsCardProps) {
  const effectiveLocked = isLocked || readOnly;
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg("");
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newAttachments: DocumentAttachment[] = [...attachments];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const fileNameLower = file.name.toLowerCase();
      const ext = fileNameLower.substring(fileNameLower.lastIndexOf("."));

      if (!ALLOWED_EXTENSIONS.includes(ext)) {
        setErrorMsg(`ไฟล์ ${file.name} ไม่ได้รับอนุญาต (รองรับเฉพาะ PDF, DWG, JPG, PNG)`);
        return;
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        setErrorMsg(`ไฟล์ ${file.name} มีขนาดเกินกำหนด (${(file.size / (1024 * 1024)).toFixed(1)}MB > สูงสุด ${MAX_FILE_SIZE_MB}MB)`);
        return;
      }

      // Convert small file to Data URL / Blob URL for client demonstration or store metadata
      const fakePath = `attachments/${Date.now()}_${file.name}`;
      const objectUrl = URL.createObjectURL(file);

      newAttachments.push({
        path: fakePath,
        filename: file.name,
        uploadedAt: new Date().toISOString(),
        uploadedBy: "ผู้ใช้งานปัจจุบัน",
        fileSize: file.size,
        fileType: file.type || ext.replace(".", ""),
        url: objectUrl
      });
    }

    if (onChange) {
      onChange(newAttachments);
    }
    e.target.value = "";
  };

  const handleRemove = (index: number) => {
    if (effectiveLocked) return;
    const updated = attachments.filter((_, i) => i !== index);
    if (onChange) onChange(updated);
  };

  const getFileIcon = (filename: string) => {
    const ext = filename.toLowerCase().substring(filename.lastIndexOf("."));
    if (ext === ".pdf") return <FileText size={15} className="text-danger shrink-0" />;
    if ([".jpg", ".jpeg", ".png"].includes(ext)) return <ImageIcon size={15} className="text-nexus-teal shrink-0" />;
    if (ext === ".dwg") return <FileCode size={15} className="text-warning shrink-0" />;
    return <Paperclip size={15} className="text-white/60 shrink-0" />;
  };

  return (
    <div className="bg-neutral-900/90 border border-white/15 rounded-3xl overflow-hidden shadow-2xl border-l-4 border-l-nexus-teal hover:border-white/25 transition-colors p-4 space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-2">
        <h3 className="text-base font-semibold text-white/85 flex items-center gap-2">
          <Paperclip size={16} className="text-nexus-teal" />
          เอกสารแนบในเอกสารนี้
        </h3>
        <span className="text-[11px] font-mono text-white/55 bg-white/[0.04] px-2.5 py-0.5 rounded-full border border-white/10 whitespace-nowrap">
          {attachments.length} ไฟล์
        </span>
      </div>

      {errorMsg && (
        <div className="px-3 py-2 bg-danger/10 border border-danger/30 rounded-2xl text-[12px] text-danger font-bold flex items-center gap-2">
          <span>⚠️ {errorMsg}</span>
        </div>
      )}

      {/* Upload Zone: แถบเดียวกะทัดรัดรวมคำอธิบายชนิดไฟล์ */}
      {!effectiveLocked && (
        <label className="min-h-[48px] border border-dashed border-white/20 hover:border-nexus-teal/60 bg-white/[0.01] hover:bg-white/[0.03] rounded-2xl px-4 py-2 flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-all group">
          <span className="flex items-center gap-2.5 min-w-0">
            <UploadCloud size={18} className="text-nexus-teal/70 group-hover:text-nexus-teal transition-colors shrink-0" />
            <span className="text-[12px] font-bold text-white/85 group-hover:text-white transition-colors">
              คลิกเพื่อเลือกไฟล์ หรือลากไฟล์มาวางที่นี่
            </span>
          </span>
          <span className="text-[11px] text-white/50 whitespace-nowrap">
            รองรับ <strong className="text-nexus-teal">.PDF, .DWG, .JPG, .PNG</strong> (ไม่เกิน {MAX_FILE_SIZE_MB}MB)
          </span>
          <input
            type="file"
            multiple
            accept=".pdf,.dwg,.jpg,.jpeg,.png"
            onChange={handleFileUpload}
            className="hidden"
          />
        </label>
      )}

      {/* Attachments List: แถวละบรรทัดเดียวกะทัดรัด */}
      {attachments.length > 0 ? (
        <div className="space-y-1.5 max-h-[200px] overflow-y-auto custom-scrollbar">
          {attachments.map((file, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl bg-white/[0.02] border border-white/10 hover:border-nexus-teal/40 transition-colors group/file"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {getFileIcon(file.filename)}
                <p className="text-[12px] font-bold text-white truncate group-hover/file:text-nexus-teal transition-colors" title={file.filename}>
                  {file.filename}
                </p>
                <span className="text-[11px] font-mono text-white/45 whitespace-nowrap shrink-0">
                  {file.fileSize ? `${(file.fileSize / 1024).toFixed(0)} KB` : "ไม่ทราบขนาด"}
                </span>
              </div>

              <div data-compact-controls="" className="flex items-center gap-1.5 shrink-0">
                {file.url && (
                  <a
                    href={file.url}
                    download={file.filename}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-full bg-nexus-teal/10 border border-nexus-teal/30 text-nexus-teal hover:bg-nexus-teal/20 transition-all"
                    title="ดาวน์โหลดไฟล์"
                  >
                    <Download size={13} />
                  </a>
                )}
                {!effectiveLocked && (
                  <PillButton
                    type="button"
                    variant="ghost"
                    onClick={() => handleRemove(idx)}
                    className="h-8 w-8 px-0 text-danger/70 hover:text-danger"
                    title="ลบไฟล์แนบ"
                    aria-label="ลบไฟล์แนบ"
                  >
                    <Trash2 size={13} />
                  </PillButton>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : effectiveLocked ? (
        <div className="py-2 text-center text-white/35 text-[12px]">
          ยังไม่มีเอกสารแนบในรายการนี้
        </div>
      ) : null}
    </div>
  );
}
