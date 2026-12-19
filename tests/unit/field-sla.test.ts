import { describe, expect, it } from "vitest";
import { buildSlaClock, compareSla, computeSla, plannedStartIso, resolveFieldServiceSettings, todayBucket } from "@/lib/field-sla";
import { FIELD_SERVICE_DEFAULTS, type Appointment, type SlaSegment } from "@/lib/field-service";

// NORMAL = 48 ชม.
const T0 = "2026-12-01T02:00:00.000Z";
const h = (n: number) => new Date(Date.parse(T0) + n * 3600e3).toISOString();
const ms = (n: number) => Date.parse(h(n));
const ap = (seq: number, at: number, x: Partial<Appointment> = {}): Appointment => ({ id: `A${seq}`, seq, plannedStart: h(at), mode: "INTERNAL", requestedBy: "COMPANY", status: "SUPERSEDED", createdBy: "u", createdAt: T0, ...x });
const ok = (at: number): Partial<Appointment> => ({ mode: "CONFIRMED", confirmation: { by: "ลูกค้า", method: "SIGNATURE", at: h(at) } });
const pause = (from: number, to?: number, evidence: string[] = ["f1"]): SlaSegment => ({ id: `${from}`, kind: "PAUSED", from: h(from), ...(to !== undefined ? { to: h(to) } : {}), by: "u", evidence });
const sla = (aps: Appointment[], segs: SlaSegment[], now: number, x: object = {}) =>
  computeSla({ status: "IN_PROGRESS", priority: "NORMAL", reportedAt: T0, slaClock: buildSlaClock(T0, aps, segs), ...x }, ms(now))!;

describe("จุดเริ่มนับ SLA", () => {
  it("ยังไม่มีนัด: นับจากเวลารับแจ้งทั้งสองชุด และเท่ากับใบแจ้งเดิมที่ไม่มี slaClock", () => {
    expect(sla([], [], 10)).toMatchObject({ contractDueAt: h(48), internalDueAt: h(48), contractState: "ON_TRACK", usedPercent: 20 });
    expect(sla([], [], 10, { slaClock: undefined })).toEqual(sla([], [], 10));
  });
  it("ลูกค้ายืนยันเลื่อนหลายครั้ง: สัญญานับจากนัดล่าสุด ภายในนับจากนัดแรก", () => {
    const s = sla([ap(1, 10), ap(2, 30, ok(5)), ap(3, 100, { ...ok(29), status: "ACTIVE" })], [], 60);
    expect(s).toMatchObject({ contractDueAt: h(148), contractState: "ON_TRACK", usedPercent: 0, internalDueAt: h(58), internalState: "BREACHED" });
  });
  it("แบบภายในรอตรวจหรือตีกลับ: นับตามนัดเดิม · รับรองแล้วจึงนับจากนัดใหม่", () => {
    const at = (result: "PENDING" | "ACCEPTED" | "REJECTED") => sla([ap(1, 10, ok(1)), ap(2, 80, { status: "ACTIVE", review: { result } })], [], 60).contractDueAt;
    expect([at("PENDING"), at("REJECTED"), at("ACCEPTED")]).toEqual([h(58), h(58), h(128)]);
  });
  it("ส่งให้ลูกค้ายืนยันแต่ยังไม่ยืนยัน หรือนัดที่ยกเลิก ไม่มีผลต่อสัญญา", () => {
    expect(sla([ap(1, 80, { mode: "CONFIRMED", status: "ACTIVE" }), ap(2, 90, { ...ok(2), status: "CANCELLED" })], [], 10).contractDueAt).toBe(h(48));
  });
});

describe("ช่วงหยุดนับ", () => {
  it("หักช่วงหยุดที่มีหลักฐาน ไม่หักจากภายใน", () => {
    expect(sla([], [pause(10, 20)], 30)).toMatchObject({ contractDueAt: h(58), internalDueAt: h(48), usedPercent: 41 });
    expect(sla([], [pause(10, 20, [])], 30).contractDueAt).toBe(h(48));
  });
  it("กำลังหยุด: สถานะหยุดนับ เปอร์เซ็นต์ค้าง กำหนดเลื่อนตามเวลา", () => {
    expect(sla([], [pause(24)], 100)).toMatchObject({ contractState: "PAUSED", usedPercent: 50, contractDueAt: h(124) });
  });
  it("หยุดหลังเลยกำหนดแล้วไม่ช่วย · ช่วงซ้อนกันไม่นับซ้ำ · ก่อนจุดเริ่มนับไม่นับ", () => {
    expect(sla([], [pause(50)], 60)).toMatchObject({ contractState: "BREACHED", contractDueAt: h(48) });
    expect(sla([], [pause(10, 20), pause(15, 25)], 30).contractDueAt).toBe(h(63));
    expect(sla([ap(1, 20, ok(1))], [pause(5, 25)], 30).contractDueAt).toBe(h(73));
  });
});

