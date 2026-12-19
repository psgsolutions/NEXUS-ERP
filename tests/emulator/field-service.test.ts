import * as admin from "firebase-admin";
import { beforeAll, describe, expect, it, vi } from "vitest";

// กันยิงฐานจริง: ต้องเป็น emulator เท่านั้น
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("ต้องรันผ่าน firebase emulators:exec (ดู tests/emulator/vitest.config.mts)");

const who = vi.hoisted(() => ({ user: { uid: "tech", email: "tech@example.com", roles: ["TECHNICIAN"] } }));
vi.mock("@/lib/api-auth", async (orig) => ({ ...(await orig<object>()), requireApiUser: async () => who.user }));
import { POST as fieldApi } from "@/app/api/field/route";
import { POST as jobsApi } from "@/app/api/jobs/route";
import { POST as ticketsApi } from "@/app/api/service/tickets/route";
import { POST as filesApi } from "@/app/api/attachments/route";

const C = "F1";
const HOUR = 3600e3;
let db: admin.firestore.Firestore;
const USERS = {
  tech: { uid: "tech", email: "tech@example.com", roles: ["TECHNICIAN"] }, other: { uid: "other", email: "other@example.com", roles: ["TECHNICIAN"] },
  boss: { uid: "boss", email: "boss@example.com", roles: ["EXECUTIVE"] }, sales: { uid: "sales", email: "sales@example.com", roles: ["SALES"] },
  hr: { uid: "hr", email: "hr@example.com", roles: ["HR"] }, customer: { uid: "customer", email: "c@example.com", roles: ["CUSTOMER"] },
};
type Who = keyof typeof USERS;
const call = async (api: (r: Request) => Promise<Response>, user: Who, body: object) => {
  who.user = USERS[user];
  const r = await api(new Request("http://x", { method: "POST", body: JSON.stringify({ companyId: C, ...body }) }));
  return { code: r.status, ...(await r.json()) };
};
const field = (user: Who, action: string, body: object = {}) => call(fieldApi, user, { action, ...body });
const at = (h: number) => new Date(Math.floor(Date.now() / 60000) * 60000 + h * HOUR).toISOString();
const ticketDoc = async (no: string) => (await db.doc(`companies/${C}/service_tickets/${no}`).get()).data()!;
const sub = async (no: string, s: string) => (await db.collection(`companies/${C}/service_tickets/${no}/${s}`).get()).docs.map((d) => d.data()).sort((a, b) => a.seq - b.seq);
const evidence = [{ channel: "PHONE", contactName: "คุณเอ", note: "ตกลงทางโทรศัพท์" }];
const move = (ticketNo: string, h: number, x: object = {}) => ({ ticketNo, plannedStart: at(h), mode: "INTERNAL", requestedBy: "CUSTOMER", reasonCode: "CUSTOMER_UNAVAILABLE", evidence, ...x });

/** รับแจ้งแล้วส่งให้ช่าง tech ผ่าน API จริง */
async function newCase(scheduledDate = "2030-01-10") {
  const { ticketNo } = await call(ticketsApi, "sales", { action: "create", ticket: { customerName: "ลูกค้า ก", symptom: "เครื่องดับ", priority: "NORMAL" } });
  const { jobNo } = await call(ticketsApi, "sales", { action: "toJob", ticketNo, assignees: ["tech"], scheduledDate, scheduledTime: "13:00" });
  return { ticketNo: ticketNo as string, jobNo: jobNo as string };
}
async function signature(ticketNo: string) {
  const r = await call(filesApi, "tech", { action: "upload", ownerType: "service_ticket", ownerId: ticketNo, file: { name: "s.png", mime: "image/png", data: "data:image/png;base64,AAAA" } });
  expect(r.code).toBe(200);
  return r.id as string;
}

