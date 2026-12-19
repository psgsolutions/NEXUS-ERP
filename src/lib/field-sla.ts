import { FIELD_SERVICE_DEFAULTS, REPORT_LEVELS, type Appointment, type FieldServiceSettings, type RescheduleReason, type SlaSegment, type SlaState, type SlaSummary } from "./field-service";
import { SLA_HOURS, type TicketPriority } from "./service-tickets";
import { startOfDayMs, dateKeyIn } from "./datetime";

/**
 * ตรรกะนัดหมายและนาฬิกา SLA ของงานหน้างาน (ไม่แตะฐานข้อมูล) — server เป็นผู้เรียก หน้าจอแสดงผลที่ได้เท่านั้น
 *
 * SLA มีสองชุด ระยะเวลาเท่ากันตามความเร่งด่วน (SLA_HOURS) ต่างกันที่จุดเริ่มนับ
 *  - ตามสัญญา: นับจากนัดล่าสุดที่ลูกค้ายืนยัน หรือนัดแบบภายในที่หัวหน้ารับรองหลักฐานแล้ว (ยังไม่มี = นับจากเวลารับแจ้ง)
 *              หักช่วงหยุดนับที่มีหลักฐาน
 *  - ภายใน: นับจากนัดแรกเสมอ ไม่หักช่วงหยุด (ยังไม่มีนัด = นับจากเวลารับแจ้ง)
 *
 * ใบแจ้งเก็บ `slaClock` (จุดเริ่มนับและช่วงหยุด) จึงคิด SLA จากใบแจ้งใบเดียวได้ กระดาน SLA ไม่ต้องอ่าน subcollection ทุกใบ
 */

const HOUR = 3_600_000;

export interface SlaClock {
  contractFrom: string;
  internalFrom: string;
  /** ช่วงหยุดนับที่มีหลักฐาน · ไม่มี to = กำลังหยุดอยู่ */
  pauses: { from: string; to?: string }[];
}

/** เหตุหยุดนับที่สัญญายอมรับ (ภาคผนวก ก ข้อ 3) · ช่างไม่ว่างหรือเหตุอื่นเป็นเรื่องของบริษัท ไม่หยุดนับ */
export const SLA_PAUSE_REASONS: readonly RescheduleReason[] = ["NO_ACCESS", "CUSTOMER_UNAVAILABLE", "WAITING_PARTS", "WAITING_CUSTOMER_INFO", "WEATHER_FORCE_MAJEURE"];

/** นัดนี้มีผลต่อ SLA ตามสัญญาหรือไม่: ลูกค้ายืนยันแล้ว หรือหัวหน้ารับรองหลักฐานแล้ว */
export const isAgreedAppointment = (a: Pick<Appointment, "status" | "confirmation" | "review">): boolean =>
  a.status !== "CANCELLED" && (!!a.confirmation?.at || a.review?.result === "ACCEPTED");

export function buildSlaClock(reportedAt: string, appointments: Appointment[], segments: SlaSegment[]): SlaClock {
  const list = appointments.filter((a) => a.status !== "CANCELLED").sort((a, b) => a.seq - b.seq);
  const agreed = list.filter(isAgreedAppointment);
  return {
    contractFrom: agreed[agreed.length - 1]?.plannedStart || reportedAt,
    internalFrom: list[0]?.plannedStart || reportedAt,
    pauses: segments
      .filter((s) => s.kind === "PAUSED" && (s.evidence || []).length > 0)
      .sort((a, b) => Date.parse(a.from) - Date.parse(b.from))
      .map((s) => ({ from: s.from, ...(s.to ? { to: s.to } : {}) })),
  };
}

/** กำหนดเสร็จหลังเลื่อนตามช่วงหยุด · หยุดหลังเลยกำหนดแล้วไม่ช่วยให้กลับมาทัน และช่วงที่ซ้อนกันไม่นับซ้ำ */
function dueWithPauses(base: number, duration: number, pauses: SlaClock["pauses"], at: number) {
  let due = base + duration, paused = 0, cursor = base, pausedNow = false;
  for (const p of pauses) {
    const from = Math.max(Date.parse(p.from), cursor);
    const to = Math.min(p.to ? Date.parse(p.to) : at, at);
    if (from >= due) break;
    if (!p.to && Date.parse(p.from) <= at) pausedNow = true;
    if (to <= from) continue;
    due += to - from; paused += to - from; cursor = to;
  }
  return { due, paused, pausedNow };
}

const iso = (ms: number) => new Date(ms).toISOString();

export interface SlaTicket {
  status: string;
  priority?: string;
  /** เวลารับแจ้ง (ISO) */
  reportedAt: string;
  /** เวลาที่แก้เสร็จ (ISO) ใช้เฉพาะสถานะ RESOLVED/CLOSED */
  finishedAt?: string;
  slaClock?: SlaClock | null;
}

