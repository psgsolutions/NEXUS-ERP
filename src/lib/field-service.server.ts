import * as admin from "firebase-admin";
import { adminDb } from "./firebase-admin";
import { ApiAuthError, type ApiUser } from "./api-auth";
import { ASSIGNABLE_ROLES, canAny } from "./permissions";
import { canDispatchJobs, JOB_TYPES, OPEN_JOB_STATUSES, type Job } from "./jobs";
import { jobTypeForCategory, OPEN_TICKET_STATUSES } from "./service-tickets";
import { resolveCompanySettings } from "./company-settings";
import { dateKeyIn, timeIn, toMillis, todayIn } from "./datetime";
import { notifyInTx } from "./notifications.server";
import { prepareSequence } from "./sequence-server";
import { buildSlaClock, compareSla, computeSla, plannedStartIso, resolveFieldServiceSettings, SLA_PAUSE_REASONS, todayBucket, type SlaClock } from "./field-sla";
import {
  RESCHEDULE_REASONS, TICKET_STATUS_CLOSED_FOLLOWUP, VISIT_OUTCOMES,
  type Appointment, type AppointmentMode, type ConfirmMethod, type Evidence, type EvidenceChannel, type FieldServiceSettings,
  type InternalNoteKind, type RescheduleReason, type RescheduleRequester, type SlaSegment, type TimeCorrection, type Visit, type VisitOutcome,
} from "./field-service";

/**
 * [SERVER-ONLY] งานหน้างาน: นัดหมาย นาฬิกา SLA คิวตรวจ และปิดแบบมีงานติดตาม (เรียกจาก /api/field)
 * - นัดทุกครั้งเป็นแถวใหม่ ไม่เขียนทับ · เวลาบันทึกมาจาก server
 * - จุดเริ่มนับ SLA เก็บที่ใบแจ้ง (slaClock) และสร้างใหม่จากนัด/ช่วงหยุดทุกครั้งที่เปลี่ยน
 * - รายการรอตรวจเก็บที่ใบแจ้ง (pendingReviews) คิวของหัวหน้าจึงอ่านเฉพาะใบที่มีรายการรอ
 */

type Tx = FirebaseFirestore.Transaction;
type Ref = FirebaseFirestore.DocumentReference;
type Data = FirebaseFirestore.DocumentData;
const FV = admin.firestore.FieldValue;

const str = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const bad = (message: string, status = 400) => new ApiAuthError(status, message);
/** ตัดช่อง undefined ออก (Firestore ไม่รับ) */
const clean = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o));
const hist = (u: ApiUser, action: string, note = "") => ({ at: new Date().toISOString(), by: u.uid, byName: u.email || u.uid, action, ...(note ? { note } : {}) });
const isoOf = (v: unknown) => { const ms = toMillis(v); return Number.isFinite(ms) ? new Date(ms).toISOString() : ""; };

/** สถานะที่ยังเลื่อนนัดและนับ SLA อยู่ */
const ACTIVE_STATUSES: string[] = [...OPEN_TICKET_STATUSES, TICKET_STATUS_CLOSED_FOLLOWUP];
export const canSupervise = (roles: string[]) => canAny(roles, ["service:supervise", "projects:approve"]);
const supervisorRoles = () => ["SUPERADMIN", ...ASSIGNABLE_ROLES.map((r) => r.value).filter((r) => canSupervise([r]))];

export interface PendingReview {
  target: "appointment" | "correction";
  id: string;
  by: string;
  byName: string;
  at: string;
  /** เวลาเดิม → เวลาใหม่ (ISO) */
  from?: string;
  to: string;
  reasonCode?: string;
  reasonText?: string;
  requestedBy?: string;
  /** คำขอแก้เวลา: ช่องที่ขอแก้ (evidence เป็น id ไฟล์แนบ) */
  field?: TimeCorrection["field"];
  evidence?: Evidence[] | string[];
}

// ───────────── SLA จากใบแจ้ง ─────────────

/** SLA ของใบแจ้งจากเอกสารใบเดียว (ใบเก่าที่ไม่มี slaClock นับจากเวลารับแจ้ง) */
export const ticketSla = (t: Data, settings?: FieldServiceSettings, now = Date.now()) => computeSla({
  status: String(t.status || ""), priority: t.priority, reportedAt: isoOf(t.createdAt),
  finishedAt: isoOf(t.resolvedAt) || isoOf(t.closedAt), slaClock: (t.slaClock as SlaClock) || null,
}, now, settings?.slaWarnPercents);

/** นัดแรกจากวันเวลาที่ผู้จ่ายงานกำหนด (ยังไม่ใช่การเลื่อน และยังไม่ถือว่าลูกค้ายืนยัน) */
export function initialAppointment(companyId: string, t: Data, s: { scheduledDate?: unknown; scheduledTime?: unknown }, tz: string, uid: string) {
  const plannedStart = plannedStartIso(str(s.scheduledDate, 10), str(s.scheduledTime, 5), tz);
  if (!plannedStart) return null;
  const now = new Date().toISOString();
  const appointment = { id: "A1", seq: 1, companyId, plannedStart, mode: "INTERNAL" as const, requestedBy: "COMPANY" as const, status: "ACTIVE" as const, createdBy: uid, createdAt: now, updatedBy: uid, isDeleted: false };
  return { appointment, slaClock: buildSlaClock(isoOf(t.createdAt) || now, [appointment], []) };
}

// ───────────── บริบทและสิทธิ์ ─────────────

export interface FieldCtx { companyId: string; user: ApiUser; tz: string; settings: FieldServiceSettings }

