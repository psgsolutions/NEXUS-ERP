"use client";

import React, { useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  CalendarClock,
  Check,
  Clock,
  Download,
  Loader2,
  Paperclip,
  ShieldAlert,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  EmptyState,
  FormField,
  GlassCard,
  PillButton,
  PillTextarea,
  StatusBadge,
  cn,
} from "@/components/ui/Base";
import type { Evidence, RescheduleRequester } from "@/lib/field-service";
import {
  CORRECTION_FIELD_LABEL,
  EVIDENCE_CHANNEL_LABEL,
  REQUESTER_LABEL,
  SLA_STATE_UI,
  fetchServiceAttachment,
  formatSlaDateTime,
  rescheduleReasonLabel,
  type ReviewQueueItem,
} from "./field-sla-format";

interface SupervisorReviewQueueProps {
  companyId: string;
  items: ReviewQueueItem[];
  loading: boolean;
  busyKey: string | null;
  locale: string;
  timezone: string;
  onReview: (item: ReviewQueueItem, result: "ACCEPTED" | "REJECTED", note?: string) => Promise<boolean>;
}

const itemKey = (item: ReviewQueueItem) => `${item.ticketNo}:${item.target}:${item.id}`;

function isEvidenceObject(v: unknown): v is Evidence {
  return !!v && typeof v === "object" && "contactName" in v;
}

