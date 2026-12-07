import { describe, expect, it } from "vitest";
import { IDLE_LIMIT, IDLE_WARN, idleRemaining } from "@/lib/session-guard";

describe("ปล่อยหน้าจอทิ้งไว้ 30 นาที → ออกจากระบบ", () => {
  it("30 นาที เตือนล่วงหน้า 2 นาที", () => {
    expect(IDLE_LIMIT).toBe(30 * 60_000);
    expect(IDLE_WARN).toBe(2 * 60_000);
  });
  it("เหลือเวลา = 30 นาที − เวลาที่ไม่มีการใช้งาน (ไม่ติดลบ) · ยังไม่เคยบันทึก = เต็มเวลา", () => {
    const now = 10_000_000_000;
    expect(idleRemaining(now, now - 10 * 60_000)).toBe(20 * 60_000);
    expect(idleRemaining(now, now - 29 * 60_000)).toBeLessThanOrEqual(IDLE_WARN);
    expect(idleRemaining(now, now - 31 * 60_000)).toBe(0);
    expect(idleRemaining(now, now - 5 * 3600_000)).toBe(0); // เครื่องหลับนาน
    expect(idleRemaining(now, 0)).toBe(IDLE_LIMIT);
  });
});

import { idleExempt } from "@/lib/session-guard";
describe("เครื่อง POS ไม่ออกอัตโนมัติ", () => {
  it("ยกเว้นเฉพาะหน้าขาย POS", () => {
    expect(idleExempt("/pos")).toBe(true);
    expect(idleExempt("/pos/x")).toBe(true);
    expect(idleExempt("/possible")).toBe(false);
    expect(idleExempt("/sales")).toBe(false);
    expect(idleExempt(null)).toBe(false);
  });
});

import { afterEach, beforeEach } from "vitest";
import { IDLE_CHOICES, idleLimitMs, idleMinutes, setIdleMinutes } from "@/lib/session-guard";

describe("ผู้ใช้ปรับเวลาหรือปิดการออกอัตโนมัติของตัวเอง", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  });
  afterEach(() => { delete (globalThis as any).localStorage; });

  it("ยังไม่เคยตั้ง = 30 นาที · ตั้งแล้วจำแยกตามผู้ใช้", () => {
    expect(idleMinutes("u1")).toBe(30);
    setIdleMinutes("u1", 120);
    expect(idleMinutes("u1")).toBe(120);
    expect(idleLimitMs("u1")).toBe(120 * 60_000);
    expect(idleMinutes("u2")).toBe(30);
  });
  it("ปิด (0) = ไม่มีวันหมดเวลา", () => {
    setIdleMinutes("u1", 0);
    expect(idleLimitMs("u1")).toBe(0);
    const now = 10_000_000_000;
    expect(idleRemaining(now, now - 30 * 24 * 3600_000, idleLimitMs("u1"))).toBe(Infinity);
  });
  it("เวลาที่เหลือคิดตามค่าที่ตั้ง", () => {
    const now = 10_000_000_000;
    expect(idleRemaining(now, now - 45 * 60_000, 60 * 60_000)).toBe(15 * 60_000);
    expect(idleRemaining(now, now - 20 * 60_000, 15 * 60_000)).toBe(0);
  });
  it("ค่าที่ไม่อยู่ในตัวเลือกไม่ถูกบันทึก และค่าที่เสียในเครื่องกลับเป็น 30 นาที", () => {
    setIdleMinutes("u1", 99999);
    expect(idleMinutes("u1")).toBe(30);
    for (const bad of ["abc", "-5", "7", ""]) { store.set("nx_idle_minutes:u1", bad); expect(idleMinutes("u1")).toBe(30); }
    expect([...IDLE_CHOICES]).toContain(0);
  });
});
