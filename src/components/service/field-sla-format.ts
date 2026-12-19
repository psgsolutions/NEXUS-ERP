"use client";

import { apiFetch } from "@/lib/api-client";
import {
  RESCHEDULE_REASONS,
  type Evidence,
  type EvidenceChannel,
  type RescheduleRequester,
  type SlaState,
  type SlaSummary,
  type TimeCorrection,
} from "@/lib/field-service";

export interface SlaBoardItem {
  ticketNo: string;
  status: string;
  priority: string;
  category: string;
  customerName: string;
  productName: string;
  symptom: string;
  reportedAt: string;
  sla?: SlaSummary;
  rescheduleCount: number;
  manyReschedules: boolean;
  pendingReviewCount: number;
  assigneeNames: string[];
  scheduledDate: string;
}

export interface ReviewQueueItem {
  target: "appointment" | "correction";
  id: string;
  by: string;
  byName: string;
  at: string;
  from?: string;
  to: string;
  reasonCode?: string;
  reasonText?: string;
  requestedBy?: string;
  field?: TimeCorrection["field"];
  evidence?: Evidence[] | string[];
  ticketNo: string;
  customerName: string;
  productName: string;
  rescheduleCount: number;
  sla?: SlaSummary;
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

export const REQUESTER_LABEL: Record<RescheduleRequester, string> = {
  CUSTOMER: "ลูกค้าขอเลื่อน",
  COMPANY: "บริษัทขอเลื่อน",
  FORCE_MAJEURE: "เหตุสุดวิสัย",
};

export const EVIDENCE_CHANNEL_LABEL: Record<EvidenceChannel, string> = {
  IN_PERSON: "พูดคุยหน้างาน",
  PHONE: "โทรศัพท์",
  LINE: "LINE",
  EMAIL: "อีเมล",
  OTHER: "ช่องทางอื่น",
};

export const CORRECTION_FIELD_LABEL: Record<TimeCorrection["field"], string> = {
  checkInAt: "เวลาเช็กอินหน้างาน",
  checkOutAt: "เวลาเช็กเอาต์หน้างาน",
};

export function rescheduleReasonLabel(code?: string | null): string {
  if (!code) return "";
  return RESCHEDULE_REASONS.find((r) => r.value === code)?.label || code;
}

export function formatSlaDateTime(iso: string | undefined | null, locale: string, timezone: string): string {
  if (!iso) return "-";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "-";
  return new Intl.DateTimeFormat(locale || "th-TH", {
    timeZone: timezone || "Asia/Bangkok",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(ms));
}

export function formatSlaDate(value: string | undefined | null, locale: string, timezone: string): string {
  if (!value) return "-";
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return value;
  return new Intl.DateTimeFormat(locale || "th-TH", {
    timeZone: timezone || "Asia/Bangkok",
    dateStyle: "short",
  }).format(new Date(ms));
}

export async function fetchServiceAttachment(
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