beforeAll(async () => {
  admin.initializeApp({ projectId: "demo-nexus" });
  db = admin.firestore();
  await db.doc(`companies/${C}`).set({ name: "F" });
  await Promise.all(Object.values(USERS).map((u) => db.doc(`users/${u.uid}`).set({ ...u, companyId: C, status: "ACTIVE", name: u.uid })));
});

describe("เลื่อนนัด", () => {
  it("ลูกค้าเซ็นยืนยัน: SLA ตามสัญญานับจากนัดใหม่ ใบงานและ slaDueAt ตรงกัน ประวัติครบ", async () => {
    const { ticketNo, jobNo } = await newCase();
    const sign = await signature(ticketNo);
    const r = await field("tech", "reschedule", move(ticketNo, 100, { mode: "CONFIRMED", evidence: [], confirmation: { by: "คุณบี", method: "SIGNATURE", signaturePath: sign } }));
    expect(r).toMatchObject({ code: 200, rescheduleCount: 1, needsReview: false });
    const t = await ticketDoc(ticketNo);
    const due = new Date(Date.parse(t.slaClock.contractFrom) + 48 * HOUR).toISOString();
    expect(t).toMatchObject({ slaDueAt: due, currentAppointmentId: "A2", pendingReviewCount: 0, slaClock: { internalFrom: "2030-01-10T06:00:00.000Z" } });
    expect((await sub(ticketNo, "appointments")).map((a) => [a.id, a.status, a.previousId])).toEqual([["A1", "SUPERSEDED", undefined], ["A2", "ACTIVE", "A1"]]);
    const job = (await db.doc(`companies/${C}/jobs/${jobNo}`).get()).data()!;
    expect(job.scheduledDate).not.toBe("2030-01-10");
  });

  it("แบบภายใน: SLA คงเดิมจนหัวหน้ารับรอง · ผู้ขอและช่างตรวจไม่ได้ · ตรวจซ้ำไม่ได้", async () => {
    const { ticketNo } = await newCase();
    const before = await ticketDoc(ticketNo);
    expect(await field("tech", "reschedule", move(ticketNo, 90))).toMatchObject({ code: 200, needsReview: true });
    const pending = await ticketDoc(ticketNo);
    expect(pending.slaClock.contractFrom).toBe(before.slaClock.contractFrom);
    const item = (await field("boss", "reviewQueue")).items.find((x: any) => x.ticketNo === ticketNo);
    expect(item).toMatchObject({ target: "appointment", id: "A2", by: "tech", canReview: true, from: "2030-01-10T06:00:00.000Z" });
    const body = { ticketNo, target: "appointment", id: "A2", result: "ACCEPTED" };
    expect((await field("tech", "review", body)).code).toBe(403);
    expect((await field("boss", "review", { ...body, result: "REJECTED" })).code).toBe(400);
    expect((await field("boss", "review", body)).code).toBe(200);
    expect((await ticketDoc(ticketNo)).slaClock.contractFrom).toBe(item.to);
    expect((await field("boss", "review", body)).code).toBe(409);
    // หัวหน้าขอเลื่อนเอง = ตรวจเองไม่ได้
    await field("boss", "reschedule", move(ticketNo, 95));
    expect((await field("boss", "review", { ...body, id: "A3" })).code).toBe(403);
  });

  it("เลื่อนครบ 3 ครั้งแจ้งหัวหน้า · ประวัติที่พิมพ์ในใบเปิดเคสไม่บอกการเลื่อนที่ลูกค้ายังไม่ยืนยัน", async () => {
    const { ticketNo } = await newCase();
    for (const h of [50, 60, 70]) expect((await field("tech", "reschedule", move(ticketNo, h))).code).toBe(200);
    const t = await ticketDoc(ticketNo);
    expect(t.rescheduleCount).toBe(3);
    expect(t.history.filter((x: any) => x.action === "เลื่อนนัด").some((x: any) => x.note)).toBe(false);
    const alerts = (await db.collection(`companies/${C}/notifications`).where("documentNo", "==", ticketNo).get()).docs.map((d) => d.data()).filter((n) => /3 ครั้ง/.test(n.title));
    expect(alerts).toHaveLength(1);
    expect(alerts[0].targetRoles.sort()).toEqual(["ENGINEER", "EXECUTIVE", "SUPERADMIN"]);
  });

  it("เคสเดิมที่นัดไว้ในใบงานก่อนมีระบบนี้: เก็บนัดเดิมเป็นนัดแรก", async () => {
    await db.doc(`companies/${C}/service_tickets/OLD1`).set({ ticketNo: "OLD1", status: "SCHEDULED", priority: "NORMAL", createdAt: admin.firestore.Timestamp.now() });
    await db.doc(`companies/${C}/jobs/JOLD1`).set({ jobNo: "JOLD1", status: "ASSIGNED", assignees: ["tech"], scheduledDate: "2030-02-01", scheduledTime: "09:00", links: { ticketId: "OLD1" }, createdBy: "sales" });
    expect(await field("tech", "reschedule", move("OLD1", 80))).toMatchObject({ code: 200, rescheduleCount: 1 });
    expect((await sub("OLD1", "appointments")).map((a) => [a.plannedStart, a.status])[0]).toEqual(["2030-02-01T02:00:00.000Z", "SUPERSEDED"]);
  });

  it("ข้อมูลไม่ครบหรือผิดถูกปฏิเสธ ไม่มีอะไรเปลี่ยน", async () => {
    const { ticketNo } = await newCase();
    const other = await newCase(), foreign = await signature(other.ticketNo);
    const bads = [{ plannedStart: at(-1) }, { evidence: [] }, { evidence: [{ channel: "PHONE" }] }, { reasonCode: "X" }, { reasonCode: "OTHER" }, { requestedBy: "X" }, { plannedEnd: at(89) },
      { mode: "CONFIRMED", confirmation: { by: "ก", method: "SIGNATURE" } }, { mode: "CONFIRMED", confirmation: { by: "ก", method: "LINK" } },
      { mode: "CONFIRMED", confirmation: { by: "ก", method: "SIGNATURE", signaturePath: foreign } }];
    for (const b of bads) expect({ b, code: (await field("tech", "reschedule", move(ticketNo, 90, b))).code }).toEqual({ b, code: 400 });
    expect(await sub(ticketNo, "appointments")).toHaveLength(1);
    expect((await field("tech", "reschedule", move(ticketNo, 90))).code).toBe(200);
    expect((await field("tech", "reschedule", { ...move(ticketNo, 90), plannedStart: (await sub(ticketNo, "appointments"))[1].plannedStart })).code).toBe(409);
  });
});