export async function fieldContext(companyId: string, user: ApiUser): Promise<FieldCtx> {
  const company = (await adminDb.doc(`companies/${companyId}`).get()).data();
  return { companyId, user, tz: resolveCompanySettings(company).timezone, settings: resolveFieldServiceSettings(company?.settings?.fieldService) };
}

const ticketsCol = (c: FieldCtx) => adminDb.collection(`companies/${c.companyId}/service_tickets`);
const jobsCol = (c: FieldCtx) => adminDb.collection(`companies/${c.companyId}/jobs`);
function ticketRef(c: FieldCtx, raw: unknown): Ref {
  const no = str(raw, 60);
  if (!no || no.includes("/")) throw bad("ไม่พบใบแจ้ง");
  return ticketsCol(c).doc(no);
}

/** อ่านใบแจ้งกับงานที่ผูกไว้ แล้วตรวจสิทธิ์: ช่างเข้าถึงเฉพาะเคสที่มีงานของตัวเอง */
async function openTicket(c: FieldCtx, ref: Ref, mode: "read" | "write", tx?: Tx) {
  const query = jobsCol(c).where("links.ticketId", "==", ref.id);
  const [snap, jobs] = await (tx ? Promise.all([tx.get(ref), tx.get(query)]) : Promise.all([ref.get(), query.get()]));
  const roles = c.user.roles;
  const assigned = jobs.docs.some((d) => (d.data().assignees || []).includes(c.user.uid));
  const staff = canSupervise(roles) || (mode === "read" ? canAny(roles, ["sales:view", "projects:view", "inventory:view"]) : canDispatchJobs(roles));
  // ไม่มีสิทธิ์: ตอบเหมือนกันไม่ว่าใบแจ้งจะมีอยู่หรือไม่
  if (!staff && !assigned) throw bad("เคสนี้ไม่ได้มอบหมายให้คุณ", 403);
  if (!snap.exists || snap.data()!.isDeleted) throw bad("ไม่พบใบแจ้ง", 404);
  return { ticket: snap.data()!, jobs: jobs.docs };
}

// ───────────── ตรวจข้อมูลที่ส่งมา ─────────────

const CHANNELS: EvidenceChannel[] = ["IN_PERSON", "PHONE", "LINE", "EMAIL", "OTHER"];
const REQUESTERS: RescheduleRequester[] = ["CUSTOMER", "COMPANY", "FORCE_MAJEURE"];
/** วิธียืนยันที่พนักงานบันทึกได้ · APP_TAP และ LINK เกิดจากลูกค้ากดเองเท่านั้น */
const STAFF_CONFIRM: ConfirmMethod[] = ["SIGNATURE", "EMAIL", "DOCUMENT"];
const fileIds = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => str(x, 60)).filter((x) => /^[A-Za-z0-9]{1,60}$/.test(x)).slice(0, 10);

/** ไฟล์หลักฐานต้องเป็นไฟล์แนบของใบแจ้งนี้จริง (/api/attachments ownerType service_ticket) */
async function assertFiles(c: FieldCtx, ticketNo: string, ids: string[]) {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return;
  const snaps = await adminDb.getAll(...unique.map((id) => adminDb.doc(`companies/${c.companyId}/attachments/${id}`)), { fieldMask: ["ownerType", "ownerId"] });
  if (snaps.some((s) => !s.exists || s.get("ownerType") !== "service_ticket" || s.get("ownerId") !== ticketNo)) throw bad("ไม่พบไฟล์หลักฐานของใบแจ้งนี้ กรุณาแนบใหม่");
}

async function agreementOf(c: FieldCtx, ticketNo: string, body: any, requireConfirmation: boolean) {
  const mode = body.mode as AppointmentMode;
  if (mode !== "CONFIRMED" && mode !== "INTERNAL") throw bad("กรุณาเลือกแบบที่ลูกค้ายืนยัน หรือแบบบันทึกภายใน");
  const evidence: Evidence[] = (Array.isArray(body.evidence) ? body.evidence : []).slice(0, 10).map((e: any) => clean({
    channel: CHANNELS.includes(e?.channel) ? e.channel : undefined, contactName: str(e?.contactName, 120),
    contactRole: str(e?.contactRole, 120) || undefined, note: str(e?.note, 1000) || undefined, files: fileIds(e?.files),
  }));
  if (evidence.some((e) => !e.channel || !e.contactName)) throw bad("หลักฐานต้องมีชื่อผู้ที่ตกลงและช่องทาง");
  if (mode === "INTERNAL" && !evidence.length) throw bad("แบบบันทึกภายในต้องมีหลักฐานอย่างน้อยหนึ่งอย่าง");
  const files = evidence.flatMap((e) => e.files || []);
  let confirmation: Appointment["confirmation"];
  if (mode === "CONFIRMED" && body.confirmation) {
    const by = str(body.confirmation.by, 120), method = body.confirmation.method as ConfirmMethod;
    const signaturePath = fileIds([body.confirmation.signaturePath])[0];
    if (!by) throw bad("กรุณาระบุชื่อผู้ยืนยัน");
    if (!STAFF_CONFIRM.includes(method)) throw bad("วิธียืนยันไม่ถูกต้อง");
    if (method === "SIGNATURE" && !signaturePath) throw bad("กรุณาให้ลูกค้าเซ็นยืนยัน");
    if (method !== "SIGNATURE" && !files.length) throw bad("กรุณาแนบอีเมลหรือเอกสารที่ลูกค้ายืนยัน");
    confirmation = clean({ by, method, at: new Date().toISOString(), signaturePath });
    if (signaturePath) files.push(signaturePath);
  }
  if (requireConfirmation && mode === "CONFIRMED" && !confirmation) throw bad("กรุณาให้ลูกค้าเซ็นยืนยัน หรือใช้แบบบันทึกภายใน");
  await assertFiles(c, ticketNo, files);
  return { mode, evidence, confirmation };
}
type Agreement = Awaited<ReturnType<typeof agreementOf>>;

