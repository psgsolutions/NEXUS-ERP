"use client";

import React, { useState } from "react";
import { createPortal } from "react-dom";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  EyeOff,
  FileCheck2,
  Loader2,
  Paperclip,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  StickyNote,
  X,
} from "lucide-react";
import {
  FormCard,
  FormField,
  GlassCard,
  PillButton,
  PillSelect,
  PillTextarea,
  StatusBadge,
  cn,
} from "@/components/ui/Base";
import type { InternalNoteKind, SlaSummary } from "@/lib/field-service";
import {
  APPOINTMENT_MODE_LABEL,
  APPOINTMENT_STATUS_UI,
  CONFIRM_METHOD_LABEL,
  EVIDENCE_CHANNEL_LABEL,
  INTERNAL_NOTE_LABEL,
  INTERNAL_NOTE_OPTIONS,
  REQUESTER_LABEL,
  REVIEW_RESULT_UI,
  SLA_STATE_UI,
  fetchTicketAttachment,
  formatFieldDate,
  formatFieldDateTime,
  isAttachmentId,
  rescheduleReasonLabel,
  type FieldTicketDetailResponse,
} from "./field-ticket-format";

/** แสดงสถานะ SLA ในตารางใบแจ้งซ่อมจากค่า t.sla ที่ API ส่งมาโดยตรง */
export function SlaTableCell({
  sla,
  locale,
  timezone,
}: {
  sla?: SlaSummary;
  locale: string;
  timezone: string;
}) {
  if (!sla) return <span className="text-white/30">-</span>;
  const ui = SLA_STATE_UI[sla.contractState];
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className={cn("text-[12px] font-bold whitespace-nowrap", ui.textClass)}>
        {ui.label}
        {typeof sla.usedPercent === "number" && sla.contractState !== "MET" ? ` (${sla.usedPercent}%)` : ""}
      </span>
      {sla.contractDueAt && (
        <span className="text-[11px] font-mono text-white/45 whitespace-nowrap">
          {formatFieldDateTime(sla.contractDueAt, locale, timezone)}
        </span>
      )}
    </div>
  );
}

interface TicketFieldPanelProps {
  companyId: string;
  ticketNo: string;
  detail: FieldTicketDetailResponse | null;
  loading: boolean;
  error: string;
  fallbackSla?: SlaSummary;
  canWrite: boolean;
  busy: boolean;
  locale: string;
  timezone: string;
  onCallField: (body: Record<string, any>, successMsg?: string) => Promise<any>;
}