describe("สิทธิ์", () => {
  it("ช่างอื่น ฝ่ายบุคคล และลูกค้าเข้าถึงเคสไม่ได้ · ฝ่ายขายดูได้แต่ไม่เห็นคิวหัวหน้า", async () => {
    const { ticketNo } = await newCase();
    for (const u of ["other", "hr", "customer"] as Who[]) for (const a of ["ticket", "reschedule", "addInternalNote"]) expect({ u, a, code: (await field(u, a, { ...move(ticketNo, 90), kind: "NOTE", text: "x" })).code }).toEqual({ u, a, code: 403 });
    expect((await field("other", "ticket", { ticketNo: "ไม่มีจริง" })).code).toBe(403);
    expect((await field("sales", "ticket", { ticketNo })).code).toBe(200);
    for (const a of ["reviewQueue", "slaBoard"]) for (const u of ["sales", "tech"] as Who[]) expect((await field(u, a)).code).toBe(403);
    expect((await field("boss", "sendConfirmLink", { ticketNo })).code).toBe(400);
    expect((await field("boss", "constructor", { ticketNo })).code).toBe(400);
  });
  it("การประเมินช่าง: หัวหน้าเขียนและเห็นคนเดียว", async () => {
    const { ticketNo } = await newCase();
    expect((await field("tech", "addInternalNote", { ticketNo, kind: "EVALUATION", text: "x" })).code).toBe(403);
    await field("boss", "addInternalNote", { ticketNo, kind: "EVALUATION", text: "ประเมิน" });
    await field("tech", "addInternalNote", { ticketNo, kind: "ATTEMPT", text: "ไปแล้วเข้าไม่ได้" });
    expect((await field("tech", "ticket", { ticketNo })).internal.map((n: any) => n.kind)).toEqual(["ATTEMPT"]);
    expect((await field("boss", "ticket", { ticketNo })).internal).toHaveLength(2);
  });
  it("ไฟล์หลักฐานลบไม่ได้ และลูกค้าเปิดดูไม่ได้", async () => {
    const { ticketNo } = await newCase(), id = await signature(ticketNo);
    expect((await call(filesApi, "tech", { action: "remove", id })).code).toBe(400);
    expect((await call(filesApi, "customer", { action: "get", id })).code).toBe(403);
    expect((await call(filesApi, "boss", { action: "get", id })).code).toBe(200);
  });
});