// ───────────── นัดหมาย ─────────────

async function readClockRows(tx: Tx, ref: Ref) {
  const [a, s] = await Promise.all([tx.get(ref.collection("appointments")), tx.get(ref.collection("sla_segments"))]);
  return { appointments: a.docs.map((d) => d.data() as Appointment), segments: s.docs.map((d) => d.data() as SlaSegment) };
}

/** เพิ่มนัดใหม่ต่อท้าย (นัดเดิมเป็น SUPERSEDED) แล้วคืนค่าที่ต้องอัปเดตในใบแจ้ง · ต้องอ่านข้อมูลครบก่อนเรียก */
function appendAppointment(tx: Tx, c: FieldCtx, ref: Ref, t: Data, jobs: Data[], rows: Awaited<ReturnType<typeof readClockRows>>,
  next: Agreement & { plannedStart: string; plannedEnd?: string; requestedBy: RescheduleRequester; reasonCode?: RescheduleReason; reasonText?: string }) {
  const now = new Date().toISOString(), uid = c.user.uid;
  const col = ref.collection("appointments");
  let list = [...rows.appointments].sort((a, b) => a.seq - b.seq);
  // เคสเดิมที่นัดไว้ในใบงานก่อนมีระบบนี้: บันทึกนัดนั้นเป็นนัดแรก ประวัติจะได้ครบ
  if (!list.length) {
    const job = jobs.find((j) => OPEN_JOB_STATUSES.includes(j.status) && j.scheduledDate);
    const first = job && initialAppointment(c.companyId, t, job, c.tz, String(job.createdBy || uid));
    if (first) { list = [{ ...first.appointment, status: "SUPERSEDED" }]; tx.create(col.doc("A1"), list[0]); }
  }
  const prev = list[list.length - 1];
  if (prev?.status === "ACTIVE") {
    tx.update(col.doc(prev.id), { status: "SUPERSEDED", updatedBy: uid });
    list[list.length - 1] = { ...prev, status: "SUPERSEDED" };
  }
  const seq = (prev?.seq || 0) + 1;
  const appointment: Appointment = clean({
    ...next, id: `A${seq}`, seq, previousId: prev?.id,
    ...(next.mode === "INTERNAL" ? { review: { result: "PENDING" as const } } : {}),
    status: "ACTIVE" as const, createdBy: uid, createdAt: now,
  });
  tx.create(col.doc(appointment.id), { ...appointment, companyId: c.companyId, updatedBy: uid, isDeleted: false });
  const pending: PendingReview[] = !appointment.review ? [] : [clean({
    target: "appointment" as const, id: appointment.id, by: uid, byName: c.user.email || uid, at: now,
    from: prev?.plannedStart, to: next.plannedStart, reasonCode: next.reasonCode, reasonText: next.reasonText, requestedBy: next.requestedBy, evidence: next.evidence,
  })];
  return { appointment, previous: prev, pending, slaClock: buildSlaClock(isoOf(t.createdAt) || now, [...list, appointment], rows.segments) };
}

const pendingPatch = (list: PendingReview[]) => ({ pendingReviews: list, pendingReviewCount: list.length });
/** slaDueAt เป็นช่องเดิมที่หน้างานบริการใช้ ให้ตรงกับกำหนดตามสัญญาเสมอ */
function clockPatch(c: FieldCtx, t: Data, slaClock: SlaClock) {
  const due = ticketSla({ ...t, slaClock }, c.settings)?.contractDueAt;
  return { slaClock, ...(due ? { slaDueAt: due } : {}), updatedAt: FV.serverTimestamp(), updatedBy: c.user.uid };
}
const notifySupervisors = (tx: Tx, c: FieldCtx, ticketNo: string, title: string, message: string) =>
  notifyInTx(tx, c.companyId, { type: "SERVICE_REVIEW", title, message, link: "/support", targetRoles: supervisorRoles(), documentNo: ticketNo }, c.user.uid);

