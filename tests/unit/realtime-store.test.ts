import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRealtimeStore, currentSnap, LOADING_SNAP, type RealtimeStart } from "@/lib/realtime-store";

/** listener จำลอง: นับจำนวนครั้งที่เริ่ม/หยุด (เริ่มหนึ่งครั้ง = อ่านทั้ง collection หนึ่งรอบ) */
function fake() {
  const log = { starts: 0, stops: 0, emit: null as null | ((p: any) => void) };
  const start: RealtimeStart = (emit) => { log.starts++; log.emit = emit; return () => { log.stops++; }; };
  return { log, start };
}
const MIN = 60_000;

describe("ที่เก็บ listener ใช้ร่วมกัน", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("คอมโพเนนต์สองตัวขอข้อมูลเดียวกัน = listener เดียว และได้ข้อมูลเดียวกัน", () => {
    const s = createRealtimeStore(30 * MIN), f = fake();
    const got: any[] = [];
    const a = s.acquire("products", f.start, (x) => got.push(["a", x.data.length]));
    const b = s.acquire("products", f.start, (x) => got.push(["b", x.data.length]));
    expect(f.log.starts).toBe(1);
    expect(a.state.loading).toBe(true);
    f.log.emit!({ data: [{ id: 1 }, { id: 2 }], loading: false });
    expect(got).toEqual([["a", 2], ["b", 2]]);
    expect(b.state).toBe(a.state);
  });

  it("เปลี่ยนหน้าแล้วกลับมาภายใน 30 นาที = ไม่เริ่ม listener ใหม่ (ไม่อ่านใหม่) และเห็นข้อมูลเดิมทันที", () => {
    const s = createRealtimeStore(30 * MIN), f = fake();
    const a = s.acquire("products", f.start, () => {});
    f.log.emit!({ data: [{ id: 1 }], loading: false });
    a.release();
    vi.advanceTimersByTime(29 * MIN);
    expect(f.log.stops).toBe(0);
    const b = s.acquire("products", f.start, () => {});
    expect(f.log.starts).toBe(1);
    expect(b.state.data).toHaveLength(1);
    expect(b.state.loading).toBe(false);
  });

  it("ไม่มีใครใช้เกิน 30 นาที = หยุด listener (ไม่รับการเปลี่ยนแปลงไปเรื่อย ๆ) · กลับมาอีกครั้งเริ่มใหม่", () => {
    const s = createRealtimeStore(30 * MIN), f = fake();
    s.acquire("products", f.start, () => {}).release();
    vi.advanceTimersByTime(31 * MIN);
    expect(f.log.stops).toBe(1);
    expect(s.has("products")).toBe(false);
    s.acquire("products", f.start, () => {});
    expect(f.log.starts).toBe(2);
  });

  it("ปล่อยแล้วกลับมาก่อนหมดเวลา ตัวจับเวลาเดิมต้องไม่ปิด listener ที่กำลังใช้", () => {
    const s = createRealtimeStore(30 * MIN), f = fake();
    s.acquire("p", f.start, () => {}).release();
    vi.advanceTimersByTime(20 * MIN);
    const b = s.acquire("p", f.start, () => {});
    vi.advanceTimersByTime(20 * MIN);
    expect(f.log.stops).toBe(0);
    b.release();
    vi.advanceTimersByTime(31 * MIN);
    expect(f.log.stops).toBe(1);
  });

  it("listener ที่ล้มเหลว (สิทธิ์ไม่พอ) ไม่ถูกเก็บไว้ — ครั้งต่อไปลองใหม่", () => {
    const s = createRealtimeStore(30 * MIN), f = fake();
    const a = s.acquire("x", f.start, () => {});
    f.log.emit!({ loading: false, error: new Error("permission-denied") });
    a.release();
    expect(f.log.stops).toBe(1);
    expect(s.has("x")).toBe(false);
    s.acquire("x", f.start, () => {});
    expect(f.log.starts).toBe(2);
  });

  it("ปล่อยซ้ำสองครั้งไม่ทำให้ผู้ใช้รายอื่นหลุด", () => {
    const s = createRealtimeStore(30 * MIN), f = fake();
    const a = s.acquire("p", f.start, () => {});
    s.acquire("p", f.start, () => {});
    a.release(); a.release();
    vi.advanceTimersByTime(60 * MIN);
    expect(f.log.stops).toBe(0);
  });

  it("key ต่างกัน (คนละบริษัท/คนละเงื่อนไข) แยก listener · reset ล้างทั้งหมด (ออกจากระบบ)", () => {
    const s = createRealtimeStore(30 * MIN), f = fake();
    s.acquire("u1|products|A", f.start, () => {});
    s.acquire("u1|products|B", f.start, () => {});
    expect(f.log.starts).toBe(2);
    s.reset();
    expect(f.log.stops).toBe(2);
    expect(s.size()).toBe(0);
    expect(s.peek("u1|products|A")).toBeUndefined();
  });

  it("ttl 0 = ปิดทันทีเมื่อไม่มีผู้ใช้ (พฤติกรรมเดิม)", () => {
    const s = createRealtimeStore(0), f = fake();
    s.acquire("p", f.start, () => {}).release();
    expect(f.log.stops).toBe(1);
  });

  it("start ที่ throw ไม่ทิ้งรายการค้างในที่เก็บ", () => {
    const s = createRealtimeStore(30 * MIN);
    expect(() => s.acquire("p", () => { throw new Error("boom"); }, () => {})).toThrow("boom");
    expect(s.has("p")).toBe(false);
  });
});

describe("สถานะของรอบ render ปัจจุบัน (currentSnap)", () => {
  const done = { data: [{ id: "old" }], loading: false, error: null };
  const none = () => undefined;

  it("ไม่ได้ขอข้อมูล = ไม่รอโหลด และไม่มีข้อมูลเดิมค้าง", () => {
    expect(currentSnap({ key: "a", snap: done }, "", false, none)).toMatchObject({ data: [], loading: false });
  });
  it("ขอข้อมูลแต่ยังไม่รู้บริษัท = กำลังโหลด", () => {
    expect(currentSnap({ key: "", snap: done }, "", true, none)).toBe(LOADING_SNAP);
  });
  it("เพิ่งรู้ว่าต้องอ่าน collection ไหน = กำลังโหลดทันทีในรอบนั้น (เดิมหลุดเป็นโหลดเสร็จหนึ่งรอบ)", () => {
    const before = currentSnap({ key: "", snap: LOADING_SNAP }, "", false, none);
    expect(before.loading).toBe(false);
    expect(currentSnap({ key: "", snap: before }, "groups/g/products", true, none).loading).toBe(true);
  });
  it("สลับบริษัท = ไม่เห็นข้อมูลของบริษัทเดิม", () => {
    expect(currentSnap({ key: "c1", snap: done }, "c2", true, none)).toMatchObject({ data: [], loading: true });
  });
  it("key เดิมใช้ค่าที่ถืออยู่ · key ใหม่ที่มีเก็บไว้แล้วใช้ได้เลย ไม่กะพริบ", () => {
    const cached = { data: [{ id: "new" }], loading: false, error: null };
    expect(currentSnap({ key: "c1", snap: done }, "c1", true, none)).toBe(done);
    expect(currentSnap({ key: "c1", snap: done }, "c2", true, (k) => (k === "c2" ? cached : undefined))).toBe(cached);
  });
});