describe("หยุดนับ SLA", () => {
  it("หยุดแล้วนับต่อ · ต้องมีหลักฐานและเหตุผลที่สัญญายอมรับ · กดซ้ำไม่ได้", async () => {
    const { ticketNo } = await newCase();
    expect((await field("tech", "pauseSla", { ticketNo, reasonCode: "WAITING_PARTS" })).code).toBe(400);
    expect((await field("tech", "pauseSla", { ticketNo, reasonCode: "TECHNICIAN_UNAVAILABLE", evidence: ["x"] })).code).toBe(400);
    expect((await field("tech", "resumeSla", { ticketNo })).code).toBe(409);
    expect(await field("tech", "pauseSla", { ticketNo, reasonCode: "WAITING_PARTS", evidence: ["ใบสั่งอะไหล่"] })).toMatchObject({ code: 200, sla: { contractState: "PAUSED" } });
    expect((await field("tech", "pauseSla", { ticketNo, reasonCode: "WAITING_PARTS", evidence: ["x"] })).code).toBe(409);
    expect(await field("tech", "resumeSla", { ticketNo })).toMatchObject({ code: 200, sla: { contractState: "ON_TRACK" } });
    expect((await ticketDoc(ticketNo)).slaClock.pauses).toEqual([{ from: expect.any(String), to: expect.any(String) }]);
    expect((await field("tech", "pauseSla", { ticketNo, reasonCode: "NO_ACCESS", evidence: ["รูป"] })).code).toBe(200);
    expect((await sub(ticketNo, "sla_segments")).map((s) => s.id).sort()).toEqual(["S1", "S2", "S3"]);
  });
});

describe("ปิดแบบมีงานติดตาม", () => {
  it("สร้างงานติดตามให้ช่างเดิม · ปิดงานเดิมไม่ทำให้เคสเสร็จ · ปิดงานติดตามแล้วเคสเป็น CLOSED", async () => {
    const { ticketNo, jobNo } = await newCase();
    const body = { ticketNo, workDone: "ต่อสายชั่วคราว", remaining: "เปลี่ยน PSU", followUpDate: "2030-03-01", mode: "INTERNAL", evidence };
    expect((await field("tech", "closeWithFollowUp", { ...body, remaining: "" })).code).toBe(400);
    expect((await field("tech", "closeWithFollowUp", { ...body, mode: "CONFIRMED" })).code).toBe(400);
    const r = await field("tech", "closeWithFollowUp", body);
    expect(r).toMatchObject({ code: 200, needsReview: true });
    expect(await ticketDoc(ticketNo)).toMatchObject({ status: "CLOSED_FOLLOWUP", followUpJobNo: r.jobNo, followUp: { remaining: "เปลี่ยน PSU", dueDate: "2030-03-01" } });
    expect((await db.doc(`companies/${C}/jobs/${r.jobNo}`).get()).data()).toMatchObject({ assignees: ["tech"], status: "ASSIGNED", scheduledDate: "2030-03-01", links: { ticketId: ticketNo } });
    expect((await field("tech", "closeWithFollowUp", body)).code).toBe(409);
    for (const a of ["accept", "complete"]) expect((await call(jobsApi, "tech", { action: a, jobNo })).code).toBe(200);
    expect((await ticketDoc(ticketNo)).status).toBe("CLOSED_FOLLOWUP");
    for (const a of ["accept", "complete"]) expect((await call(jobsApi, "tech", { action: a, jobNo: r.jobNo })).code).toBe(200);
    const done = await ticketDoc(ticketNo);
    expect([done.status, !!done.resolvedAt]).toEqual(["CLOSED", true]);
    // เปิดซ้ำ: ล้างเวลาเสร็จ SLA นับต่อ
    expect((await call(ticketsApi, "sales", { action: "reopen", ticketNo })).code).toBe(200);
    expect((await ticketDoc(ticketNo)).resolvedAt).toBeUndefined();
  });
});

