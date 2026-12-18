import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createOptimistic, createUndoQueue, isHorizontalDrag, passwordStrength, PULL_TRIGGER, pullDistance, SWIPE_OPEN, swipeOffset, swipeSettle } from "@/lib/micro-interactions";

describe("passwordStrength", () => {
  it("สั้นกว่าเกณฑ์ของระบบใช้ไม่ได้ · ยาวพอใช้ได้แม้คะแนนต่ำ", () => {
    expect(passwordStrength("")).toMatchObject({ score: 0, acceptable: false });
    expect(passwordStrength("Ab1!xyz")).toMatchObject({ score: 1, acceptable: false });
    expect(passwordStrength("aaaaaaaaaaaa")).toMatchObject({ score: 1, acceptable: true });
    expect(passwordStrength("Password1234!").score).toBe(2);
  });
  it("ยิ่งหลากหลายและยาวยิ่งคะแนนสูง", () => {
    expect(passwordStrength("kxwmtrbz").score).toBe(1);
    expect(passwordStrength("kxwm7rbz").score).toBe(2);
    expect(passwordStrength("Kxwm7rbz").score).toBe(3);
    expect(passwordStrength("Kxwm7rbz!tyu")).toMatchObject({ score: 4, label: "แข็งแรง", hint: "" });
  });
});

describe("ปัดและดึง", () => {
  it("เลื่อนขึ้นลงไม่นับเป็นปัด และปัดไม่เกินความกว้างปุ่ม", () => {
    expect(isHorizontalDrag(20, 30)).toBe(false);
    expect(isHorizontalDrag(40, 10)).toBe(true);
    expect(swipeOffset(-500, { left: false, right: true })).toBe(-SWIPE_OPEN);
    expect(swipeOffset(500, { left: false, right: true })).toBe(0);
  });
  it("ปัดไม่ถึงครึ่งปิดกลับ", () => {
    expect(swipeSettle(-20, { left: true, right: true })).toBeNull();
    expect(swipeSettle(-50, { left: true, right: true })).toBe("right");
    expect(swipeSettle(50, { left: false, right: true })).toBeNull();
    expect(pullDistance(-5)).toBe(0);
    expect(pullDistance(9999)).toBe(PULL_TRIGGER * 1.5);
  });
});

describe("เลิกทำ", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it("ครบเวลาส่งครั้งเดียว · เลิกทำแล้วไม่ส่ง", async () => {
    const q = createUndoQueue(), commit = vi.fn(), undo = vi.fn(), commit2 = vi.fn();
    const a = q.push("ซ่อน ก", { commit, undo }, 1000);
    q.push("ซ่อน ข", { commit: commit2 }, 1000);
    expect(q.snapshot()).toHaveLength(2);
    expect(q.snapshot()).toBe(q.snapshot());
    q.undo(a); q.undo(a);
    await vi.advanceTimersByTimeAsync(1500);
    expect([commit, undo, commit2].map((f) => f.mock.calls.length)).toEqual([0, 1, 1]);
    expect(q.snapshot()).toHaveLength(0);
  });
  it("ปิดแถบส่งทันทีและไม่ส่งซ้ำ · ส่งไม่สำเร็จคืนหน้าจอและแจ้ง", async () => {
    const err = vi.fn(), undo = vi.fn(), q = createUndoQueue(err), commit = vi.fn().mockRejectedValue(new Error("ไม่มีสิทธิ์"));
    await q.commit(q.push("x", { commit, undo }, 1000));
    await vi.advanceTimersByTimeAsync(2000);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(err).toHaveBeenCalledWith("ไม่มีสิทธิ์");
  });
  it("key ซ่อนจนกว่าจะเลิกทำหรือส่งไม่สำเร็จ · ส่งสำเร็จซ่อนต่อ · สั่งซ้ำไม่ได้", async () => {
    const q = createUndoQueue(), commit = vi.fn();
    const a = q.push("ก", { key: "p:1", commit }, 1000);
    expect(q.push("ก ซ้ำ", { key: "p:1", commit }, 1000)).toBe(-1);
    expect([q.hidden().has("p:1"), q.hidden() === q.hidden(), q.snapshot().length]).toEqual([true, true, 1]);
    q.undo(a);
    expect(q.hidden().size).toBe(0);
    q.push("ก", { key: "p:1", commit }, 1000);
    q.push("ข", { key: "p:2", commit: () => Promise.reject(new Error("รับเรื่องแล้ว")) }, 1000);
    const seen: number[] = [];
    q.subscribe(() => seen.push(q.hidden().size));
    await vi.advanceTimersByTimeAsync(1500);
    expect(commit).toHaveBeenCalledTimes(1);
    expect([...q.hidden()]).toEqual(["p:1"]);
    expect(seen.at(-1)).toBe(1);
  });
});

describe("แสดงผลทันที", () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  it("กดรัว ๆ ส่งค่าแรกกับค่าสุดท้าย", async () => {
    const save = vi.fn().mockImplementation(tick), view = vi.fn();
    const o = createOptimistic<number>(0, save, view);
    o.set(1); o.set(2); o.set(3);
    expect(view).toHaveBeenLastCalledWith({ value: 3, pending: true, error: "" });
    await tick(); await tick(); await tick();
    expect(save.mock.calls.flat()).toEqual([1, 3]);
    expect(view).toHaveBeenLastCalledWith({ value: 3, pending: false, error: "" });
  });
  it("ล้มเหลวกลับเป็นค่าที่บันทึกล่าสุด และไม่วนส่งซ้ำ", async () => {
    const save = vi.fn().mockRejectedValue(new Error("เน็ตหลุด")), view = vi.fn();
    const o = createOptimistic<boolean>(false, save, view);
    o.set(true);
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    expect(view).toHaveBeenLastCalledWith({ value: false, pending: false, error: "เน็ตหลุด" });
  });
  it("ค่าจาก server ไม่ทับค่าที่กำลังบันทึก", async () => {
    const view = vi.fn();
    const o = createOptimistic<string>("a", () => tick() as Promise<void>, view);
    o.set("b"); o.sync("a"); o.sync("z");
    await tick(); await tick();
    expect(view).toHaveBeenLastCalledWith({ value: "b", pending: false, error: "" });
    o.sync("c");
    expect(view).toHaveBeenLastCalledWith({ value: "c", pending: false, error: "" });
  });
});