describe("สถานะ", () => {
  it("เตือนที่ 80% และเกินกำหนดเมื่อเลยเวลา", () => {
    expect([38, 39, 48, 49].map((n) => sla([], [], n).contractState)).toEqual(["ON_TRACK", "AT_RISK", "AT_RISK", "BREACHED"]);
  });
  it("แก้เสร็จแล้วดูจากเวลาเสร็จ ไม่ใช่เวลาปัจจุบัน · เก่าที่ไม่มีเวลาเสร็จไม่แสดงผล", () => {
    expect(sla([], [], 500, { status: "CLOSED", finishedAt: h(47) }).contractState).toBe("MET");
    expect(sla([], [], 500, { status: "RESOLVED", finishedAt: h(49) }).contractState).toBe("BREACHED");
    expect(sla([], [], 500, { status: "CLOSED" })).toBeUndefined();
  });
  it("ปิดแบบรอติดตามยังนับต่อ · ยกเลิกไม่มี SLA · ไม่รู้ความเร่งด่วนใช้ปกติ", () => {
    expect(sla([], [], 60, { status: "CLOSED_FOLLOWUP", finishedAt: h(5) }).contractState).toBe("BREACHED");
    expect(sla([], [], 60, { status: "CANCELLED" })).toBeUndefined();
    expect(sla([], [], 1, { priority: "X" }).contractDueAt).toBe(h(48));
    expect(sla([], [], 1, { priority: "URGENT" }).contractDueAt).toBe(h(4));
  });
  it("เรียงกระดาน: เกินกำหนด → ใกล้ครบ → หยุดนับ → ไม่มี SLA", () => {
    const list = [undefined, sla([], [pause(1)], 5), sla([], [], 5), sla([], [], 60), sla([], [], 5, { priority: "URGENT", reportedAt: h(4), slaClock: undefined })];
    expect([...list].sort(compareSla)).toEqual([list[3], list[4], list[2], list[1], undefined].filter(Boolean).concat(undefined as never));
  });
});

describe("วันที่และตั้งค่า", () => {
  it("เวลานัดตามเขตเวลาบริษัท", () => {
    expect(plannedStartIso("2026-12-05", "10:30", "Asia/Bangkok")).toBe("2026-12-05T03:30:00.000Z");
    expect(plannedStartIso("2026-12-05", "", "Asia/Bangkok")).toBe("2026-12-04T17:00:00.000Z");
    expect(plannedStartIso("", "10:30", "Asia/Bangkok")).toBe("");
  });
  it("กลุ่มงานวันนี้ใช้วันตามเขตเวลาบริษัท (01:00 น. ไทย = เมื่อวานใน UTC)", () => {
    const now = Date.parse("2026-12-04T18:00:00Z");
    const b = (d?: string) => todayBucket(d, undefined, now, "Asia/Bangkok");
    expect([b("2026-12-04"), b("2026-12-05"), b("2026-12-06"), b()]).toEqual(["OVERDUE", "TODAY", "UPCOMING", "UNSCHEDULED"]);
    expect(todayBucket("2026-12-06", sla([], [], 60), now, "Asia/Bangkok")).toBe("OVERDUE");
  });
  it("ตั้งค่าที่ว่างหรือผิดใช้ค่าเริ่มต้น ค่าที่ถูกใช้ตามที่ตั้ง", () => {
    expect(resolveFieldServiceSettings(undefined)).toEqual(FIELD_SERVICE_DEFAULTS);
    expect(resolveFieldServiceSettings({ rescheduleAlertCount: 0, slaWarnPercents: [90, "x"], dailyDigestTime: "25:00", defaultReportLevel: "ALL" })).toEqual(FIELD_SERVICE_DEFAULTS);
    expect(resolveFieldServiceSettings({ rescheduleAlertCount: 5, slaWarnPercents: [90, 60], defaultReportLevel: "DETAIL" })).toMatchObject({ rescheduleAlertCount: 5, slaWarnPercents: [60, 90], defaultReportLevel: "DETAIL" });
  });
});