describe("เข้าหน้างาน", () => {
  it("เช็กอินหลังรับงาน เวลามาจาก server · เช็กเอาต์ต้องมีหลักฐานตามผล · กดซ้ำไม่ได้", async () => {
    const { ticketNo, jobNo } = await newCase();
    const body = { ticketNo, jobNo, gps: { lat: 13.7, lng: 100.5, accuracy: 12.4 }, deviceAt: "2020-01-01T00:00:00Z", checkInAt: "2020-01-01T00:00:00Z" };
    expect((await field("tech", "checkIn", body)).code).toBe(409);
    await call(jobsApi, "tech", { action: "accept", jobNo });
    expect((await field("boss", "checkIn", body)).code).toBe(403);
    expect((await field("tech", "checkIn", { ...body, jobNo: "JOB-X" })).code).toBe(404);
    const r = await field("tech", "checkIn", body);
    expect(r).toMatchObject({ code: 200, visitId: "V1" });
    expect(Math.abs(Date.parse(r.checkInAt) - Date.now())).toBeLessThan(60000);
    expect((await sub(ticketNo, "visits"))[0]).toMatchObject({ checkInAt: r.checkInAt, checkInDeviceAt: "2020-01-01T00:00:00.000Z", gpsIn: { lat: 13.7, lng: 100.5, accuracy: 12 }, appointmentId: "A1" });
    expect((await db.doc(`companies/${C}/jobs/${jobNo}`).get()).get("status")).toBe("IN_PROGRESS");
    expect((await field("tech", "checkIn", body)).code).toBe(409);
    const file = await signature(ticketNo), out = { ticketNo, visitId: "V1", outcome: "DONE", photos: [file], signaturePath: file, signedBy: "คุณเอ" };
    for (const b of [{ outcome: "X" }, { photos: [] }, { signaturePath: "" }, { signedBy: "" }, { photos: ["ไม่มี", "abc123"] }]) expect({ b, code: (await field("tech", "checkOut", { ...out, ...b })).code }).toEqual({ b, code: 400 });
    expect((await field("boss", "checkOut", out)).code).toBe(403);
    expect((await field("tech", "checkOut", out)).code).toBe(200);
    expect((await field("tech", "checkOut", out)).code).toBe(409);
    // ไปแล้วเข้าไม่ได้: ไม่บังคับหลักฐาน เก็บเป็นครั้งใหม่
    expect((await field("tech", "checkIn", { ticketNo, jobNo })).visitId).toBe("V2");
    expect((await field("tech", "checkOut", { ticketNo, visitId: "V2", outcome: "NO_ACCESS" })).code).toBe(200);
  });

  it("แก้เวลา: ค่าเดิมคงอยู่จนหัวหน้ารับรอง เก็บค่าเดิมเสมอ · อนาคตหรือออกก่อนเข้าไม่ได้ · ตรวจของตัวเองไม่ได้", async () => {
    const { ticketNo, jobNo } = await newCase();
    await call(jobsApi, "tech", { action: "accept", jobNo });
    const { checkInAt } = await field("tech", "checkIn", { ticketNo, jobNo });
    await field("tech", "checkOut", { ticketNo, visitId: "V1", outcome: "PARTS_NEEDED" });
    const file = await signature(ticketNo), req = { ticketNo, visitId: "V1", field: "checkInAt", to: at(-2), reason: "ลืมกดเช็กอิน", evidence: [file] };
    for (const b of [{ to: at(2) }, { to: "x" }, { reason: "" }, { evidence: [] }, { field: "outcome" }, { field: "checkOutAt" }]) expect({ b, code: (await field("tech", "requestCorrection", { ...req, ...b })).code }).toEqual({ b, code: 400 });
    expect(await field("tech", "requestCorrection", req)).toMatchObject({ code: 200, id: "V1.0" });
    expect((await field("tech", "requestCorrection", req)).code).toBe(409);
    expect((await sub(ticketNo, "visits"))[0].checkInAt).toBe(checkInAt);
    const review = { ticketNo, target: "correction", id: "V1.0", result: "REJECTED", note: "หลักฐานไม่ชัด" };
    expect((await field("boss", "review", review)).code).toBe(200);
    expect((await sub(ticketNo, "visits"))[0].checkInAt).toBe(checkInAt);
    expect((await field("tech", "requestCorrection", req)).id).toBe("V1.1");
    expect((await field("boss", "review", { ...review, id: "V1.1", result: "ACCEPTED" })).code).toBe(200);
    const v = (await sub(ticketNo, "visits"))[0];
    expect(v.checkInAt).toBe(req.to);
    expect(v.corrections.map((x: any) => [x.from, x.review.result, x.review.by])).toEqual([[checkInAt, "REJECTED", "boss"], [checkInAt, "ACCEPTED", "boss"]]);
    expect((await ticketDoc(ticketNo)).pendingReviewCount).toBe(0);
    await field("boss", "requestCorrection", { ...req, field: "checkOutAt", to: at(-1) });
    expect((await field("boss", "review", { ...review, id: "V1.2", result: "ACCEPTED" })).code).toBe(403);
  });
});