export async function reschedule(c: FieldCtx, body: any) {
  const ref = ticketRef(c, body.ticketNo);
  const plannedMs = Date.parse(str(body.plannedStart, 40)), endMs = Date.parse(str(body.plannedEnd, 40));
  if (!Number.isFinite(plannedMs) || plannedMs <= Date.now()) throw bad("เวลานัดใหม่ต้องเป็นเวลาในอนาคต");
  if (body.plannedEnd && !(endMs > plannedMs)) throw bad("เวลาสิ้นสุดต้องหลังเวลาเริ่มนัด");
  if (!REQUESTERS.includes(body.requestedBy)) throw bad("กรุณาระบุฝ่ายที่ขอเลื่อน");
  if (!RESCHEDULE_REASONS.some((r) => r.value === body.reasonCode)) throw bad("กรุณาเลือกเหตุผลที่เลื่อน");
  const reasonText = str(body.reasonText, 500);
  if (body.reasonCode === "OTHER" && !reasonText) throw bad("กรุณาพิมพ์เหตุผลที่เลื่อน");
  await openTicket(c, ref, "write");
  const agreement = await agreementOf(c, ref.id, body, false);
  const plannedStart = new Date(plannedMs).toISOString();
  const day = dateKeyIn(plannedStart, c.tz), time = timeIn(plannedStart, c.tz);
  return adminDb.runTransaction(async (tx) => {
    const { ticket: t, jobs } = await openTicket(c, ref, "write", tx);
    if (!ACTIVE_STATUSES.includes(t.status)) throw bad("เคสนี้ปิดแล้ว เลื่อนนัดไม่ได้", 409);
    const rows = await readClockRows(tx, ref);
    if (rows.appointments.some((a) => a.status === "ACTIVE" && a.plannedStart === plannedStart)) throw bad("นัดใหม่ตรงกับนัดเดิม", 409);
    const r = appendAppointment(tx, c, ref, t, jobs.map((d) => d.data()), rows, {
      ...agreement, plannedStart, ...(body.plannedEnd ? { plannedEnd: new Date(endMs).toISOString() } : {}),
      requestedBy: body.requestedBy, reasonCode: body.reasonCode, reasonText,
    });
    const rescheduleCount = (Number(t.rescheduleCount) || 0) + (r.previous ? 1 : 0);
    tx.update(ref, {
      ...clockPatch(c, t, r.slaClock), currentAppointmentId: r.appointment.id, rescheduleCount,
      ...pendingPatch([...(t.pendingReviews || []), ...r.pending]),
      // ใบเปิดเคสที่ส่งลูกค้าพิมพ์ประวัติที่มีหมายเหตุ: ใส่วันนัดเฉพาะเมื่อลูกค้ายืนยันแล้ว รายละเอียดอื่นอยู่ในแถวนัด
      history: FV.arrayUnion(hist(c.user, r.previous ? "เลื่อนนัด" : "นัดหมาย", agreement.confirmation ? `${day} ${time}` : "")),
    });
    // ใบงานที่ยังเปิดอยู่ใช้วันนัดเดียวกัน (เคสที่ปิดรอติดตาม: เฉพาะงานติดตาม)
    for (const j of jobs) {
      if (!OPEN_JOB_STATUSES.includes(j.data().status) || (t.status === TICKET_STATUS_CLOSED_FOLLOWUP && j.id !== t.followUpJobNo)) continue;
      tx.update(j.ref, { scheduledDate: day, scheduledTime: time, updatedAt: FV.serverTimestamp(), history: FV.arrayUnion(hist(c.user, "เปลี่ยนวันนัด", ref.id)) });
    }
    if (r.pending.length) notifySupervisors(tx, c, ref.id, `${ref.id} รอตรวจการเลื่อนนัด`, t.customerName || "");
    if (r.previous && rescheduleCount >= c.settings.rescheduleAlertCount) notifySupervisors(tx, c, ref.id, `${ref.id} เลื่อนนัดแล้ว ${rescheduleCount} ครั้ง`, t.customerName || "");
    return { appointmentId: r.appointment.id, rescheduleCount, needsReview: r.pending.length > 0 };
  });
}

/** ผู้รับงานติดตาม: ที่ระบุมา หรือช่างของใบงานล่าสุดของเคสนี้ */
async function followUpAssignees(c: FieldCtx, raw: unknown, jobs: Data[]) {
  const last = jobs.filter((j) => j.status !== "CANCELLED" && j.assignees?.length).sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))[0];
  const wanted: unknown[] = Array.isArray(raw) && raw.length ? raw : last?.assignees || [];
  const ids = Array.from(new Set(wanted.map((x) => str(x, 128)).filter((x) => x && !x.includes("/")))).slice(0, 10);
  const users = ids.length ? await adminDb.getAll(...ids.map((id) => adminDb.doc(`users/${id}`))) : [];
  if (users.some((u) => !u.exists || u.data()!.companyId !== c.companyId)) throw bad("ผู้รับงานไม่อยู่ในบริษัท");
  return { assignees: ids, assigneeNames: users.map((u) => String(u.data()!.name || u.data()!.email || u.id)) };
}

export async function closeWithFollowUp(c: FieldCtx, body: any) {
  const ref = ticketRef(c, body.ticketNo);
  const workDone = str(body.workDone, 2000), remaining = str(body.remaining, 2000), dueDate = str(body.followUpDate, 10);
  if (!workDone || !remaining) throw bad("กรุณาระบุสิ่งที่ทำไปแล้วและสิ่งที่ยังค้าง");
  const plannedStart = plannedStartIso(dueDate, "", c.tz);
  if (!plannedStart || dueDate < todayIn(c.tz)) throw bad("วันที่กลับมาต้องไม่ก่อนวันนี้");
  const before = await openTicket(c, ref, "write");
  const agreement = await agreementOf(c, ref.id, body, true);
  const people = await followUpAssignees(c, body.assignees, before.jobs.map((d) => d.data()));
  const take = await prepareSequence("JOB", c.companyId);
  return adminDb.runTransaction(async (tx) => {
    const { ticket: t, jobs } = await openTicket(c, ref, "write", tx);
    if (![...OPEN_TICKET_STATUSES, "RESOLVED"].includes(t.status)) throw bad("เคสนี้ปิดแล้ว", 409);
    const rows = await readClockRows(tx, ref);
    const seq = await take(tx); const jobNo = seq.number; seq.commit();
    const r = appendAppointment(tx, c, ref, t, jobs.map((d) => d.data()), rows, { ...agreement, plannedStart, requestedBy: "COMPANY", reasonText: remaining });
    const type = jobTypeForCategory(t.category);
    tx.create(jobsCol(c).doc(jobNo), {
      jobNo, companyId: c.companyId, type, title: `งานติดตาม: ${t.productName || str(t.symptom, 60)}`,
      description: `ทำแล้ว: ${workDone}\nยังค้าง: ${remaining}`, priority: t.priority || "NORMAL",
      site: { name: t.customerName || "", address: t.address || "", contact: t.contact || t.customerName || "", phone: t.phone || "" },
      customerId: t.customerId || "", customerName: t.customerName || "",
      scheduledDate: dueDate, scheduledTime: "", dueDate, estimatedHours: 0, ...people, equipment: [],
      checklist: JOB_TYPES.find((x) => x.value === type)!.checklist.map((text) => ({ text, done: false })),
      links: { ticketId: ref.id }, status: people.assignees.length ? "ASSIGNED" : "OPEN",
      history: [hist(c.user, "สร้างงานติดตาม", ref.id)],
      createdBy: c.user.uid, createdByEmail: c.user.email || "", createdAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp(), isDeleted: false,
    });
    tx.update(ref, {
      ...clockPatch(c, { ...t, status: TICKET_STATUS_CLOSED_FOLLOWUP }, r.slaClock),
      status: TICKET_STATUS_CLOSED_FOLLOWUP, resolvedAt: FV.delete(), closedAt: FV.delete(),
      currentAppointmentId: r.appointment.id, followUpJobNo: jobNo, followUp: { workDone, remaining, dueDate },
      ...pendingPatch([...(t.pendingReviews || []), ...r.pending]), history: FV.arrayUnion(hist(c.user, "ปิดเคส รอติดตาม", jobNo)),
    });
    for (const uid of people.assignees) notifyInTx(tx, c.companyId, { type: "JOB_ASSIGNED", title: `งานติดตาม ${jobNo}`, message: remaining.slice(0, 120), link: "/mobile/technician", targetUserId: uid, documentNo: jobNo }, c.user.uid);
    if (r.pending.length) notifySupervisors(tx, c, ref.id, `${ref.id} รอตรวจการปิดแบบมีงานติดตาม`, t.customerName || "");
    return { jobNo, appointmentId: r.appointment.id, needsReview: r.pending.length > 0 };
  });
}