export function SupervisorReviewQueue({
  companyId,
  items,
  loading,
  busyKey,
  locale,
  timezone,
  onReview,
}: SupervisorReviewQueueProps) {
  const [rejectingKey, setRejectingKey] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectError, setRejectError] = useState("");

  const [viewing, setViewing] = useState<{
    loading: boolean;
    error: string;
    file: { id: string; name: string; mime: string; data: string } | null;
  } | null>(null);

  const openAttachment = async (id: string) => {
    setViewing({ loading: true, error: "", file: null });
    try {
      const file = await fetchServiceAttachment(companyId, id);
      setViewing({ loading: false, error: "", file });
    } catch (e: any) {
      setViewing({ loading: false, error: e.message || "เปิดไฟล์หลักฐานไม่สำเร็จ", file: null });
    }
  };

  const downloadFile = (file: { name: string; data: string }) => {
    const a = document.createElement("a");
    a.href = file.data;
    a.download = file.name || "evidence";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleRejectSubmit = async (item: ReviewQueueItem) => {
    const note = rejectNote.trim();
    if (note.length < 3) {
      setRejectError("กรุณาระบุเหตุผลที่ตีกลับอย่างน้อย 3 ตัวอักษร");
      return;
    }
    setRejectError("");
    const ok = await onReview(item, "REJECTED", note);
    if (ok) {
      setRejectingKey(null);
      setRejectNote("");
    }
  };

  if (loading && items.length === 0) {
    return (
      <GlassCard className="p-8 flex items-center justify-center gap-2 text-[14px] text-white/60">
        <Loader2 size={16} className="animate-spin text-nexus-teal" />
        <span>กำลังโหลดคิวรอตรวจ…</span>
      </GlassCard>
    );
  }

  if (items.length === 0) {
    return (
      <GlassCard className="p-4">
        <EmptyState
          title="ไม่มีรายการรอตรวจรับรอง"
          description="คำขอเลื่อนนัดแบบบันทึกภายในและคำขอแก้เวลาเข้างานที่รอหัวหน้าตรวจจะแสดงที่นี่"
          icon={<UserCheck size={24} />}
        />
      </GlassCard>
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const key = itemKey(item);
        const isBusy = busyKey === key;
        const isRejecting = rejectingKey === key;
        const slaUi = item.sla ? SLA_STATE_UI[item.sla.contractState] : null;
        const isCorrection = item.target === "correction";
        const typeLabel = isCorrection
          ? item.field
            ? `ขอแก้${CORRECTION_FIELD_LABEL[item.field]}`
            : "ขอแก้เวลาเข้างาน"
          : "เลื่อนนัดแบบบันทึกภายใน";
        const reasonLabel = rescheduleReasonLabel(item.reasonCode);
        const requesterLabel = item.requestedBy
          ? REQUESTER_LABEL[item.requestedBy as RescheduleRequester] || item.requestedBy
          : "";
        const rawEvidence = Array.isArray(item.evidence) ? item.evidence : [];
        const evidenceObjs = rawEvidence.filter(isEvidenceObject);
        const evidenceIds = rawEvidence.filter((x): x is string => typeof x === "string" && x.trim().length > 0);

        return (
          <GlassCard key={key} className="p-4 sm:p-5 space-y-4 border-white/10">
            {/* หัวการ์ด */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[14px] font-bold font-mono text-white">{item.ticketNo}</span>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-warning/15 border border-warning/30 text-warning">
                    {typeLabel}
                  </span>
                  {slaUi && <StatusBadge status={slaUi.badge} label={`SLA ${slaUi.label}`} />}
                  {item.rescheduleCount > 0 && (
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-white/70">
                      เลื่อนแล้ว {item.rescheduleCount} ครั้ง
                    </span>
                  )}
                </div>
                <p className="text-[14px] font-semibold text-white/90 break-words">
                  {item.customerName || "-"}
                  {item.productName ? <span className="text-white/55 font-normal"> · {item.productName}</span> : null}
                </p>
                <p className="text-[12px] text-white/50">
                  ส่งคำขอโดย <span className="text-white/80 font-medium">{item.byName || item.by}</span> เมื่อ{" "}
                  <span className="font-mono">{formatSlaDateTime(item.at, locale, timezone)}</span>
                </p>
              </div>
            </div>

            {/* เวลาเดิม → เวลาใหม่ */}
            <div className="rounded-xl border border-nexus-teal/25 bg-nexus-teal/[0.04] p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-[11px] font-medium text-white/50">เวลาเดิม</p>
                <p className="text-[14px] font-mono font-semibold text-white/75 flex items-center gap-1.5">
                  <Clock size={14} className="text-white/45 shrink-0" />
                  <span className="truncate">
                    {item.from ? formatSlaDateTime(item.from, locale, timezone) : "ยังไม่เคยนัด"}
                  </span>
                </p>
              </div>
              <ArrowRight size={16} className="text-nexus-teal shrink-0 hidden sm:block" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-[11px] font-medium text-nexus-teal">เวลาใหม่ที่ขอ</p>
                <p className="text-[14px] font-mono font-bold text-white flex items-center gap-1.5">
                  <CalendarClock size={14} className="text-nexus-teal shrink-0" />
                  <span className="truncate">{formatSlaDateTime(item.to, locale, timezone)}</span>
                </p>
              </div>
            </div>

            {/* เหตุผล */}
            <div className="space-y-1 text-[12px]">
              <p className="text-[11px] font-semibold text-white/50">เหตุผล</p>
              <p className="text-white/85 break-words">
                {[requesterLabel, reasonLabel, item.reasonText].filter(Boolean).join(" · ") || "-"}
              </p>
            </div>

            {/* หลักฐานประกอบ */}
            <div className="space-y-2 border-t border-white/10 pt-3">
              <p className="text-[11px] font-semibold text-white/50">หลักฐานประกอบ</p>
              {evidenceObjs.length === 0 && evidenceIds.length === 0 ? (
                <p className="text-[12px] text-white/45">ไม่มีหลักฐานแนบ</p>
              ) : (
                <div className="space-y-2">
                  {evidenceObjs.map((ev, idx) => (
                    <div key={idx} className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-1.5">
                      <p className="text-[12px] text-white/85 break-words">
                        <span className="font-semibold text-white">{ev.contactName}</span>
                        {ev.contactRole ? ` (${ev.contactRole})` : ""}
                        <span className="text-white/50"> · ช่องทาง {EVIDENCE_CHANNEL_LABEL[ev.channel] || ev.channel}</span>
                      </p>
                      {ev.note && <p className="text-[12px] text-white/65 whitespace-pre-line break-words">{ev.note}</p>}
                      {ev.files && ev.files.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {ev.files.map((fid, fIdx) => (
                            <PillButton
                              key={fid}
                              type="button"
                              variant="glass"
                              className="h-8 text-xs"
                              onClick={() => openAttachment(fid)}
                            >
                              <Paperclip size={12} />
                              ดูหลักฐาน #{fIdx + 1}
                            </PillButton>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {evidenceIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {evidenceIds.map((fid, idx) => (
                        <PillButton
                          key={fid}
                          type="button"
                          variant="glass"
                          className="h-8 text-xs"
                          onClick={() => openAttachment(fid)}
                        >
                          <Paperclip size={12} />
                          ดูหลักฐาน #{idx + 1}
                        </PillButton>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ฟอร์มเหตุผลตีกลับ */}
            {isRejecting && item.canReview && (
              <div className="rounded-xl border border-danger/30 bg-danger/[0.05] p-3.5 space-y-2.5">
                <FormField label="เหตุผลที่ตีกลับ *" error={rejectError || undefined}>
                  <PillTextarea
                    value={rejectNote}
                    disabled={isBusy}
                    onChange={(e) => {
                      setRejectNote(e.target.value);
                      if (rejectError) setRejectError("");
                    }}
                    rows={2}
                    placeholder="ระบุเหตุผลที่ตีกลับ เช่น หลักฐานไม่ชัดเจน หรือยังไม่ระบุชื่อผู้ติดต่อฝั่งลูกค้า"
                  />
                </FormField>
                <div className="flex items-center justify-end gap-2 flex-wrap">
                  <PillButton
                    type="button"
                    variant="ghost"
                    className="h-8 text-xs"
                    disabled={isBusy}
                    onClick={() => {
                      setRejectingKey(null);
                      setRejectNote("");
                      setRejectError("");
                    }}
                  >
                    ยกเลิก
                  </PillButton>
                  <PillButton
                    type="button"
                    variant="danger"
                    className="h-8 text-xs font-bold"
                    disabled={isBusy}
                    onClick={() => handleRejectSubmit(item)}
                  >
                    {isBusy ? <Loader2 size={13} className="animate-spin" /> : <XCircle size={13} />}
                    ยืนยันตีกลับ
                  </PillButton>
                </div>
              </div>
            )}

            {/* ส่วนคำสั่งตรวจรับรอง */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-white/10">
              {!item.canReview ? (
                <p className="text-[12px] text-warning flex items-center gap-1.5">
                  <ShieldAlert size={14} className="shrink-0" />
                  <span>คำขอนี้ส่งโดยคุณเอง ไม่สามารถตรวจรับรองเองได้ (ต้องให้หัวหน้าท่านอื่นตรวจ)</span>
                </p>
              ) : (
                <span className="text-[12px] text-white/45">
                  {isCorrection
                    ? "รับรองแล้วจะอัปเดตเวลาเข้า/ออกงานตามเวลาที่ขอ"
                    : "รับรองแล้ว SLA ตามสัญญาจะเริ่มนับจากวันนัดใหม่"}
                </span>
              )}

              <div className="flex items-center gap-2 flex-wrap sm:justify-end shrink-0">
                <PillButton
                  type="button"
                  variant="danger"
                  className={cn("h-9 text-xs", !item.canReview && "opacity-45 cursor-not-allowed")}
                  disabled={!item.canReview || isBusy || !!busyKey}
                  title={!item.canReview ? "ตรวจคำขอของตัวเองไม่ได้" : "ตีกลับคำขอพร้อมระบุเหตุผล"}
                  onClick={() => {
                    if (isRejecting) {
                      setRejectingKey(null);
                      setRejectNote("");
                      setRejectError("");
                    } else {
                      setRejectingKey(key);
                      setRejectNote("");
                      setRejectError("");
                    }
                  }}
                >
                  <XCircle size={14} />
                  ตีกลับ
                </PillButton>
                <PillButton
                  type="button"
                  variant="save"
                  className={cn("h-9 text-xs font-bold", !item.canReview && "opacity-45 cursor-not-allowed")}
                  disabled={!item.canReview || isBusy || !!busyKey}
                  title={!item.canReview ? "ตรวจคำขอของตัวเองไม่ได้" : "รับรองคำขอนี้"}
                  onClick={() => onReview(item, "ACCEPTED")}
                >
                  {isBusy && !isRejecting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  รับรอง
                </PillButton>
              </div>
            </div>
          </GlassCard>
        );
      })}

      {/* หน้าต่างดูไฟล์หลักฐาน */}
      {viewing &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[100020] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="ดูไฟล์หลักฐาน"
            onClick={() => setViewing(null)}
          >
            <div className="absolute inset-0 bg-black/85" />
            <div
              className="relative max-w-[95vw] max-h-[92vh] flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-surface-1 p-4"
              onClick={(e) => e.stopPropagation()}
            >
              {viewing.loading && (
                <div className="flex items-center gap-2 py-8 px-6 text-[14px] text-white/75">
                  <Loader2 size={18} className="animate-spin text-nexus-teal" />
                  กำลังโหลดไฟล์หลักฐาน…
                </div>
              )}
              {viewing.error && <p className="py-4 px-4 text-[14px] text-danger">{viewing.error}</p>}
              {viewing.file && (
                <>
                  <p className="text-[12px] font-semibold text-white/80 max-w-[80vw] truncate">{viewing.file.name}</p>
                  {viewing.file.mime === "application/pdf" ? (
                    <iframe
                      title={viewing.file.name}
                      src={viewing.file.data}
                      className="w-[88vw] max-w-[900px] h-[75vh] rounded-xl bg-white"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={viewing.file.data}
                      alt={viewing.file.name}
                      className="max-w-[88vw] max-h-[75vh] rounded-xl bg-white/5 object-contain"
                    />
                  )}
                </>
              )}
              <div className="flex items-center gap-2" data-on-dark="">
                {viewing.file && (
                  <PillButton
                    type="button"
                    variant="glass"
                    className="h-9 text-xs"
                    onClick={() => downloadFile(viewing.file!)}
                  >
                    <Download size={14} />
                    ดาวน์โหลด
                  </PillButton>
                )}
                <PillButton type="button" variant="glass" className="h-9 text-xs" onClick={() => setViewing(null)}>
                  <X size={14} />
                  ปิด
                </PillButton>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