describe("รายการ", () => {
  it("งานวันนี้เฉพาะงานตัวเอง เกินกำหนดก่อน · กระดานเรียงเกินกำหนดก่อน · รายการงานบริการมี sla", async () => {
    await db.doc(`companies/${C}/service_tickets/LATE1`).set({ ticketNo: "LATE1", status: "IN_PROGRESS", priority: "URGENT", customerName: "ข", createdAt: admin.firestore.Timestamp.fromMillis(Date.now() - 10 * HOUR) });
    await db.doc(`companies/${C}/jobs/JLATE1`).set({ jobNo: "JLATE1", status: "IN_PROGRESS", assignees: ["other"], assigneeNames: ["other"], links: { ticketId: "LATE1" }, history: [{ action: "x" }] });
    await db.doc(`companies/${C}/jobs/JNEXT`).set({ jobNo: "JNEXT", status: "ASSIGNED", assignees: ["other"], scheduledDate: "2031-01-01" });
    const mine = (await field("other", "today")).items;
    expect(mine.map((x: any) => [x.job.jobNo, x.bucket])).toEqual([["JLATE1", "OVERDUE"], ["JNEXT", "UPCOMING"]]);
    expect(mine[0].job.history).toBeUndefined();
    const board = (await field("boss", "slaBoard")).items;
    expect(board[0]).toMatchObject({ ticketNo: "LATE1", assigneeNames: ["other"], sla: { contractState: "BREACHED" } });
    expect(board.some((x: any) => x.status === "CLOSED")).toBe(false);
    const list = (await call(ticketsApi, "sales", { action: "list" })).tickets;
    expect(list.find((t: any) => t.ticketNo === "LATE1").sla.contractState).toBe("BREACHED");
  });
});