// ───────────── หยุด/เริ่มนับ SLA ─────────────

export async function setSlaPaused(c: FieldCtx, body: any, pause: boolean) {
  const ref = ticketRef(c, body.ticketNo);
  const evidence = (Array.isArray(body.evidence) ? body.evidence : []).map((e: unknown) => str(e, 500)).filter(Boolean).slice(0, 10);
  if (pause && !SLA_PAUSE_REASONS.includes(body.reasonCode)) throw bad("เหตุผลนี้หยุดนับ SLA ไม่ได้");
  if (pause && !evidence.length) throw bad("หยุดนับ SLA ต้องมีหลักฐาน");
  return adminDb.runTransaction(async (tx) => {
    const { ticket: t } = await openTicket(c, ref, "write", tx);
    if (!ACTIVE_STATUSES.includes(t.status)) throw bad("เคสนี้ปิดแล้ว", 409);
    const { appointments, segments } = await readClockRows(tx, ref);
    const current = segments.find((s) => !s.to);
    if (pause === (current?.kind === "PAUSED")) throw bad(pause ? "หยุดนับ SLA อยู่แล้ว" : "SLA กำลังนับอยู่แล้ว", 409);
    const now = new Date().toISOString(), uid = c.user.uid, col = ref.collection("sla_segments");
    if (current) tx.update(col.doc(current.id), { to: now, updatedBy: uid });
    const next: SlaSegment = clean({ id: `S${segments.length + 1}`, kind: pause ? "PAUSED" as const : "RUNNING" as const, from: now, reasonCode: pause ? body.reasonCode : undefined, by: uid, evidence });
    tx.create(col.doc(next.id), { ...next, companyId: c.companyId, createdBy: uid, updatedBy: uid, isDeleted: false });
    const slaClock = buildSlaClock(isoOf(t.createdAt) || now, appointments, [...segments.map((s) => (s.id === current?.id ? { ...s, to: now } : s)), next]);
    tx.update(ref, { ...clockPatch(c, t, slaClock), history: FV.arrayUnion(hist(c.user, pause ? "หยุดนับ SLA" : "นับ SLA ต่อ")) });
    return { sla: ticketSla({ ...t, slaClock }, c.settings) };
  });
}

// ───────────── เช็กอิน / เช็กเอาต์ / ขอแก้เวลา ─────────────