export function TicketFieldPanel({
  companyId,
  ticketNo,
  detail,
  loading,
  error,
  fallbackSla,
  canWrite,
  busy,
  locale,
  timezone,
  onCallField,
}: TicketFieldPanelProps) {
  const [noteKind, setNoteKind] = useState<InternalNoteKind>("NOTE");
  const [noteText, setNoteText] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);

  const [viewing, setViewing] = useState<{
    loading: boolean;
    error: string;
    file: { id: string; name: string; mime: string; data: string } | null;
  } | null>(null);

  const openAttachment = async (id: string) => {
    setViewing({ loading: true, error: "", file: null });
    try {
      const file = await fetchTicketAttachment(companyId, id);
      setViewing({ loading: false, error: "", file });
    } catch (e: any) {
      setViewing({ loading: false, error: e.message || "เปิดไฟล์ไม่สำเร็จ", file: null });
    }
  };

  const downloadFile = (file: { name: string; data: string }) => {
    const a = document.createElement("a");
    a.href = file.data;
    a.download = file.name || "attachment";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const submitInternalNote = async () => {
    if (!noteText.trim()) return;
    setNoteBusy(true);
    try {
      const d = await onCallField(
        { action: "addInternalNote", ticketNo, kind: noteKind, text: noteText.trim() },
        "เพิ่มบันทึกภายในแล้ว"
      );
      if (d) setNoteText("");
    } finally {
      setNoteBusy(false);
    }
  };

  const sla = detail?.ticket?.sla || fallbackSla;
  const appointments = detail?.appointments || [];
  const slaSegments = detail?.slaSegments || [];
  const internalNotes = detail?.internal || [];
  const followUp = detail?.ticket?.followUp;
  const followUpJobNo = detail?.ticket?.followUpJobNo;
  const rescheduleCount = Number(detail?.ticket?.rescheduleCount || 0);
  const noteOptions = INTERNAL_NOTE_OPTIONS.filter((o) => !o.supervisorOnly || detail?.canReview);

  return (
    <div className="space-y-4">
      {loading && !detail && (
        <GlassCard className="p-4 flex items-center gap-2 text-[12px] text-white/60">
          <Loader2 size={14} className="animate-spin text-nexus-teal shrink-0" />
          <span>กำลังโหลดข้อมูลนัดหมายและ SLA…</span>
        </GlassCard>
      )}

      {error && (
        <div className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[12px] text-danger flex items-center gap-2">
          <ShieldAlert size={14} className="shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {/* 1. SLA สองชุด: ตามสัญญา vs ภายใน */}
      {sla && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <GlassCard className="p-3.5 space-y-2 border-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-white/75 flex items-center gap-1.5 min-w-0 truncate">
                <Clock size={14} className="text-nexus-teal shrink-0" />
                SLA ตามสัญญา
              </span>
              <StatusBadge status={SLA_STATE_UI[sla.contractState].badge} label={SLA_STATE_UI[sla.contractState].label} />
            </div>
            <p className="text-[12px] text-white/60">
              กำหนดเสร็จ:{" "}
              <span className="font-mono text-white font-semibold">
                {formatFieldDateTime(sla.contractDueAt, locale, timezone)}
              </span>
            </p>
            {typeof sla.usedPercent === "number" && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-white/50">
                  <span>เวลาที่ใช้ไป</span>
                  <span className="font-mono font-semibold text-white/80 tabular-nums">{sla.usedPercent}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={cn("h-full rounded-full transition-[width] duration-200", SLA_STATE_UI[sla.contractState].barClass)}
                    style={{ width: `${Math.min(100, Math.max(0, sla.usedPercent))}%` }}
                  />
                </div>
              </div>
            )}
          </GlassCard>

          <GlassCard className="p-3.5 space-y-2 border-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-white/75 flex items-center gap-1.5 min-w-0 truncate">
                <Clock size={14} className="text-nexus-blue shrink-0" />
                SLA ภายใน
              </span>
              <StatusBadge status={SLA_STATE_UI[sla.internalState].badge} label={SLA_STATE_UI[sla.internalState].label} />
            </div>
            <p className="text-[12px] text-white/60">
              กำหนดเสร็จ:{" "}
              <span className="font-mono text-white font-semibold">
                {formatFieldDateTime(sla.internalDueAt, locale, timezone)}
              </span>
            </p>
            <p className="text-[11px] text-white/45">นับจากนัดแรกเสมอ ไม่หักช่วงหยุดนับ</p>
          </GlassCard>
        </div>
      )}

      {/* งานติดตาม (เมื่อปิดเคสแบบรอติดตาม) */}
      {followUp && (
        <GlassCard className="p-4 space-y-2 border-warning/30 bg-warning/[0.04]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[14px] font-semibold text-warning flex items-center gap-1.5">
              <CalendarClock size={15} className="shrink-0" />
              ปิดเคสแบบรอติดตาม
            </p>
            {followUpJobNo && (
              <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-warning/15 border border-warning/30 text-warning">
                ใบงานติดตาม {followUpJobNo}
              </span>
            )}
          </div>
          <div className="space-y-1 text-[12px] text-white/80">
            <p className="break-words">
              <span className="text-white/50">ทำไปแล้ว: </span>
              {followUp.workDone}
            </p>
            <p className="break-words">
              <span className="text-white/50">ยังค้าง: </span>
              {followUp.remaining}
            </p>
            <p>
              <span className="text-white/50">วันที่ตกลงกลับมา: </span>
              <span className="font-mono text-white font-semibold">
                {formatFieldDate(followUp.dueDate, locale, timezone)}
              </span>
            </p>
          </div>
        </GlassCard>
      )}

      {/* 2. ลำดับนัดหมาย */}
      {detail && (
        <GlassCard className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[14px] font-semibold text-white flex items-center gap-2">
              <CalendarClock size={16} className="text-nexus-teal shrink-0" />
              ลำดับนัดหมาย ({appointments.length})
            </p>
            {rescheduleCount > 0 && (
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-warning/15 border border-warning/30 text-warning">
                เลื่อนนัดแล้ว {rescheduleCount} ครั้ง
              </span>
            )}
          </div>

          {appointments.length === 0 ? (
            <p className="text-[12px] text-white/45">ยังไม่มีรายการนัดหมาย</p>
          ) : (
            <div className="space-y-2.5">
              {appointments.map((a) => {
                const statusUi = APPOINTMENT_STATUS_UI[a.status];
                const reviewUi = a.review ? REVIEW_RESULT_UI[a.review.result] : null;
                return (
                  <div
                    key={a.id}
                    className={cn(
                      "rounded-xl border p-3 space-y-2",
                      a.status === "ACTIVE"
                        ? "border-nexus-teal/35 bg-nexus-teal/[0.04]"
                        : "border-white/10 bg-white/[0.02]"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="text-[12px] font-bold text-white font-mono">นัดครั้งที่ {a.seq}</span>
                        <StatusBadge status={statusUi.badge} label={statusUi.label} />
                        <span className="text-[11px] px-2 py-0.5 rounded-full border border-white/15 bg-white/5 text-white/75">
                          {APPOINTMENT_MODE_LABEL[a.mode]}
                        </span>
                      </div>
                      {reviewUi && <StatusBadge status={reviewUi.badge} label={reviewUi.label} />}
                    </div>

                    <p className="text-[14px] font-semibold text-white font-mono">
                      {formatFieldDateTime(a.plannedStart, locale, timezone)}
                      {a.plannedEnd ? ` – ${formatFieldDateTime(a.plannedEnd, locale, timezone)}` : ""}
                    </p>

                    {(a.reasonCode || a.reasonText || a.seq > 1) && (
                      <p className="text-[12px] text-white/70 break-words">
                        {REQUESTER_LABEL[a.requestedBy]}
                        {a.reasonCode ? ` · ${rescheduleReasonLabel(a.reasonCode)}` : ""}
                        {a.reasonText ? ` · ${a.reasonText}` : ""}
                      </p>
                    )}

                    {a.confirmation && (
                      <div className="rounded-lg border border-nexus-teal/25 bg-nexus-teal/[0.05] px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
                        <div className="text-[12px] text-white/80 min-w-0">
                          <span className="inline-flex items-center gap-1 text-nexus-teal font-semibold">
                            <CheckCircle2 size={13} className="shrink-0" />
                            ยืนยันโดย {a.confirmation.by}
                          </span>
                          <span className="text-white/55">
                            {" "}
                            · {CONFIRM_METHOD_LABEL[a.confirmation.method]} ·{" "}
                            {formatFieldDateTime(a.confirmation.at, locale, timezone)}
                          </span>
                        </div>
                        {a.confirmation.signaturePath && (
                          <PillButton
                            type="button"
                            variant="glass"
                            className="h-8 text-xs"
                            onClick={() => openAttachment(a.confirmation!.signaturePath!)}
                          >
                            <FileCheck2 size={13} />
                            ดูลายเซ็น
                          </PillButton>
                        )}
                      </div>
                    )}

                    {a.review?.note && (
                      <p className="text-[12px] text-white/65 break-words">
                        ความเห็นหัวหน้า: {a.review.note}
                        {a.review.at ? ` (${formatFieldDateTime(a.review.at, locale, timezone)})` : ""}
                      </p>
                    )}

                    {a.evidence && a.evidence.length > 0 && (
                      <div className="space-y-1.5 pt-1 border-t border-white/10">
                        <p className="text-[11px] font-semibold text-white/50">หลักฐานประกอบ</p>
                        {a.evidence.map((ev, idx) => (
                          <div key={idx} className="text-[12px] text-white/75 space-y-1">
                            <p className="break-words">
                              <span className="text-white font-medium">{ev.contactName}</span>
                              {ev.contactRole ? ` (${ev.contactRole})` : ""}
                              <span className="text-white/50"> · ช่องทาง {EVIDENCE_CHANNEL_LABEL[ev.channel]}</span>
                            </p>
                            {ev.note && <p className="text-white/60 break-words">{ev.note}</p>}
                            {ev.files && ev.files.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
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
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>
      )}

      {/* 3. ช่วงหยุดนับ SLA */}
      {detail && (
        <GlassCard className="p-4 space-y-2.5">
          <p className="text-[14px] font-semibold text-white flex items-center gap-2">
            <PauseCircle size={16} className="text-warning shrink-0" />
            ช่วงหยุดนับ SLA ({slaSegments.length})
          </p>
          {slaSegments.length === 0 ? (
            <p className="text-[12px] text-white/45">ยังไม่เคยหยุดนับ SLA</p>
          ) : (
            <div className="space-y-2">
              {slaSegments.map((seg) => {
                const paused = seg.kind === "PAUSED";
                return (
                  <div key={seg.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className={cn(
                          "text-[12px] font-semibold inline-flex items-center gap-1.5",
                          paused ? "text-warning" : "text-nexus-teal"
                        )}
                      >
                        {paused ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                        {paused ? "หยุดนับ SLA" : "นับ SLA ต่อ"}
                        {seg.reasonCode ? ` · ${rescheduleReasonLabel(seg.reasonCode)}` : ""}
                      </span>
                      <span className="text-[11px] font-mono text-white/55">
                        {formatFieldDateTime(seg.from, locale, timezone)} →{" "}
                        {seg.to ? formatFieldDateTime(seg.to, locale, timezone) : "กำลังหยุดอยู่"}
                      </span>
                    </div>
                    {seg.evidence && seg.evidence.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {seg.evidence.map((ev, idx) =>
                          isAttachmentId(ev) ? (
                            <PillButton
                              key={`${seg.id}-${idx}`}
                              type="button"
                              variant="glass"
                              className="h-8 text-xs"
                              onClick={() => openAttachment(ev)}
                            >
                              <Paperclip size={12} />
                              ดูไฟล์หลักฐาน #{idx + 1}
                            </PillButton>
                          ) : (
                            <span
                              key={`${seg.id}-${idx}`}
                              className="text-[12px] text-white/70 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1 break-words"
                            >
                              {ev}
                            </span>
                          )
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>
      )}

      {/* 4. บันทึกภายใน พร้อมป้าย "ภายใน ลูกค้าไม่เห็น" */}
      {detail && (
        <FormCard
          title="บันทึกภายใน"
          accent="amber"
          cleanForm={false}
          headerRight={
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-warning/15 border border-warning/35 text-warning text-[11px] font-bold whitespace-nowrap shrink-0">
              <EyeOff size={12} className="shrink-0" />
              ภายใน ลูกค้าไม่เห็น
            </span>
          }
          className="space-y-3"
        >
          {internalNotes.length === 0 ? (
            <p className="text-[12px] text-white/45">ยังไม่มีบันทึกภายใน</p>
          ) : (
            <div className="space-y-2">
              {internalNotes.map((n) => (
                <div key={n.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-white/80">
                      {INTERNAL_NOTE_LABEL[n.kind] || n.kind}
                    </span>
                    <span className="text-[11px] font-mono text-white/45">
                      {n.byName || n.by} · {formatFieldDateTime(n.at, locale, timezone)}
                    </span>
                  </div>
                  <p className="text-[12px] text-white/85 whitespace-pre-line break-words">{n.text}</p>
                </div>
              ))}
            </div>
          )}

          {canWrite && (
            <div className="pt-2 border-t border-white/10 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <FormField label="ประเภทบันทึกภายใน">
                  <PillSelect
                    value={noteKind}
                    onChange={(e) => setNoteKind(e.target.value as InternalNoteKind)}
                    className="w-full h-9 text-sm"
                  >
                    {noteOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </PillSelect>
                </FormField>
              </div>
              <FormField label="รายละเอียดบันทึกภายใน">
                <PillTextarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  rows={2}
                  placeholder="พิมพ์บันทึกสำหรับทีมงาน (ลูกค้าจะไม่เห็นข้อความนี้)"
                />
              </FormField>
              <div className="flex justify-end">
                <PillButton
                  type="button"
                  variant="glass"
                  className="h-9 text-xs"
                  disabled={busy || noteBusy || !noteText.trim()}
                  onClick={submitInternalNote}
                >
                  {noteBusy ? <Loader2 size={14} className="animate-spin" /> : <StickyNote size={14} />}
                  เพิ่มบันทึกภายใน
                </PillButton>
              </div>
            </div>
          )}
        </FormCard>
      )}

      {/* หน้าต่างดูไฟล์หลักฐาน / ลายเซ็น */}
      {viewing && typeof document !== "undefined" &&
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
              {viewing.error && (
                <p className="py-4 px-4 text-[14px] text-danger">{viewing.error}</p>
              )}
              {viewing.file && (
                <>
                  <p className="text-[12px] font-semibold text-white/80 max-w-[80vw] truncate">
                    {viewing.file.name}
                  </p>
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
                <PillButton
                  type="button"
                  variant="glass"
                  className="h-9 text-xs"
                  onClick={() => setViewing(null)}
                >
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