/** ผล SLA ณ เวลา now · ยกเลิกแล้วหรือไม่มีเวลารับแจ้ง = ไม่มี SLA · ปิดแบบรอติดตามยังนับต่อจนแก้เสร็จ */
export function computeSla(t: SlaTicket, now: number = Date.now(), warnPercents: number[] = FIELD_SERVICE_DEFAULTS.slaWarnPercents): SlaSummary | undefined {
  if (t.status === "CANCELLED" || !Number.isFinite(Date.parse(t.reportedAt))) return undefined;
  const clock = t.slaClock || { contractFrom: t.reportedAt, internalFrom: t.reportedAt, pauses: [] };
  const duration = (SLA_HOURS[t.priority as TicketPriority] ?? SLA_HOURS.NORMAL) * HOUR;
  const finishedMs = ["RESOLVED", "CLOSED"].includes(t.status) ? Date.parse(t.finishedAt || "") : NaN;
  const finished = ["RESOLVED", "CLOSED"].includes(t.status);
  // ใบเก่าที่ปิดแล้วแต่ไม่ได้เก็บเวลาเสร็จ: บอกไม่ได้ว่าทันหรือไม่ จึงไม่แสดงผล
  if (finished && !Number.isFinite(finishedMs)) return undefined;
  const at = finished ? finishedMs : now;
  const warnAt = warnPercents.length ? Math.max(...warnPercents) : 100;

  const base = Date.parse(clock.contractFrom);
  const c = dueWithPauses(base, duration, clock.pauses, at);
  const internalBase = Date.parse(clock.internalFrom);
  const internalDue = internalBase + duration;
  const percent = (from: number, paused: number) => Math.min(100, Math.max(0, Math.floor(((at - from - paused) / duration) * 100)));
  const used = percent(base, c.paused);
  const state = (due: number, usedPct: number, paused: boolean): SlaState =>
    finished ? (at <= due ? "MET" : "BREACHED") : at > due ? "BREACHED" : paused ? "PAUSED" : usedPct >= warnAt ? "AT_RISK" : "ON_TRACK";
  return {
    contractDueAt: iso(c.due),
    internalDueAt: iso(internalDue),
    contractState: state(c.due, used, c.pausedNow),
    internalState: state(internalDue, percent(internalBase, 0), false),
    usedPercent: used,
  };
}

/** ลำดับบนกระดาน: เกินกำหนดก่อน แล้วเรียงตามกำหนดที่ใกล้ที่สุด · หยุดนับอยู่ท้าย */
export function compareSla(a: SlaSummary | undefined, b: SlaSummary | undefined): number {
  const rank = (s?: SlaSummary) => (!s ? 3 : s.contractState === "BREACHED" ? 0 : s.contractState === "PAUSED" ? 2 : 1);
  return rank(a) - rank(b) || String(a?.contractDueAt || "").localeCompare(String(b?.contractDueAt || ""));
}

/** กลุ่มของงานในหน้า "งานวันนี้" ของช่าง ตามเขตเวลาบริษัท */
export type TodayBucket = "OVERDUE" | "TODAY" | "UPCOMING" | "UNSCHEDULED";
export function todayBucket(scheduledDate: string | undefined, sla: SlaSummary | undefined, now: number, tz: string): TodayBucket {
  const today = dateKeyIn(now, tz);
  if (sla?.contractState === "BREACHED" || (scheduledDate && scheduledDate < today)) return "OVERDUE";
  if (!scheduledDate) return "UNSCHEDULED";
  return scheduledDate === today ? "TODAY" : "UPCOMING";
}

/** เวลานัดจากวันที่และเวลาในใบงาน (ตามเขตเวลาบริษัท) · ไม่ระบุเวลา = ต้นวัน · วันที่ไม่ถูกต้อง = "" */
export function plannedStartIso(date: string | undefined, time: string | undefined, tz: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? startOfDayMs(date!, tz) : NaN;
  if (!Number.isFinite(day)) return "";
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || "");
  return iso(day + (m ? Number(m[1]) * HOUR + Number(m[2]) * 60_000 : 0));
}

/** ค่าที่ใช้จริงจาก companies/{id}.settings.fieldService · ช่องว่างหรือผิดรูปแบบใช้ค่าเริ่มต้น */
export function resolveFieldServiceSettings(raw: unknown): FieldServiceSettings {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = FIELD_SERVICE_DEFAULTS;
  const int = (v: unknown, fallback: number, max: number) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= max ? (v as number) : fallback);
  const list = (v: unknown, fallback: number[], max: number) =>
    Array.isArray(v) && v.length > 0 && v.length <= 5 && v.every((n) => Number.isInteger(n) && n >= 1 && n <= max) ? [...(v as number[])] : [...fallback];
  return {
    rescheduleAlertCount: int(s.rescheduleAlertCount, d.rescheduleAlertCount, 99),
    reviewWithinHours: int(s.reviewWithinHours, d.reviewWithinHours, 240),
    reviewEscalateHours: int(s.reviewEscalateHours, d.reviewEscalateHours, 240),
    slaWarnPercents: list(s.slaWarnPercents, d.slaWarnPercents, 100).sort((a, b) => a - b),
    appointmentLeadMinutes: list(s.appointmentLeadMinutes, d.appointmentLeadMinutes, 20160).sort((a, b) => b - a),
    unassignedAlertMinutes: int(s.unassignedAlertMinutes, d.unassignedAlertMinutes, 1440),
    lateCheckInMinutes: int(s.lateCheckInMinutes, d.lateCheckInMinutes, 1440),
    dailyDigestTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s.dailyDigestTime ?? "")) ? String(s.dailyDigestTime) : d.dailyDigestTime,
    followUpEscalateDays: int(s.followUpEscalateDays, d.followUpEscalateDays, 365),
    defaultReportLevel: REPORT_LEVELS.some((r) => r.value === s.defaultReportLevel) ? (s.defaultReportLevel as FieldServiceSettings["defaultReportLevel"]) : d.defaultReportLevel,
  };
}
