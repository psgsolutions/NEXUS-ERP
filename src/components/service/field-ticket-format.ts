"use client";

import { apiFetch } from "@/lib/api-client";
import { ATTACHMENT_MAX, type PendingFile } from "@/lib/attachments";
import { prepareMark } from "@/components/settings/signature-tools";
import {
  RESCHEDULE_REASONS,
  type Appointment,
  type AppointmentMode,
  type AppointmentStatus,
  type ConfirmMethod,
  type EvidenceChannel,
  type InternalNote,
  type InternalNoteKind,
  type RescheduleReason,
  type RescheduleRequester,
  type ReviewResult,
  type SlaSegment,
  type SlaState,
  type SlaSummary,
  type Visit,
} from "@/lib/field-service";
import { SLA_PAUSE_REASONS } from "@/lib/field-sla";

export interface FieldTicketDetailResponse {
  ticket: Record<string, any> & {
    ticketNo: string;
    status: string;
    reportLevel?: string;
    sla?: SlaSummary;
    rescheduleCount?: number;
    pendingReviewCount?: number;
    followUpJobNo?: string;
    followUp?: { workDone: string; remaining: string; dueDate: string };
    createdAt?: string;
    updatedAt?: string;
    resolvedAt?: string;
    closedAt?: string;
  };
  appointments: Appointment[];
  visits: Visit[];
  slaSegments: SlaSegment[];
  internal: (InternalNote & { byName?: string })[];
  jobs: any[];
  canReview: boolean;
}

export const SLA_STATE_UI: Record<
  SlaState,
  { label: string; badge: "active" | "inactive" | "pending" | "warning" | "danger"; textClass: string; barClass: string }
> = {
  ON_TRACK: { label: "ตามกำหนด", badge: "active", textClass: "text-nexus-teal", barClass: "bg-nexus-teal" },
  AT_RISK: { label: "ใกล้ครบกำหนด", badge: "warning", textClass: "text-warning", barClass: "bg-warning" },
  BREACHED: { label: "เกินกำหนด", badge: "danger", textClass: "text-danger", barClass: "bg-danger" },
  MET: { label: "ทันกำหนด", badge: "active", textClass: "text-emerald-400", barClass: "bg-emerald-400" },
  PAUSED: { label: "หยุดนับชั่วคราว", badge: "pending", textClass: "text-warning", barClass: "bg-warning" },
};

export const APPOINTMENT_STATUS_UI: Record<
  AppointmentStatus,
  { label: string; badge: "active" | "inactive" | "pending" | "warning" | "danger" }
> = {
  ACTIVE: { label: "นัดปัจจุบัน", badge: "active" },
  SUPERSEDED: { label: "ถูกเลื่อนแล้ว", badge: "inactive" },
  CANCELLED: { label: "ยกเลิก", badge: "danger" },
};

export const APPOINTMENT_MODE_LABEL: Record<AppointmentMode, string> = {
  CONFIRMED: "ลูกค้ายืนยัน",
  INTERNAL: "บันทึกภายใน",
};

export const REQUESTER_OPTIONS: readonly { value: RescheduleRequester; label: string }[] = [
  { value: "CUSTOMER", label: "ลูกค้าขอเลื่อน" },
  { value: "COMPANY", label: "บริษัทขอเลื่อน" },
  { value: "FORCE_MAJEURE", label: "เหตุสุดวิสัย" },
];

export const REQUESTER_LABEL: Record<RescheduleRequester, string> = {
  CUSTOMER: "ลูกค้าขอเลื่อน",
  COMPANY: "บริษัทขอเลื่อน",
  FORCE_MAJEURE: "เหตุสุดวิสัย",
};

export const CONFIRM_METHOD_LABEL: Record<ConfirmMethod, string> = {
  SIGNATURE: "ลายเซ็นลูกค้าบนหน้าจอ",
  APP_TAP: "ยืนยันผ่านแอป",
  LINK: "ยืนยันผ่านลิงก์",
  EMAIL: "อีเมลยืนยัน",
  DOCUMENT: "เอกสารยืนยัน",
};

export const EVIDENCE_CHANNEL_OPTIONS: readonly { value: EvidenceChannel; label: string }[] = [
  { value: "PHONE", label: "โทรศัพท์" },
  { value: "LINE", label: "LINE" },
  { value: "IN_PERSON", label: "พูดคุยหน้างาน" },
  { value: "EMAIL", label: "อีเมล" },
  { value: "OTHER", label: "ช่องทางอื่น" },
];

export const EVIDENCE_CHANNEL_LABEL: Record<EvidenceChannel, string> = {
  IN_PERSON: "พูดคุยหน้างาน",
  PHONE: "โทรศัพท์",
  LINE: "LINE",
  EMAIL: "อีเมล",
  OTHER: "ช่องทางอื่น",
};

