import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// เลขที่เอกสารต้องใช้เดือน/ปีตามเขตเวลาบริษัท ไม่ใช่เวลาเครื่อง server (UTC)
const tz = vi.hoisted(() => ({ value: "Asia/Bangkok" }));
const store = vi.hoisted(() => new Map<string, any>());
vi.mock("@/lib/company-settings.server", () => ({ getCompanySettings: async () => ({ timezone: tz.value }) }));
vi.mock("@/lib/firebase-admin", () => {
  const ref = (path: string) => ({ path, get: async () => ({ exists: store.has(path), data: () => store.get(path) }) });
  const tx = { get: (r: any) => r.get(), set: (r: any, v: any) => store.set(r.path, { ...store.get(r.path), ...v }) };
  return { adminDb: { doc: ref, collection: (c: string) => ({ doc: (id: string) => ref(`${c}/${id}`) }), runTransaction: (fn: any) => fn(tx) } };
});

import { adminDb } from "@/lib/firebase-admin";
import { nexusSequenceServer, nextCounterSequence, prepareSequence } from "@/lib/sequence-server";

const issue = async () => {
  const take = await prepareSequence("QT", "C1");
  return adminDb.runTransaction(async (tx) => { const seq = await take(tx); seq.commit(); return seq.number; });
};

describe("sequence-server: เดือน/ปีของเลขที่เอกสารตามเขตเวลาบริษัท", () => {
  beforeEach(() => { store.clear(); tz.value = "Asia/Bangkok"; vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); });

  it("ตี 1 วันที่ 1 ม.ค. เวลาไทย (ยังเป็น 31 ธ.ค. ใน UTC) ได้เลขเดือนใหม่และเริ่มลำดับใหม่", async () => {
    vi.setSystemTime(new Date("2026-12-31T16:59:00Z")); // 23:59 น. เวลาไทย
    expect(await issue()).toBe("QT-2612-0001");
    expect(await nexusSequenceServer("QT", "C1")).toBe("QT-2612-0002");
    vi.setSystemTime(new Date("2026-12-31T18:00:00Z"));
    expect(await issue()).toBe("QT-2701-0001");
    expect(await nexusSequenceServer("QT", "C1")).toBe("QT-2701-0002");
  });

  it("บริษัทที่ตั้งเขตเวลาอื่นใช้วันที่ของเขตนั้น", async () => {
    tz.value = "UTC";
    vi.setSystemTime(new Date("2026-12-31T18:00:00Z"));
    expect(await issue()).toBe("QT-2612-0001");
  });

  it("ตัวนับรหัสแบบปี ขึ้นปีใหม่ตามเวลาไทย", async () => {
    vi.setSystemTime(new Date("2026-12-31T18:00:00Z"));
    expect(await nextCounterSequence("CUS", "C1")).toBe(1);
    expect(store.get("counters/C1_CUS-27")?.year).toBe("27");
  });
});