const cleanGps = (g: any) => {
  const lat = Number(g?.lat), lng = Number(g?.lng);
  if (g?.lat == null || g?.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { lat, lng, accuracy: Math.max(0, Math.round(Number(g?.accuracy) || 0)) };
};
/** เวลาในเครื่องตอนกด เก็บไว้เทียบเท่านั้น เวลาที่ใช้คือเวลา server */
const deviceTime = (v: unknown) => { const ms = Date.parse(str(v, 40)); return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined; };
type VisitRow = Visit & { seq: number; createdBy: string };

export async function checkIn(c: FieldCtx, body: any) {
  const ref = ticketRef(c, body.ticketNo), jobNo = str(body.jobNo, 60), uid = c.user.uid;
  return adminDb.runTransaction(async (tx) => {
    const { ticket: t, jobs } = await openTicket(c, ref, "write", tx);
    if (!ACTIVE_STATUSES.includes(t.status)) throw bad("เคสนี้ปิดแล้ว", 409);
    const job = jobs.find((d) => d.id === jobNo), j = job?.data();
    if (!job || !j) throw bad("ไม่พบใบงานของเคสนี้", 404);
    if (!(j.assignees || []).includes(uid)) throw bad("ใบงานนี้ไม่ได้มอบหมายให้คุณ", 403);
    if (!["ACCEPTED", "IN_PROGRESS"].includes(j.status)) throw bad(j.status === "ASSIGNED" ? "กดรับงานก่อนเช็กอิน" : "ใบงานนี้เช็กอินไม่ได้", 409);
    const visits = (await tx.get(ref.collection("visits"))).docs.map((d) => d.data() as VisitRow);
    if (visits.some((v) => v.createdBy === uid && !v.checkOutAt)) throw bad("ยังไม่ได้เช็กเอาต์ครั้งก่อน", 409);
    const seq = visits.length + 1, now = new Date().toISOString();
    const visit = clean({ id: `V${seq}`, seq, jobNo, appointmentId: t.currentAppointmentId, checkInAt: now, checkInDeviceAt: deviceTime(body.deviceAt), gpsIn: cleanGps(body.gps), companyId: c.companyId, createdBy: uid, createdByName: c.user.email || uid, updatedBy: uid, isDeleted: false });
    tx.create(ref.collection("visits").doc(visit.id), visit);
    if (j.status === "ACCEPTED") tx.update(job.ref, { status: "IN_PROGRESS", startedBy: uid, startedAt: FV.serverTimestamp(), updatedAt: FV.serverTimestamp(), history: FV.arrayUnion(hist(c.user, "เช็กอินหน้างาน")) });
    tx.update(ref, { ...(["NEW", "SCHEDULED"].includes(t.status) ? { status: "IN_PROGRESS" } : {}), updatedAt: FV.serverTimestamp(), updatedBy: uid, history: FV.arrayUnion(hist(c.user, "ช่างเข้าหน้างาน")) });
    return { visitId: visit.id, checkInAt: now };
  });
}

const visitRefOf = (ref: Ref, raw: unknown) => {
  const id = str(raw, 20);
  if (!/^V\d+$/.test(id)) throw bad("ไม่พบการเข้างานนี้", 404);
  return ref.collection("visits").doc(id);
};

/** ผลการเข้างานและหลักฐาน: แก้เสร็จต้องมีรูปและลายเซ็นลูกค้า · แก้เบื้องต้นต้องมีรูป · เข้าไม่ได้/รออะไหล่ไม่บังคับ */
export async function checkOut(c: FieldCtx, body: any) {
  const ref = ticketRef(c, body.ticketNo), visitRef = visitRefOf(ref, body.visitId), uid = c.user.uid;
  const outcome = body.outcome as VisitOutcome;
  if (!VISIT_OUTCOMES.some((o) => o.value === outcome)) throw bad("กรุณาเลือกผลการเข้างาน");
  const photos = fileIds(body.photos), signaturePath = fileIds([body.signaturePath])[0], signedBy = str(body.signedBy, 120);
  if (["DONE", "WORKAROUND"].includes(outcome) && !photos.length) throw bad("กรุณาแนบรูปหลังทำงาน");
  if (outcome === "DONE" && !signaturePath) throw bad("กรุณาให้ลูกค้าเซ็นรับงาน");
  if (signaturePath && !signedBy) throw bad("กรุณาระบุชื่อผู้เซ็น");
  await openTicket(c, ref, "write");
  await assertFiles(c, ref.id, [...photos, ...(signaturePath ? [signaturePath] : [])]);
  return adminDb.runTransaction(async (tx) => {
    await openTicket(c, ref, "write", tx);
    const v = (await tx.get(visitRef)).data() as VisitRow | undefined;
    if (!v) throw bad("ไม่พบการเข้างานนี้", 404);
    if (v.createdBy !== uid) throw bad("เช็กเอาต์ได้เฉพาะผู้ที่เช็กอิน", 403);
    if (v.checkOutAt) throw bad("เช็กเอาต์ไปแล้ว", 409);
    const now = new Date().toISOString();
    tx.update(visitRef, clean({ checkOutAt: now, checkOutDeviceAt: deviceTime(body.deviceAt), gpsOut: cleanGps(body.gps), outcome, photos, signaturePath, signedBy: signedBy || undefined, updatedBy: uid }));
    tx.update(ref, { updatedAt: FV.serverTimestamp(), updatedBy: uid, history: FV.arrayUnion(hist(c.user, "ช่างออกจากหน้างาน")) });
    return { checkOutAt: now };
  });
}

/** เวลาเข้า-ออกต้องเป็นเวลาที่เกิดขึ้นแล้ว และออกหลังเข้า */
function assertVisitTimes(v: Pick<Visit, "checkInAt" | "checkOutAt">) {
  const a = Date.parse(v.checkInAt || ""), b = Date.parse(v.checkOutAt || ""), now = Date.now();
  if (a > now || b > now) throw bad("เวลาที่แก้ต้องไม่เป็นเวลาในอนาคต");
  if (a >= b) throw bad("เวลาออกต้องหลังเวลาเข้า");
}

/** ขอแก้เวลาที่บันทึกผิด: ค่าเดิมคงอยู่จนหัวหน้ารับรอง และเก็บค่าเดิมไว้เสมอ */
export async function requestCorrection(c: FieldCtx, body: any) {
  const ref = ticketRef(c, body.ticketNo), visitRef = visitRefOf(ref, body.visitId), uid = c.user.uid;
  const field = body.field as TimeCorrection["field"];
  if (field !== "checkInAt" && field !== "checkOutAt") throw bad("กรุณาเลือกเวลาที่ต้องการแก้");
  const to = deviceTime(body.to), reason = str(body.reason, 500), evidence = fileIds(body.evidence);
  if (!to) throw bad("เวลาที่แก้ไม่ถูกต้อง");
  if (reason.length < 3) throw bad("กรุณาระบุเหตุผลที่แก้เวลา");
  if (!evidence.length) throw bad("กรุณาแนบหลักฐานของเวลาจริง");
  await openTicket(c, ref, "write");
  await assertFiles(c, ref.id, evidence);
  return adminDb.runTransaction(async (tx) => {
    const { ticket: t } = await openTicket(c, ref, "write", tx);
    const v = (await tx.get(visitRef)).data() as VisitRow | undefined;
    if (!v) throw bad("ไม่พบการเข้างานนี้", 404);
    if (v.createdBy !== uid && !canSupervise(c.user.roles)) throw bad("ขอแก้ได้เฉพาะเวลาของตัวเอง", 403);
    const corrections = v.corrections || [];
    if (corrections.some((x) => x.field === field && x.review.result === "PENDING")) throw bad("มีคำขอแก้เวลานี้รอตรวจอยู่แล้ว", 409);
    if (v[field] === to) throw bad("เวลาเท่าเดิม", 409);
    assertVisitTimes({ ...v, [field]: to });
    const now = new Date().toISOString(), id = `${v.id}.${corrections.length}`;
    tx.update(visitRef, { corrections: [...corrections, { field, from: v[field] || "", to, reason, evidence, requestedBy: uid, requestedAt: now, review: { result: "PENDING" } }], updatedBy: uid });
    const item: PendingReview = { target: "correction", id, by: uid, byName: c.user.email || uid, at: now, from: v[field] || "", to, reasonText: reason, field, evidence };
    tx.update(ref, { ...pendingPatch([...(t.pendingReviews || []), item]), updatedAt: FV.serverTimestamp(), updatedBy: uid, history: FV.arrayUnion(hist(c.user, "ขอแก้เวลาเข้างาน")) });
    notifySupervisors(tx, c, ref.id, `${ref.id} รอตรวจคำขอแก้เวลา`, t.customerName || "");
    return { id };
  });
}

async function reviewCorrection(tx: Tx, c: FieldCtx, ref: Ref, id: string, done: TimeCorrection["review"]) {
  const [visitId, index] = id.split(".");
  const visitRef = visitRefOf(ref, visitId);
  const v = (await tx.get(visitRef)).data() as VisitRow | undefined;
  const x = v?.corrections?.[Number(index)];
  if (!v || !x) throw bad("ไม่พบคำขอแก้เวลา", 404);
  const accepted = done.result === "ACCEPTED";
  if (accepted) assertVisitTimes({ ...v, [x.field]: x.to });
  tx.update(visitRef, { corrections: v.corrections!.map((y, i) => (i === Number(index) ? { ...y, review: done } : y)), ...(accepted ? { [x.field]: x.to } : {}), updatedBy: c.user.uid });
}

// ───────────── คิวตรวจของหัวหน้า ─────────────

const needSupervisor = (c: FieldCtx) => { if (!canSupervise(c.user.roles)) throw bad("เฉพาะหัวหน้างานบริการ", 403); };

/** รายการรอตรวจ เก่าสุดก่อน · canReview = false เมื่อเป็นคำขอของตัวเอง */
export async function reviewQueue(c: FieldCtx) {
  needSupervisor(c);
  const snap = await ticketsCol(c).where("pendingReviewCount", ">", 0).limit(200).get();
  return snap.docs.flatMap((d) => {
    const t = d.data();
    return ((t.pendingReviews || []) as PendingReview[]).map((r) => ({
      ...r, ticketNo: d.id, customerName: t.customerName || "", productName: t.productName || "",
      rescheduleCount: Number(t.rescheduleCount) || 0, sla: ticketSla(t, c.settings), canReview: r.by !== c.user.uid,
    }));
  }).sort((a, b) => a.at.localeCompare(b.at));
}

export async function review(c: FieldCtx, body: any) {
  needSupervisor(c);
  const ref = ticketRef(c, body.ticketNo);
  const result = body.result as "ACCEPTED" | "REJECTED", note = str(body.note, 1000), id = str(body.id, 80);
  if (result !== "ACCEPTED" && result !== "REJECTED") throw bad("กรุณาเลือกผลการตรวจ");
  if (result === "REJECTED" && note.length < 3) throw bad("กรุณาระบุเหตุผลที่ตีกลับ");
  return adminDb.runTransaction(async (tx) => {
    const { ticket: t } = await openTicket(c, ref, "write", tx);
    const list = (t.pendingReviews || []) as PendingReview[];
    const item = list.find((r) => r.target === body.target && r.id === id);
    if (!item) throw bad("รายการนี้ตรวจไปแล้วหรือไม่มีอยู่", 409);
    if (item.by === c.user.uid) throw bad("ตรวจคำขอของตัวเองไม่ได้", 403);
    const done = { result, by: c.user.uid, at: new Date().toISOString(), ...(note ? { note } : {}) };
    let patch: object = { updatedAt: FV.serverTimestamp(), updatedBy: c.user.uid };
    if (item.target === "appointment") {
      const { appointments, segments } = await readClockRows(tx, ref);
      tx.update(ref.collection("appointments").doc(id), { review: done, updatedBy: c.user.uid });
      patch = clockPatch(c, t, buildSlaClock(isoOf(t.createdAt), appointments.map((a) => (a.id === id ? { ...a, review: done } : a)), segments));
    } else await reviewCorrection(tx, c, ref, id, done);
    const label = `${result === "ACCEPTED" ? "รับรอง" : "ตีกลับ"}${item.target === "appointment" ? "การเลื่อนนัด" : "คำขอแก้เวลา"}`;
    tx.update(ref, {
      ...patch,
      ...pendingPatch(list.filter((r) => r !== item)), history: FV.arrayUnion(hist(c.user, label)),
    });
    notifyInTx(tx, c.companyId, { type: "SERVICE_REVIEWED", title: `${ref.id} ${label}`, message: note, link: "/mobile/technician", targetUserId: item.by, documentNo: ref.id }, c.user.uid);
    return { result };
  });
}

// ───────────── บันทึกภายในและหน้าอ่าน ─────────────

const NOTE_KINDS: InternalNoteKind[] = ["NOTE", "ATTEMPT", "EVALUATION", "COST"];

export async function addInternalNote(c: FieldCtx, body: any) {
  const ref = ticketRef(c, body.ticketNo);
  const text = str(body.text, 2000), kind = body.kind as InternalNoteKind;
  if (!text) throw bad("กรุณาพิมพ์บันทึก");
  if (!NOTE_KINDS.includes(kind)) throw bad("ประเภทบันทึกไม่ถูกต้อง");
  if (kind === "EVALUATION") needSupervisor(c);
  await openTicket(c, ref, "write");
  const doc = ref.collection("internal").doc(), uid = c.user.uid;
  await doc.create({ id: doc.id, kind, text, by: uid, byName: c.user.email || uid, at: new Date().toISOString(), companyId: c.companyId, createdBy: uid, updatedBy: uid, isDeleted: false });
  return { id: doc.id };
}

function jobView(d: FirebaseFirestore.DocumentSnapshot) {
  const { history: _h, updatedAt: _u, createdAt, ...j } = d.data()!;
  void _h; void _u;
  return { ...j, jobNo: j.jobNo || d.id, createdAt: isoOf(createdAt) } as unknown as Omit<Job, "history"> & { createdAt: string };
}

export async function ticketDetail(c: FieldCtx, body: any) {
  const ref = ticketRef(c, body.ticketNo);
  const { ticket: t, jobs } = await openTicket(c, ref, "read");
  const [appointments, visits, slaSegments, internal] = await Promise.all(["appointments", "visits", "sla_segments", "internal"].map(async (s) =>
    (await ref.collection(s).limit(200).get()).docs.map((d) => d.data()).filter((x) => !x.isDeleted)));
  const by = (key: string) => (a: Data, b: Data) => String(a[key] || "").localeCompare(String(b[key] || ""));
  const supervisor = canSupervise(c.user.roles);
  return {
    ticket: {
      ...t, ticketNo: ref.id, reportLevel: t.reportLevel || c.settings.defaultReportLevel, sla: ticketSla(t, c.settings),
      createdAt: isoOf(t.createdAt), updatedAt: isoOf(t.updatedAt), resolvedAt: isoOf(t.resolvedAt), closedAt: isoOf(t.closedAt),
    },
    appointments: appointments.sort((a, b) => a.seq - b.seq), visits: visits.sort(by("checkInAt")), slaSegments: slaSegments.sort(by("from")),
    // การประเมินช่างเห็นเฉพาะหัวหน้า
    internal: internal.filter((n) => supervisor || n.kind !== "EVALUATION").sort(by("at")),
    jobs: jobs.map(jobView), canReview: supervisor,
  };
}

/** งานของฉันที่ยังเปิดอยู่ พร้อม SLA ของเคส: เกินกำหนด → วันนี้ → ยังไม่นัด → ถัดไป */
export async function todayList(c: FieldCtx) {
  const snap = await jobsCol(c).where("assignees", "array-contains", c.user.uid).get();
  const jobs = snap.docs.filter((d) => OPEN_JOB_STATUSES.includes(d.data().status)).map(jobView);
  const nos = Array.from(new Set(jobs.map((j) => j.links?.ticketId || "").filter((x) => x && !x.includes("/"))));
  const snaps = nos.length ? await adminDb.getAll(...nos.map((n) => ticketsCol(c).doc(n))) : [];
  const tickets = new Map(snaps.filter((d) => d.exists).map((d) => [d.id, d.data()!]));
  const now = Date.now(), order = ["OVERDUE", "TODAY", "UNSCHEDULED", "UPCOMING"];
  const when = (j: { scheduledDate?: string; scheduledTime?: string }) => `${j.scheduledDate || "9999"}${j.scheduledTime || ""}`;
  return jobs.map((job) => {
    const ticketNo = job.links?.ticketId || "", t = tickets.get(ticketNo);
    const sla = t && ticketSla(t, c.settings, now);
    return { job, ticketNo: t ? ticketNo : "", ticketStatus: String(t?.status || ""), sla, bucket: todayBucket(job.scheduledDate, sla, now, c.tz) };
  }).sort((a, b) => order.indexOf(a.bucket) - order.indexOf(b.bucket) || when(a.job).localeCompare(when(b.job)) || compareSla(a.sla, b.sla));
}

/** กระดาน SLA ของหัวหน้า: ทุกเคสที่ยังไม่จบ เกินกำหนดก่อน แล้วตามเวลาที่เหลือ */
export async function slaBoard(c: FieldCtx) {
  needSupervisor(c);
  const [tickets, jobs] = await Promise.all([
    ticketsCol(c).where("status", "in", ACTIVE_STATUSES).limit(500).get(),
    jobsCol(c).where("status", "in", OPEN_JOB_STATUSES).limit(500).get(),
  ]);
  const byTicket = new Map<string, Data[]>();
  for (const d of jobs.docs) { const j = d.data(), id = j.links?.ticketId; if (id) byTicket.set(id, [...(byTicket.get(id) || []), j]); }
  const now = Date.now();
  return tickets.docs.filter((d) => !d.data().isDeleted).map((d) => {
    const t = d.data(), js = byTicket.get(d.id) || [], rescheduleCount = Number(t.rescheduleCount) || 0;
    return {
      ticketNo: d.id, status: String(t.status), priority: t.priority || "NORMAL", category: t.category || "",
      customerName: t.customerName || "", productName: t.productName || "", symptom: t.symptom || "", reportedAt: isoOf(t.createdAt),
      sla: ticketSla(t, c.settings, now), rescheduleCount, manyReschedules: rescheduleCount >= c.settings.rescheduleAlertCount,
      pendingReviewCount: Number(t.pendingReviewCount) || 0,
      assigneeNames: Array.from(new Set(js.flatMap((j) => j.assigneeNames || []))), scheduledDate: js.map((j) => j.scheduledDate || "").filter(Boolean).sort()[0] || "",
    };
  }).sort((a, b) => compareSla(a.sla, b.sla));
}
