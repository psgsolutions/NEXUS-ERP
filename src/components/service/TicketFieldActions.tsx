"use client";

import React, { useState } from "react";
import {
  CalendarClock,
  Check,
  FileText,
  Loader2,
  Paperclip,
  PauseCircle,
  PenLine,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  FileDropzone,
  FormCard,
  FormField,
  PillButton,
  PillInput,
  PillSelect,
  PillTextarea,
  SegmentedControl,
  cn,
} from "@/components/ui/Base";
import { SignPad } from "@/components/settings/signature-tools";
import { prepareAttachment, type PendingFile } from "@/lib/attachments";
import { todayIn } from "@/lib/datetime";
import {
  RESCHEDULE_REASONS,
  type AppointmentMode,
  type ConfirmMethod,
  type EvidenceChannel,
  type RescheduleReason,
  type RescheduleRequester,
} from "@/lib/field-service";
import { plannedStartIso } from "@/lib/field-sla";
import {
  EVIDENCE_CHANNEL_OPTIONS,
  REQUESTER_OPTIONS,
  SLA_PAUSE_REASON_OPTIONS,
  uploadTicketAttachment,
  uploadTicketSignature,
} from "./field-ticket-format";

export type FieldActionFormMode = "" | "reschedule" | "pauseSla" | "followUp";

interface EvidenceDraft {
  id: string;
  channel: EvidenceChannel;
  contactName: string;
  contactRole: string;
  note: string;
  files: PendingFile[];
}

const makeEvidenceDraft = (): EvidenceDraft => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  channel: "PHONE",
  contactName: "",
  contactRole: "",
  note: "",
  files: [],
});

interface AgreementState {
  mode: AppointmentMode;
  confirmMethod: Extract<ConfirmMethod, "SIGNATURE" | "EMAIL" | "DOCUMENT">;
  confirmBy: string;
  confirmNote: string;
  signatureDataUrl: string;
  signing: boolean;
  confirmFiles: PendingFile[];
  evidenceList: EvidenceDraft[];
}

const initialAgreementState = (): AgreementState => ({
  mode: "CONFIRMED",
  confirmMethod: "SIGNATURE",
  confirmBy: "",
  confirmNote: "",
  signatureDataUrl: "",
  signing: false,
  confirmFiles: [],
  evidenceList: [makeEvidenceDraft()],
});

function PendingFilesList({
  files,
  disabled,
  onRemove,
}: {
  files: PendingFile[];
  disabled?: boolean;
  onRemove: (idx: number) => void;
}) {
  if (!files.length) return null;
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {files.map((f, idx) => (
        <div
          key={`${f.name}-${idx}`}
          className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-2.5 py-1.5 max-w-full"
        >
          {f.mime === "application/pdf" ? (
            <FileText size={14} className="text-nexus-teal shrink-0" />
          ) : (
            <Paperclip size={14} className="text-nexus-teal shrink-0" />
          )}
          <span className="text-[12px] text-white/85 truncate max-w-[180px]" title={f.name}>
            {f.name}
          </span>
          {!disabled && (
            <PillButton
              type="button"
              variant="ghost"
              className="h-8 w-8 px-0 text-white/60 hover:text-danger"
              aria-label={`เอาไฟล์ ${f.name} ออก`}
              onClick={() => onRemove(idx)}
            >
              <X size={13} />
            </PillButton>
          )}
        </div>
      ))}
    </div>
  );
}

