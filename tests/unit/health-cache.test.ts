import { describe, expect, it } from "vitest";
import { FAIL_TTL_MS, createHealthCache } from "@/lib/health-cache";

type R = { ok: boolean; latencyMs: number; error?: string };

describe("แคชผลตรวจฐานข้อมูล", () => {
  it("คำขอที่เข้ามาภายในอายุแคชใช้ผลเดิม ไม่อ่านฐานข้อมูลซ้ำ", async () => {
    let t = 0; const get = createHealthCache<R>(() => t);
    let reads = 0; const compute = async () => { reads++; return { ok: true, latencyMs: 20 }; };
    expect((await get(300_000, compute)).cached).toBe(false);
    t = 120_000;
    const second = await get(300_000, compute);
    expect(second.cached).toBe(true);
    expect(reads).toBe(1);
    t = 300_001;
    expect((await get(300_000, compute)).cached).toBe(false);
    expect(reads).toBe(2);
  });

  it("คำขอที่เข้ามาพร้อมกันรอผลเดียว (อ่านครั้งเดียว)", async () => {
    const get = createHealthCache<R>(() => 0);
    let reads = 0;
    const compute = () => new Promise<R>((res) => { reads++; setTimeout(() => res({ ok: true, latencyMs: 5 }), 10); });
    const all = await Promise.all([get(1000, compute), get(1000, compute), get(1000, compute)]);
    expect(reads).toBe(1);
    expect(all.every((x) => x.value.ok)).toBe(true);
  });

  it("ผลล้มเหลวหมดอายุเร็ว (15 วินาที) แม้ตั้งแคชยาว — รู้ทันเมื่อฐานข้อมูลกลับมา", async () => {
    let t = 0; const get = createHealthCache<R>(() => t);
    let state: R = { ok: false, latencyMs: 1, error: "RESOURCE_EXHAUSTED" };
    const compute = async () => state;
    expect((await get(300_000, compute)).value.ok).toBe(false);
    t = FAIL_TTL_MS - 1;
    expect((await get(300_000, compute)).cached).toBe(true);
    state = { ok: true, latencyMs: 30 };
    t = FAIL_TTL_MS + 1;
    const r = await get(300_000, compute);
    expect(r.cached).toBe(false);
    expect(r.value.ok).toBe(true);
  });

  it("เกิดข้อผิดพลาดระหว่างตรวจ: คำขอถัดไปลองใหม่ได้ (ไม่ค้างที่ผลเดิม)", async () => {
    const get = createHealthCache<R>(() => 0);
    let n = 0;
    const compute = async () => { n++; if (n === 1) throw new Error("boom"); return { ok: true, latencyMs: 1 }; };
    await expect(get(1000, compute)).rejects.toThrow("boom");
    expect((await get(1000, compute)).value.ok).toBe(true);
  });
});
