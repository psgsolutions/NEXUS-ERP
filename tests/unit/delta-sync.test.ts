import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeCache, encodeCache, FULL_RELOAD_MS, isDeltaPath, OVERLAP_MS, startDeltaSync, type DeltaCache, type DeltaDoc } from "@/lib/delta-sync";

class Stamp {
  constructor(public seconds: number, public nanoseconds: number) {}
  toMillis() { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
}
const at = (ms: number) => new Stamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
const P = (id: string, ms: number, extra: Record<string, any> = {}): DeltaDoc => ({ id, data: { companyId: "A", updatedAt: at(ms), ...extra } });
const NOW = 1_800_000_000_000;
const flush = () => vi.advanceTimersByTimeAsync(0);

/** ฐานข้อมูลและที่เก็บในเครื่องจำลอง: นับจำนวนเอกสารที่อ่าน */
function rig(server: DeltaDoc[], cache: DeltaCache | null = null, over: Record<string, any> = {}) {
  const s = { cache, reads: 0, full: 0, all: 0, stops: 0, since: -1, emits: [] as any[], next: (_: DeltaDoc[]) => {}, fail: (_: any) => {} };
  const stop = startDeltaSync({
    now: () => Date.now(),
    readCache: async () => s.cache,
    writeCache: async (c) => { s.cache = c; },
    clearCache: async () => { s.cache = null; },
    fetchAll: async () => { s.full++; s.reads += server.length; return server; },
    listenSince: (since, next, fail) => {
      s.since = since; s.next = next; s.fail = fail;
      const hit = server.filter((d) => d.data.updatedAt instanceof Stamp && d.data.updatedAt.toMillis() > since);
      s.reads += hit.length;
      next(hit);
      return () => { s.stops++; };
    },
    listenAll: () => { s.all++; return () => { s.stops++; }; },
    accept: (d) => d.companyId === "A",
    emit: (e) => s.emits.push(e),
    ...over,
  });
  return { s, stop, ids: () => (s.emits.filter((e) => e.data).at(-1)?.data || []).map((r: any) => r.id).sort() };
}

describe("โหลดเฉพาะส่วนที่เปลี่ยน", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); });
  const many = Array.from({ length: 2000 }, (_, i) => P(`p${i}`, NOW - 10 * 86400_000 + i * 60_000));

  it("ใช้กับสินค้าเท่านั้น", () => {
    expect(isDeltaPath("companies/A/products")).toBe(true);
    expect(isDeltaPath("groups/G/products")).toBe(true);
    expect(isDeltaPath("products")).toBe(false);
    expect(isDeltaPath("companies/A/products/p1/history")).toBe(false);
    expect(isDeltaPath("companies/A/invoices")).toBe(false);
  });

  it("ครั้งแรกอ่านทั้งชุดแล้วเก็บ · เปิดใหม่อ่านเฉพาะที่เปลี่ยน และเห็นข้อมูลล่าสุดครบ", async () => {
    const a = rig(many);
    await flush();
    expect(a.ids()).toHaveLength(2000);
    expect(a.s.full).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    a.stop();

    const server = [...many.slice(1), P("p0", NOW - 3600_000, { stock: 9 }), P("new", NOW - 1800_000)];
    const b = rig(server, a.s.cache);
    await flush();
    expect(b.s.full).toBe(0);
    expect(b.s.reads).toBeLessThanOrEqual(4); // เดิมอ่าน 2,001
    expect(b.ids()).toHaveLength(2001);
    expect(b.s.emits).toHaveLength(1);
    expect(b.s.emits[0].data.find((r: any) => r.id === "p0").stock).toBe(9);
  });

  it("ไม่แสดงข้อมูลเก่าในเครื่องก่อนได้ส่วนที่เปลี่ยนจากฐานข้อมูล", async () => {
    const r = rig([], { docs: [P("p1", NOW - 5000)], cursor: NOW - 5000, fullAt: NOW - 1000 }, { listenSince: (since: number, next: any) => { r.s.since = since; r.s.next = next; return () => {}; } });
    await flush();
    expect(r.s.emits).toEqual([]);
    expect(r.s.since).toBe(NOW - 5000 - OVERLAP_MS);
    r.s.next([]);
    expect(r.ids()).toEqual(["p1"]);
  });

  it("เพิ่ม แก้ และลบระหว่างเปิดหน้าอยู่ แสดงทันที · รายการเดิมที่ฟังซ้ำไม่ทำให้หน้าจอวาดใหม่", async () => {
    const r = rig([P("p1", NOW - 9000), P("p2", NOW - 8000), P("x", NOW - 8000, { companyId: "B" })]);
    await flush();
    expect(r.ids()).toEqual(["p1", "p2"]);
    const n = r.s.emits.length;
    r.s.next([P("p2", NOW - 8000)]);
    expect(r.s.emits).toHaveLength(n);
    r.s.next([P("p3", NOW), P("p1", NOW, { isDeleted: true })]);
    expect(r.ids()).toEqual(["p2", "p3"]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.s.cache!.docs.map((d) => d.id).sort()).toEqual(["p2", "p3"]);
    expect(r.s.cache!.cursor).toBe(NOW);
  });

  it("ลบจากเครื่องอื่นระหว่างที่ปิดหน้าไว้: ไม่กลับมาแสดง", async () => {
    const r = rig([P("p1", NOW - 10, { isDeleted: true })], { docs: [P("p1", NOW - 5000), P("p2", NOW - 5000)], cursor: NOW - 5000, fullAt: NOW - 1000 });
    await flush();
    expect(r.ids()).toEqual(["p2"]);
  });

  it("ข้อมูลที่เก็บไว้เก่าเกินกำหนด หรือเวลาเครื่องเพี้ยนไปอนาคต = อ่านทั้งชุดใหม่", async () => {
    for (const fullAt of [NOW - FULL_RELOAD_MS, NOW + 60_000]) {
      const r = rig([P("p9", NOW)], { docs: [P("p1", NOW - 5000)], cursor: NOW - 5000, fullAt });
      await flush();
      expect(r.s.full).toBe(1);
      expect(r.ids()).toEqual(["p9"]);
      r.stop();
    }
  });

  it("อ่านที่เก็บไว้ไม่ได้ = อ่านทั้งชุด · อ่านทั้งชุดไม่สำเร็จ = กลับไปฟังแบบเดิม", async () => {
    const a = rig([P("p1", NOW)], null, { readCache: async () => { throw new Error("x"); } });
    await flush();
    expect(a.ids()).toEqual(["p1"]);
    const b = rig([], null, { fetchAll: async () => { throw new Error("offline"); } });
    await flush();
    expect(b.s.all).toBe(1);
    b.stop();
    expect(b.s.stops).toBe(1);
  });

  it("ถูกถอนสิทธิ์ = แจ้งข้อผิดพลาดและลบข้อมูลในเครื่อง · หยุดแล้วไม่เขียนหรือแสดงอะไรอีก", async () => {
    const r = rig([P("p1", NOW)]);
    await flush();
    r.s.fail(Object.assign(new Error("no"), { code: "permission-denied" }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(r.s.emits.at(-1).error).toBeInstanceOf(Error);
    expect(r.s.cache).toBeNull();

    const q = rig([P("p1", NOW)]);
    await flush();
    q.stop();
    const n = q.s.emits.length;
    q.s.next([P("p2", NOW + 1)]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(q.s.emits).toHaveLength(n);
    expect(q.s.cache).toBeNull();
  });

  it("เก็บและคืนค่าครบ รวม Timestamp ที่ซ้อนอยู่ · ชนิดที่คืนไม่ได้ไม่เก็บ", () => {
    const c: DeltaCache = { docs: [P("p1", NOW + 7, { lots: [{ at: at(NOW), q: 1.5 }], note: null, name: "สาย" })], cursor: NOW + 7, fullAt: NOW };
    const back = decodeCache(encodeCache(c), (s, n) => new Stamp(s, n))!;
    expect(back).toEqual(c);
    expect(back.docs[0].data.lots[0].at.toMillis()).toBe(NOW);
    class Ref { path = "a/b"; }
    expect(() => encodeCache({ ...c, docs: [{ id: "x", data: { r: new Ref() } }] })).toThrow();
    expect(decodeCache("{}", (s, n) => new Stamp(s, n))).toBeNull();
  });
});

it("ทุกจุดที่เขียนสินค้าโดยตรงต้องตั้ง updatedAt (ไม่อย่างนั้นเครื่องที่เก็บข้อมูลไว้จะไม่เห็นการแก้)", () => {
  const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.ts$/.test(e.name) ? [path.join(d, e.name)] : []));
  const bad: string[] = [];
  let found = 0;
  for (const f of ["src/app/api", "src/lib", "src/services"].flatMap(files)) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/(?:companies|groups)\/\$\{[^}]+\}\/products\/\$\{[^}]+\}`\)(?:\.(?:set|update)\(|, \{)/g)) {
      found++;
      if (!/updatedAt/.test(src.slice(m.index, m.index! + 900).split(/merge: true|\);\r?\n/)[0])) bad.push(`${f}: ${m[0]}`);
    }
  }
  expect(found).toBeGreaterThanOrEqual(6);
  expect(bad).toEqual([]);
});
