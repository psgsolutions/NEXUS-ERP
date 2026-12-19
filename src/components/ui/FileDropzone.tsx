"use client";

import React, { useCallback, useId, useRef, useState } from "react";
import { AlertCircle, ClipboardPaste, Upload } from "lucide-react";
import { cn, PillButton } from "./Base";

export interface FileDropzoneProps {
  /** เรียกเมื่อได้ไฟล์ที่ผ่านการตรวจชนิดและขนาดแล้ว */
  onFiles: (files: File[]) => void;
  /** ชนิดไฟล์ที่รับ เช่น "image/*,.pdf" */
  accept?: string;
  multiple?: boolean;
  /** ขนาดไฟล์สูงสุดต่อไฟล์ (ไบต์) */
  maxSizeBytes?: number;
  /** เปิดรองรับการวางรูป/ไฟล์จากคลิปบอร์ด (Ctrl+V) เมื่อโฟกัสที่กล่องนี้ */
  allowPaste?: boolean;
  /** ความคืบหน้าการอัปโหลด 0–100 (ส่งเมื่อกำลังอัปโหลด) */
  progress?: number | null;
  progressLabel?: string;
  disabled?: boolean;
  title?: string;
  hint?: string;
  buttonLabel?: string;
  className?: string;
}

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept || !accept.trim()) return true;
  const rules = accept.split(",").map((r) => r.trim().toLowerCase()).filter(Boolean);
  if (rules.length === 0) return true;
  const type = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  return rules.some((rule) => {
    if (rule.startsWith(".")) return name.endsWith(rule);
    if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
    return type === rule;
  });
}

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(mb % 1 === 0 ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * กล่องลากและวางไฟล์กลาง (FileDropzone)
 * - ลากไฟล์มาวางได้, กดเลือกไฟล์ได้, และวางจากคลิปบอร์ด (Ctrl+V) ได้เมื่อโฟกัส
 * - แสดงแถบความคืบหน้า (Progress Bar) และข้อความเตือนภาษาไทยเมื่อชนิด/ขนาดไม่ถูกต้อง
 */
export function FileDropzone({
  onFiles,
  accept,
  multiple = false,
  maxSizeBytes,
  allowPaste = true,
  progress = null,
  progressLabel = "กำลังอัปโหลด…",
  disabled = false,
  title = "ลากไฟล์มาวางที่นี่ หรือกดเลือกไฟล์",
  hint,
  buttonLabel = "เลือกไฟล์",
  className,
}: FileDropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleList = useCallback(
    (rawList: FileList | File[]) => {
      if (disabled) return;
      const incoming = Array.from(rawList);
      if (incoming.length === 0) return;

      const selected = multiple ? incoming : [incoming[0]];
      const valid: File[] = [];
      const errors: string[] = [];

      for (const file of selected) {
        if (!matchesAccept(file, accept)) {
          errors.push(`ไฟล์ "${file.name}" ไม่รองรับชนิดนี้`);
          continue;
        }
        if (maxSizeBytes && file.size > maxSizeBytes) {
          errors.push(`ไฟล์ "${file.name}" ใหญ่เกิน ${formatMb(maxSizeBytes)}`);
          continue;
        }
        valid.push(file);
      }

      setError(errors.length > 0 ? errors.join(" · ") : null);
      if (valid.length > 0) onFiles(valid);
    },
    [accept, disabled, maxSizeBytes, multiple, onFiles]
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (disabled) return;
    handleList(e.dataTransfer.files);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (!allowPaste || disabled) return;
    const files = Array.from(e.clipboardData.files || []);
    if (files.length === 0) return;
    e.preventDefault();
    handleList(files);
  };

  const showProgress = typeof progress === "number" && Number.isFinite(progress);
  const pct = showProgress ? Math.max(0, Math.min(100, Math.round(progress))) : 0;

  return (
    <div
      data-file-dropzone=""
      data-dragging={dragging ? "true" : "false"}
      tabIndex={disabled ? -1 : 0}
      onPaste={handlePaste}
      onDragEnter={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled && !dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={handleDrop}
      className={cn(
        "mi-focus flex flex-col items-center justify-center text-center gap-2.5 rounded-2xl border-2 border-dashed px-5 py-6 transition-colors",
        dragging
          ? "border-nexus-teal bg-nexus-teal/10 shadow-[0_0_20px_rgb(var(--nexus-teal-rgb)/0.16)]"
          : "border-white/15 bg-white/[0.02] hover:border-white/30",
        disabled && "opacity-50 cursor-not-allowed",
        className
      )}
    >
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          if (e.target.files) handleList(e.target.files);
          e.target.value = "";
        }}
      />

      <div
        className={cn(
          "w-11 h-11 rounded-2xl border flex items-center justify-center transition-colors",
          dragging
            ? "bg-nexus-teal/20 border-nexus-teal/40 text-nexus-teal"
            : "bg-white/[0.04] border-white/10 text-white/60"
        )}
      >
        <Upload size={20} aria-hidden="true" />
      </div>

      <div className="space-y-1 max-w-md">
        <p className="text-[14px] font-semibold text-white/90 leading-snug">{title}</p>
        {(hint || allowPaste) && (
          <p className="text-[12px] text-white/55 leading-snug flex flex-wrap items-center justify-center gap-1.5">
            {hint && <span>{hint}</span>}
            {allowPaste && (
              <span className="inline-flex items-center gap-1 text-white/60">
                <ClipboardPaste size={12} aria-hidden="true" />
                รองรับวางจากคลิปบอร์ด
              </span>
            )}
          </p>
        )}
      </div>

      <PillButton
        type="button"
        variant="glass"
        disabled={disabled}
        className="h-8 px-4"
        onClick={() => inputRef.current?.click()}
      >
        <Upload size={14} aria-hidden="true" />
        {buttonLabel}
      </PillButton>

      {showProgress && (
        <div className="w-full max-w-sm space-y-1 pt-1" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="flex items-center justify-between text-[11px] font-medium text-white/70">
            <span>{progressLabel}</span>
            <span className="font-mono tabular-nums">{pct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-nexus-teal transition-[width] duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-danger pt-0.5">
          <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