export const REVIEW_RESULT_UI: Record<
  ReviewResult,
  { label: string; badge: "active" | "inactive" | "pending" | "warning" | "danger" }
> = {
  PENDING: { label: "รอหัวหน้าตรวจ", badge: "warning" },
  ACCEPTED: { label: "หัวหน้ารับรองแล้ว", badge: "active" },
  REJECTED: { label: "ถูกตีกลับ", badge: "danger" },
};

export const INTERNAL_NOTE_OPTIONS: readonly { value: InternalNoteKind; label: string; supervisorOnly?: boolean }[] = [
  { value: "NOTE", label: "หมายเหตุทั่วไป" },
  { value: "ATTEMPT", label: "บันทึกการติดต่อ/เข้าหน้างาน" },
  { value: "COST", label: "ต้นทุน/ค่าใช้จ่ายภายใน" },
  { value: "EVALUATION", label: "ประเมินหน้างาน", supervisorOnly: true },
];

export const INTERNAL_NOTE_LABEL: Record<InternalNoteKind, string> = {
  NOTE: "หมายเหตุทั่วไป",
  ATTEMPT: "การติดต่อ/เข้าหน้างาน",
  COST: "ต้นทุน/ค่าใช้จ่าย",
  EVALUATION: "ประเมินหน้างาน",
};

export const SLA_PAUSE_REASON_OPTIONS: readonly { value: RescheduleReason; label: string }[] =
  RESCHEDULE_REASONS.filter((r) => SLA_PAUSE_REASONS.includes(r.value));

export function rescheduleReasonLabel(code?: string | null): string {
  if (!code) return "-";
  return RESCHEDULE_REASONS.find((r) => r.value === code)?.label || code;
}

export function formatFieldDateTime(iso: string | undefined | null, locale: string, timezone: string): string {
  if (!iso) return "-";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "-";
  return new Intl.DateTimeFormat(locale || "th-TH", {
    timeZone: timezone || "Asia/Bangkok",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(ms));
}

export function formatFieldDate(value: string | undefined | null, locale: string, timezone: string): string {
  if (!value) return "-";
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return value;
  return new Intl.DateTimeFormat(locale || "th-TH", {
    timeZone: timezone || "Asia/Bangkok",
    dateStyle: "medium",
  }).format(new Date(ms));
}

/** ตรวจว่าข้อความหลักฐานเป็นรหัสไฟล์แนบใน /api/attachments หรือไม่ */
export function isAttachmentId(value: string): boolean {
  return /^[A-Za-z0-9]{15,60}$/.test(value.trim());
}

/** อัปโหลดไฟล์แนบของใบแจ้งซ่อมผ่าน /api/attachments แล้วคืนรหัสไฟล์ */
export async function uploadTicketAttachment(
  companyId: string,
  ticketNo: string,
  file: PendingFile
): Promise<string> {
  const res = await apiFetch("/api/attachments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      companyId,
      action: "upload",
      ownerType: "service_ticket",
      ownerId: ticketNo,
      file: { name: file.name, mime: file.mime, data: file.data },
    }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success || !d.id) {
    throw new Error(`${file.name}: ${d.error || "อัปโหลดไฟล์ไม่สำเร็จ"}`);
  }
  return String(d.id);
}

/** เตรียมและอัปโหลดลายเซ็นลูกค้าจาก SignPad ผ่าน /api/attachments แล้วคืนรหัสไฟล์ */
export async function uploadTicketSignature(
  companyId: string,
  ticketNo: string,
  rawDataUrl: string
): Promise<string> {
  const trimmed = await prepareMark(rawDataUrl, ATTACHMENT_MAX, 600, false);
  const res = await apiFetch("/api/attachments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      companyId,
      action: "upload",
      ownerType: "service_ticket",
      ownerId: ticketNo,
      file: { name: `signature-${ticketNo}.png`, mime: "image/png", data: trimmed },
    }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success || !d.id) {
    throw new Error(d.error || "อัปโหลดลายเซ็นไม่สำเร็จ");
  }
  return String(d.id);
}

/** ดึงไฟล์แนบของใบแจ้งซ่อมตามรหัสผ่าน /api/attachments */
export async function fetchTicketAttachment(
  companyId: string,
  id: string
): Promise<{ id: string; name: string; mime: string; data: string }> {
  const res = await apiFetch("/api/attachments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ companyId, action: "get", id }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success || !d.file) {
    throw new Error(d.error || "เปิดไฟล์หลักฐานไม่สำเร็จ");
  }
  return d.file;
}