function AgreementFields({
  state,
  onChange,
  disabled,
  onFileError,
}: {
  state: AgreementState;
  onChange: (next: AgreementState) => void;
  disabled: boolean;
  onFileError: (msg: string) => void;
}) {
  const prepareList = async (incoming: File[]): Promise<PendingFile[]> => {
    const out: PendingFile[] = [];
    for (const file of incoming) {
      try {
        out.push(await prepareAttachment(file));
      } catch (e: any) {
        onFileError(e.message || `ไม่สามารถเตรียมไฟล์ ${file.name} ได้`);
      }
    }
    return out;
  };

  const updateRow = (idx: number, patch: Partial<EvidenceDraft>) => {
    onChange({
      ...state,
      evidenceList: state.evidenceList.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    });
  };

  return (
    <div className="space-y-3 pt-1">
      <FormField label="รูปแบบการยืนยัน">
        <SegmentedControl
          aria-label="รูปแบบการยืนยัน"
          fullWidth
          size="md"
          value={state.mode}
          onChange={(mode) => onChange({ ...state, mode })}
          options={[
            { value: "CONFIRMED", label: "ลูกค้ายืนยัน" },
            { value: "INTERNAL", label: "บันทึกภายใน" },
          ]}
        />
      </FormField>

      {state.mode === "CONFIRMED" ? (
        <div className="space-y-3 rounded-2xl border border-nexus-teal/25 bg-nexus-teal/[0.03] p-3.5">
          <FormField label="วิธียืนยันจากลูกค้า">
            <SegmentedControl
              aria-label="วิธียืนยันจากลูกค้า"
              fullWidth
              size="sm"
              value={state.confirmMethod}
              onChange={(confirmMethod) => onChange({ ...state, confirmMethod })}
              options={[
                { value: "SIGNATURE", label: "เซ็นบนจอ" },
                { value: "EMAIL", label: "แนบอีเมล" },
                { value: "DOCUMENT", label: "แนบเอกสาร" },
              ]}
            />
          </FormField>

          <FormField label="ชื่อผู้ยืนยันจากฝั่งลูกค้า *">
            <PillInput
              value={state.confirmBy}
              disabled={disabled}
              onChange={(e) => onChange({ ...state, confirmBy: e.target.value })}
              placeholder="เช่น คุณสมชาย (ผู้จัดการอาคาร)"
              className="w-full h-9 text-sm"
            />
          </FormField>

          {state.confirmMethod === "SIGNATURE" ? (
            <div className="space-y-2">
              <p className="text-[11px] font-medium text-white/55 pl-1">ลายเซ็นลูกค้า *</p>
              {state.signatureDataUrl && !state.signing ? (
                <div className="space-y-2">
                  <div className="rounded-xl bg-white p-2 border border-white/15 flex items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={state.signatureDataUrl}
                      alt="ลายเซ็นลูกค้า"
                      className="max-h-[110px] object-contain"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <PillButton
                      type="button"
                      variant="glass"
                      className="h-8 text-xs"
                      disabled={disabled}
                      onClick={() => onChange({ ...state, signing: true })}
                    >
                      <PenLine size={13} />
                      เซ็นใหม่
                    </PillButton>
                    <PillButton
                      type="button"
                      variant="ghost"
                      className="h-8 text-xs text-danger"
                      disabled={disabled}
                      onClick={() => onChange({ ...state, signatureDataUrl: "", signing: false })}
                    >
                      <Trash2 size={13} />
                      ลบลายเซ็น
                    </PillButton>
                  </div>
                </div>
              ) : state.signing ? (
                <SignPad
                  onDone={(dataUrl) => onChange({ ...state, signatureDataUrl: dataUrl, signing: false })}
                  onCancel={() => onChange({ ...state, signing: false })}
                />
              ) : (
                <PillButton
                  type="button"
                  variant="glass"
                  className="h-9 text-xs"
                  disabled={disabled}
                  onClick={() => onChange({ ...state, signing: true })}
                >
                  <PenLine size={14} />
                  เปิดช่องให้ลูกค้าเซ็นชื่อ
                </PillButton>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <FormField label={state.confirmMethod === "EMAIL" ? "แนบไฟล์อีเมลยืนยัน *" : "แนบเอกสารยืนยัน *"}>
                <FileDropzone
                  accept="image/*,application/pdf"
                  multiple
                  disabled={disabled}
                  title="ลากรูปภาพหรือ PDF มาวาง หรือกดเลือกไฟล์"
                  hint="รองรับ JPG, PNG, WebP และ PDF"
                  buttonLabel="เลือกไฟล์หลักฐาน"
                  onFiles={async (incoming) => {
                    const prepared = await prepareList(incoming);
                    if (prepared.length) {
                      onChange({ ...state, confirmFiles: [...state.confirmFiles, ...prepared] });
                    }
                  }}
                />
                <PendingFilesList
                  files={state.confirmFiles}
                  disabled={disabled}
                  onRemove={(idx) =>
                    onChange({ ...state, confirmFiles: state.confirmFiles.filter((_x, i) => i !== idx) })
                  }
                />
              </FormField>
              <FormField label="หมายเหตุเพิ่มเติม">
                <PillInput
                  value={state.confirmNote}
                  disabled={disabled}
                  onChange={(e) => onChange({ ...state, confirmNote: e.target.value })}
                  placeholder="เช่น อีเมลยืนยันวันนัดเมื่อ 10:30 น."
                  className="w-full h-9 text-sm"
                />
              </FormField>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl border border-warning/25 bg-warning/[0.03] p-3.5">
          <p className="text-[12px] text-warning">
            แบบบันทึกภายในต้องมีหลักฐานอย่างน้อย 1 รายการ และจะส่งเข้าคิวให้หัวหน้างานบริการตรวจรับรองก่อนเริ่มนับ SLA ตามสัญญาใหม่
          </p>

          {state.evidenceList.map((row, idx) => (
            <div key={row.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-white/80">หลักฐานรายการที่ {idx + 1}</span>
                {state.evidenceList.length > 1 && (
                  <PillButton
                    type="button"
                    variant="ghost"
                    className="h-8 text-xs text-danger"
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        ...state,
                        evidenceList: state.evidenceList.filter((_x, i) => i !== idx),
                      })
                    }
                  >
                    <Trash2 size={13} />
                    ลบรายการ
                  </PillButton>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <FormField label="ช่องทางที่ตกลง *">
                  <PillSelect
                    value={row.channel}
                    disabled={disabled}
                    onChange={(e) => updateRow(idx, { channel: e.target.value as EvidenceChannel })}
                    className="w-full h-9 text-sm"
                  >
                    {EVIDENCE_CHANNEL_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </PillSelect>
                </FormField>
                <FormField label="ชื่อผู้ที่ตกลง *">
                  <PillInput
                    value={row.contactName}
                    disabled={disabled}
                    onChange={(e) => updateRow(idx, { contactName: e.target.value })}
                    placeholder="ชื่อผู้ติดต่อฝั่งลูกค้า"
                    className="w-full h-9 text-sm"
                  />
                </FormField>
              </div>

              <FormField label="ตำแหน่งหรือความสัมพันธ์">
                <PillInput
                  value={row.contactRole}
                  disabled={disabled}
                  onChange={(e) => updateRow(idx, { contactRole: e.target.value })}
                  placeholder="เช่น ผู้ดูแลอาคาร ฝ่ายไอที"
                  className="w-full h-9 text-sm"
                />
              </FormField>

              <FormField label="รายละเอียดการตกลง">
                <PillTextarea
                  value={row.note}
                  disabled={disabled}
                  onChange={(e) => updateRow(idx, { note: e.target.value })}
                  rows={2}
                  placeholder="สรุปสิ่งที่ตกลง เวลาที่โทร หรือข้อความที่ยืนยัน"
                />
              </FormField>

              <FormField label="แนบรูปหรือภาพแชตประกอบ">
                <FileDropzone
                  accept="image/*,application/pdf"
                  multiple
                  disabled={disabled}
                  title="แนบรูปภาพแชตหรือเอกสารประกอบ"
                  hint="รองรับ JPG, PNG, WebP และ PDF"
                  buttonLabel="เลือกไฟล์"
                  onFiles={async (incoming) => {
                    const prepared = await prepareList(incoming);
                    if (prepared.length) updateRow(idx, { files: [...row.files, ...prepared] });
                  }}
                />
                <PendingFilesList
                  files={row.files}
                  disabled={disabled}
                  onRemove={(fIdx) => updateRow(idx, { files: row.files.filter((_x, i) => i !== fIdx) })}
                />
              </FormField>
            </div>
          ))}

          <PillButton
            type="button"
            variant="glass"
            className="h-8 text-xs"
            disabled={disabled}
            onClick={() => onChange({ ...state, evidenceList: [...state.evidenceList, makeEvidenceDraft()] })}
          >
            <Plus size={13} />
            เพิ่มหลักฐานอีกรายการ
          </PillButton>
        </div>
      )}
    </div>
  );
}

/** ตรวจสอบความถูกต้องและอัปโหลดไฟล์/ลายเซ็นสำหรับโหมด CONFIRMED หรือ INTERNAL */
async function buildAgreementPayload(
  companyId: string,
  ticketNo: string,
  ag: AgreementState,
  onStatus: (msg: string) => void
) {
  if (ag.mode === "CONFIRMED") {
    const by = ag.confirmBy.trim();
    if (!by) throw new Error("กรุณาระบุชื่อผู้ยืนยันจากฝั่งลูกค้า");
    if (ag.confirmMethod === "SIGNATURE") {
      if (!ag.signatureDataUrl) throw new Error("กรุณาให้ลูกค้าเซ็นยืนยันบนหน้าจอ");
      onStatus("กำลังอัปโหลดลายเซ็น…");
      const sigId = await uploadTicketSignature(companyId, ticketNo, ag.signatureDataUrl);
      return {
        mode: "CONFIRMED" as const,
        evidence: [],
        confirmation: { by, method: "SIGNATURE" as const, signaturePath: sigId },
      };
    }
    if (!ag.confirmFiles.length) {
      throw new Error(
        ag.confirmMethod === "EMAIL" ? "กรุณาแนบไฟล์อีเมลที่ลูกค้ายืนยัน" : "กรุณาแนบเอกสารที่ลูกค้ายืนยัน"
      );
    }
    const ids: string[] = [];
    for (let i = 0; i < ag.confirmFiles.length; i++) {
      onStatus(`กำลังอัปโหลดหลักฐาน ${i + 1}/${ag.confirmFiles.length}…`);
      ids.push(await uploadTicketAttachment(companyId, ticketNo, ag.confirmFiles[i]));
    }
    return {
      mode: "CONFIRMED" as const,
      evidence: [
        {
          channel: ag.confirmMethod === "EMAIL" ? ("EMAIL" as const) : ("OTHER" as const),
          contactName: by,
          ...(ag.confirmNote.trim() ? { note: ag.confirmNote.trim() } : {}),
          files: ids,
        },
      ],
      confirmation: { by, method: ag.confirmMethod },
    };
  }

  // INTERNAL
  if (!ag.evidenceList.length) throw new Error("แบบบันทึกภายในต้องมีหลักฐานอย่างน้อย 1 รายการ");
  for (let i = 0; i < ag.evidenceList.length; i++) {
    const row = ag.evidenceList[i];
    if (!row.contactName.trim()) {
      throw new Error(`กรุณาระบุชื่อผู้ที่ตกลงในหลักฐานรายการที่ ${i + 1}`);
    }
  }
  const uploadedEvidence = [];
  for (let i = 0; i < ag.evidenceList.length; i++) {
    const row = ag.evidenceList[i];
    const fileIds: string[] = [];
    for (let j = 0; j < row.files.length; j++) {
      onStatus(`กำลังอัปโหลดไฟล์หลักฐาน (${i + 1}.${j + 1})…`);
      fileIds.push(await uploadTicketAttachment(companyId, ticketNo, row.files[j]));
    }
    uploadedEvidence.push({
      channel: row.channel,
      contactName: row.contactName.trim(),
      ...(row.contactRole.trim() ? { contactRole: row.contactRole.trim() } : {}),
      ...(row.note.trim() ? { note: row.note.trim() } : {}),
      ...(fileIds.length ? { files: fileIds } : {}),
    });
  }
  return { mode: "INTERNAL" as const, evidence: uploadedEvidence };
}

interface TicketFieldActionsProps {
  formMode: FieldActionFormMode;
  companyId: string;
  ticketNo: string;
  people: any[];
  timezone: string;
  busy: boolean;
  onClose: () => void;
  onCallField: (body: Record<string, any>, successMsg?: string) => Promise<any>;
}

export function TicketFieldActions({
  formMode,
  companyId,
  ticketNo,
  people,
  timezone,
  busy,
  onClose,
  onCallField,
}: TicketFieldActionsProps) {
  const defaultDate = todayIn(timezone);

  // Reschedule state
  const [resDate, setResDate] = useState(defaultDate);
  const [resTime, setResTime] = useState("09:00");
  const [resEndTime, setResEndTime] = useState("");
  const [requestedBy, setRequestedBy] = useState<RescheduleRequester>("CUSTOMER");
  const [reasonCode, setReasonCode] = useState<RescheduleReason>("CUSTOMER_UNAVAILABLE");
  const [reasonText, setReasonText] = useState("");
  const [resAgreement, setResAgreement] = useState<AgreementState>(initialAgreementState);

  // Pause SLA state
  const [pauseReason, setPauseReason] = useState<RescheduleReason>(SLA_PAUSE_REASON_OPTIONS[0].value);
  const [pauseNote, setPauseNote] = useState("");
  const [pauseFiles, setPauseFiles] = useState<PendingFile[]>([]);

  // Close with follow-up state
  const [workDone, setWorkDone] = useState("");
  const [remaining, setRemaining] = useState("");
  const [followUpDate, setFollowUpDate] = useState(defaultDate);
  const [followUpAssignees, setFollowUpAssignees] = useState<string[]>([]);
  const [followUpAgreement, setFollowUpAgreement] = useState<AgreementState>(initialAgreementState);

  // Shared submit state
  const [submitting, setSubmitting] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [formError, setFormError] = useState("");

  if (!formMode) return null;

  const isDisabled = busy || submitting;

  const submitReschedule = async () => {
    setFormError("");
    const plannedStart = plannedStartIso(resDate, resTime, timezone);
    if (!plannedStart) {
      setFormError("กรุณาระบุวันที่และเวลานัดใหม่ให้ถูกต้อง");
      return;
    }
    const plannedEnd = resEndTime ? plannedStartIso(resDate, resEndTime, timezone) : undefined;
    if (resEndTime && (!plannedEnd || Date.parse(plannedEnd) <= Date.parse(plannedStart))) {
      setFormError("เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่มนัด");
      return;
    }
    if (reasonCode === "OTHER" && !reasonText.trim()) {
      setFormError("กรุณาระบุเหตุผลที่เลื่อนนัด");
      return;
    }

    setSubmitting(true);
    try {
      const agPayload = await buildAgreementPayload(companyId, ticketNo, resAgreement, setStatusText);
      setStatusText("กำลังบันทึกการเลื่อนนัด…");
      const res = await onCallField(
        {
          action: "reschedule",
          ticketNo,
          plannedStart,
          ...(plannedEnd ? { plannedEnd } : {}),
          requestedBy,
          reasonCode,
          ...(reasonText.trim() ? { reasonText: reasonText.trim() } : {}),
          ...agPayload,
        },
        agPayload.mode === "INTERNAL"
          ? "บันทึกการเลื่อนนัดแล้ว (ส่งเข้าคิวรอหัวหน้าตรวจ)"
          : "บันทึกการเลื่อนนัดที่ลูกค้ายืนยันแล้ว"
      );
      if (res) onClose();
    } catch (e: any) {
      setFormError(e.message || "เลื่อนนัดไม่สำเร็จ");
    } finally {
      setSubmitting(false);
      setStatusText("");
    }
  };

  const submitPauseSla = async () => {
    setFormError("");
    if (!pauseFiles.length && !pauseNote.trim()) {
      setFormError("หยุดนับ SLA ต้องมีหลักฐานอย่างน้อย 1 อย่าง (แนบไฟล์หรือพิมพ์รายละเอียดหลักฐาน)");
      return;
    }
    setSubmitting(true);
    try {
      const evidence: string[] = [];
      for (let i = 0; i < pauseFiles.length; i++) {
        setStatusText(`กำลังอัปโหลดหลักฐาน ${i + 1}/${pauseFiles.length}…`);
        evidence.push(await uploadTicketAttachment(companyId, ticketNo, pauseFiles[i]));
      }
      if (pauseNote.trim()) evidence.push(pauseNote.trim());
      setStatusText("กำลังหยุดนับ SLA…");
      const res = await onCallField(
        { action: "pauseSla", ticketNo, reasonCode: pauseReason, evidence },
        "หยุดนับ SLA ชั่วคราวแล้ว"
      );
      if (res) onClose();
    } catch (e: any) {
      setFormError(e.message || "หยุดนับ SLA ไม่สำเร็จ");
    } finally {
      setSubmitting(false);
      setStatusText("");
    }
  };

  const submitFollowUp = async () => {
    setFormError("");
    if (!workDone.trim() || !remaining.trim()) {
      setFormError("กรุณาระบุสิ่งที่ทำไปแล้วและสิ่งที่ยังค้าง");
      return;
    }
    if (!plannedStartIso(followUpDate, "", timezone)) {
      setFormError("กรุณาระบุวันที่ตกลงกลับมาดำเนินการต่อ");
      return;
    }
    setSubmitting(true);
    try {
      const agPayload = await buildAgreementPayload(companyId, ticketNo, followUpAgreement, setStatusText);
      setStatusText("กำลังสร้างงานติดตามและปิดเคสชั่วคราว…");
      const res = await onCallField(
        {
          action: "closeWithFollowUp",
          ticketNo,
          workDone: workDone.trim(),
          remaining: remaining.trim(),
          followUpDate,
          ...(followUpAssignees.length ? { assignees: followUpAssignees } : {}),
          ...agPayload,
        },
        "ปิดเคสแบบรอติดตามและสร้างใบงานติดตามแล้ว"
      );
      if (res) onClose();
    } catch (e: any) {
      setFormError(e.message || "ปิดเคสรอติดตามไม่สำเร็จ");
    } finally {
      setSubmitting(false);
      setStatusText("");
    }
  };

  if (formMode === "reschedule") {
    return (
      <FormCard title="เลื่อนนัดหมาย" accent="blue" className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
          <FormField label="วันที่นัดใหม่ *">
            <PillInput
              type="date"
              value={resDate}
              disabled={isDisabled}
              onChange={(e) => setResDate(e.target.value)}
              className="w-full h-9 text-sm"
            />
          </FormField>
          <FormField label="เวลาเริ่ม *">
            <PillInput
              type="time"
              value={resTime}
              disabled={isDisabled}
              onChange={(e) => setResTime(e.target.value)}
              className="w-full h-9 text-sm"
            />
          </FormField>
          <FormField label="เวลาสิ้นสุด">
            <PillInput
              type="time"
              value={resEndTime}
              disabled={isDisabled}
              onChange={(e) => setResEndTime(e.target.value)}
              className="w-full h-9 text-sm"
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
          <FormField label="ฝ่ายที่ขอเลื่อน *">
            <PillSelect
              value={requestedBy}
              disabled={isDisabled}
              onChange={(e) => setRequestedBy(e.target.value as RescheduleRequester)}
              className="w-full h-9 text-sm"
            >
              {REQUESTER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </PillSelect>
          </FormField>
          <FormField label="เหตุผลที่เลื่อน *">
            <PillSelect
              value={reasonCode}
              disabled={isDisabled}
              onChange={(e) => setReasonCode(e.target.value as RescheduleReason)}
              className="w-full h-9 text-sm"
            >
              {RESCHEDULE_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </PillSelect>
          </FormField>
        </div>

        <FormField label={reasonCode === "OTHER" ? "ระบุเหตุผลที่เลื่อน *" : "รายละเอียดเหตุผลเพิ่มเติม"}>
          <PillTextarea
            value={reasonText}
            disabled={isDisabled}
            onChange={(e) => setReasonText(e.target.value)}
            rows={2}
            placeholder="รายละเอียดเพิ่มเติมเกี่ยวกับการเลื่อนนัด"
          />
        </FormField>

        <AgreementFields
          state={resAgreement}
          onChange={setResAgreement}
          disabled={isDisabled}
          onFileError={setFormError}
        />

        {formError && <p className="text-[12px] font-semibold text-danger">{formError}</p>}
        {statusText && (
          <p className="text-[12px] text-nexus-teal flex items-center gap-1.5">
            <Loader2 size={13} className="animate-spin shrink-0" />
            {statusText}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1 flex-wrap">
          <PillButton type="button" variant="ghost" className="h-9 text-xs" disabled={isDisabled} onClick={onClose}>
            ยกเลิก
          </PillButton>
          <PillButton
            type="button"
            variant="confirm"
            className="h-9 text-xs font-bold"
            disabled={isDisabled}
            onClick={submitReschedule}
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <CalendarClock size={14} />}
            ยืนยันเลื่อนนัด
          </PillButton>
        </div>
      </FormCard>
    );
  }

  if (formMode === "pauseSla") {
    return (
      <FormCard title="หยุดนับ SLA ชั่วคราว" accent="warning" className="space-y-3">
        <p className="text-[12px] text-white/60">
          เลือกเหตุผลที่สัญญายอมรับและแนบหลักฐานประกอบเพื่อหยุดนับเวลา SLA ตามสัญญาชั่วคราว
        </p>
        <FormField label="เหตุผลที่หยุดนับ SLA *">
          <PillSelect
            value={pauseReason}
            disabled={isDisabled}
            onChange={(e) => setPauseReason(e.target.value as RescheduleReason)}
            className="w-full h-9 text-sm"
          >
            {SLA_PAUSE_REASON_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </PillSelect>
        </FormField>

        <FormField label="แนบไฟล์หลักฐาน">
          <FileDropzone
            accept="image/*,application/pdf"
            multiple
            disabled={isDisabled}
            title="แนบรูปภาพหน้างาน ใบสั่งอะไหล่ หรือหลักฐานประกอบ"
            hint="รองรับ JPG, PNG, WebP และ PDF"
            buttonLabel="เลือกไฟล์หลักฐาน"
            onFiles={async (incoming) => {
              const out: PendingFile[] = [];
              for (const f of incoming) {
                try {
                  out.push(await prepareAttachment(f));
                } catch (e: any) {
                  setFormError(e.message || `เตรียมไฟล์ ${f.name} ไม่สำเร็จ`);
                }
              }
              if (out.length) setPauseFiles((prev) => [...prev, ...out]);
            }}
          />
          <PendingFilesList
            files={pauseFiles}
            disabled={isDisabled}
            onRemove={(idx) => setPauseFiles((prev) => prev.filter((_x, i) => i !== idx))}
          />
        </FormField>

        <FormField label="รายละเอียดหลักฐาน (จำเป็นหากไม่ได้แนบไฟล์)">
          <PillTextarea
            value={pauseNote}
            disabled={isDisabled}
            onChange={(e) => setPauseNote(e.target.value)}
            rows={2}
            placeholder="เช่น รออะไหล่ตามใบสั่งซื้อ PO-2026-0012 หรือ รอลูกค้าอนุมัติเปิดพื้นที่"
          />
        </FormField>

        {formError && <p className="text-[12px] font-semibold text-danger">{formError}</p>}
        {statusText && (
          <p className="text-[12px] text-nexus-teal flex items-center gap-1.5">
            <Loader2 size={13} className="animate-spin shrink-0" />
            {statusText}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1 flex-wrap">
          <PillButton type="button" variant="ghost" className="h-9 text-xs" disabled={isDisabled} onClick={onClose}>
            ยกเลิก
          </PillButton>
          <PillButton
            type="button"
            variant="warning"
            className="h-9 text-xs font-bold"
            disabled={isDisabled}
            onClick={submitPauseSla}
          >
            {submitting ? <Loader2 size={14} className="animate-spin" /> : <PauseCircle size={14} />}
            ยืนยันหยุดนับ SLA
          </PillButton>
        </div>
      </FormCard>
    );
  }

  // followUp
  return (
    <FormCard title="ปิดเคสรอติดตาม" accent="amber" className="space-y-3">
      <p className="text-[12px] text-white/60">
        ใช้เมื่อแก้ไขเบื้องต้นให้ใช้งานได้แล้ว และนัดกลับมาแก้ไขถาวรภายหลัง ระบบจะสร้างใบงานติดตามให้อัตโนมัติ
      </p>

      <FormField label="สิ่งที่ทำไปแล้ว *">
        <PillTextarea
          value={workDone}
          disabled={isDisabled}
          onChange={(e) => setWorkDone(e.target.value)}
          rows={2}
          placeholder="เช่น ติดตั้งอุปกรณ์สำรองให้ระบบกลับมาใช้งานได้ชั่วคราว"
        />
      </FormField>

      <FormField label="สิ่งที่ยังค้าง / ต้องกลับมาทำต่อ *">
        <PillTextarea
          value={remaining}
          disabled={isDisabled}
          onChange={(e) => setRemaining(e.target.value)}
          rows={2}
          placeholder="เช่น เปลี่ยนอะไหล่ชุดหลักและทดสอบระบบเต็มรูปแบบ"
        />
      </FormField>

      <FormField label="วันที่ตกลงกลับมาดำเนินการต่อ *">
        <PillInput
          type="date"
          value={followUpDate}
          disabled={isDisabled}
          onChange={(e) => setFollowUpDate(e.target.value)}
          className="w-full sm:w-[220px] h-9 text-sm"
        />
      </FormField>

      {people.length > 0 && (
        <FormField label="ผู้รับงานติดตาม (ไม่เลือก = มอบหมายให้ช่างเดิมของเคส)">
          <div className="flex flex-wrap gap-1.5">
            {people.map((p) => {
              const on = followUpAssignees.includes(p.uid);
              return (
                <PillButton
                  key={p.uid}
                  type="button"
                  variant={on ? "primary" : "glass"}
                  className={cn("h-8 text-xs", !on && "text-white/70")}
                  disabled={isDisabled}
                  onClick={() =>
                    setFollowUpAssignees((prev) => (on ? prev.filter((x) => x !== p.uid) : [...prev, p.uid]))
                  }
                >
                  {on && <Check size={12} />}
                  <span className="truncate max-w-[140px]">{p.name}</span>
                </PillButton>
              );
            })}
          </div>
        </FormField>
      )}

      <AgreementFields
        state={followUpAgreement}
        onChange={setFollowUpAgreement}
        disabled={isDisabled}
        onFileError={setFormError}
      />

      {formError && <p className="text-[12px] font-semibold text-danger">{formError}</p>}
      {statusText && (
        <p className="text-[12px] text-nexus-teal flex items-center gap-1.5">
          <Loader2 size={13} className="animate-spin shrink-0" />
          {statusText}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-1 flex-wrap">
        <PillButton type="button" variant="ghost" className="h-9 text-xs" disabled={isDisabled} onClick={onClose}>
          ยกเลิก
        </PillButton>
        <PillButton
          type="button"
          variant="warning"
          className="h-9 text-xs font-bold"
          disabled={isDisabled}
          onClick={submitFollowUp}
        >
          {submitting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
          ยืนยันปิดเคสรอติดตาม
        </PillButton>
      </div>
    </FormCard>
  );
}
