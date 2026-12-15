import { describe, expect, it } from "vitest";
import { FREQUENT_MAX, frequentValues, rankByUsage, recordUse, usageFieldKey, type UsageStore } from "@/lib/choice-usage";

const opts = (...vs: string[]) => vs.map((v) => ({ value: v, label: v || "ไม่ระบุ" }));
const useMany = (store: UsageStore, field: string, v: string, times: number, t0 = 1) => {
  let s = store;
  for (let i = 0; i < times; i++) s = recordUse(s, field, v, t0 + i);
  return s;
};

describe("choice-usage", () => {
  it("ชื่อช่องแทนรหัสเอกสารใน URL ด้วย :id (ใบต่างกันใช้สถิติเดียวกัน)", () => {
    expect(usageFieldKey("/sales/orders/SO2026-0012", "ลูกค้า")).toBe("/sales/orders/:id|ลูกค้า");
    expect(usageFieldKey("/sales/orders/SO2026-0099", "ลูกค้า")).toBe(usageFieldKey("/sales/orders/SO2026-0012", "ลูกค้า"));
    expect(usageFieldKey("/finance/receipts/new", " วิธีรับ ")).toBe("/finance/receipts/new|วิธีรับ");
  });

  it("เลือกครั้งเดียวยังไม่ยกขึ้น เลือกตั้งแต่ 2 ครั้งขึ้นบนสุด ที่เหลือคงลำดับเดิม", () => {
    let s = recordUse({}, "f", "C", 1);
    expect(rankByUsage(opts("A", "B", "C", "D"), (o) => o.value, s.f).items.map((o) => o.value)).toEqual(["A", "B", "C", "D"]);
    s = recordUse(s, "f", "C", 2);
    const r = rankByUsage(opts("A", "B", "C", "D"), (o) => o.value, s.f);
    expect(r.items.map((o) => o.value)).toEqual(["C", "A", "B", "D"]);
    expect(r.frequentCount).toBe(1);
    expect(r.frequentEnd).toBe(0);
  });

  it("เรียงตามจำนวนครั้ง เท่ากันเอาที่เลือกล่าสุดก่อน", () => {
    let s = useMany({}, "f", "B", 3, 1);
    s = useMany(s, "f", "D", 2, 10);
    s = useMany(s, "f", "A", 2, 20);
    expect(frequentValues(s.f)).toEqual(["B", "A", "D"]);
  });

  it("ตัวเลือกค่าว่างที่อยู่บนสุดคงอยู่บนสุด", () => {
    const s = useMany({}, "f", "C", 2);
    const r = rankByUsage(opts("", "A", "B", "C"), (o) => o.value, s.f);
    expect(r.items.map((o) => o.value)).toEqual(["", "C", "A", "B"]);
    expect(r.frequentEnd).toBe(1);
  });

  it("ค่าที่เคยเลือกแต่ไม่มีในรายการแล้ว ไม่แสดง และไม่ทำให้รายการหาย", () => {
    const s = useMany({}, "f", "X", 5);
    const r = rankByUsage(opts("A", "B"), (o) => o.value, s.f);
    expect(r.items.map((o) => o.value)).toEqual(["A", "B"]);
    expect(r.frequentCount).toBe(0);
  });

  it(`ยกขึ้นไม่เกิน ${FREQUENT_MAX} รายการ และแต่ละช่องนับแยกกัน`, () => {
    let s: UsageStore = {};
    for (const v of ["A", "B", "C", "D", "E", "F", "G"]) s = useMany(s, "f", v, 2);
    expect(frequentValues(s.f)).toHaveLength(FREQUENT_MAX);
    expect(frequentValues(s.other)).toEqual([]);
    expect(recordUse(s, "f", "", 1)).toBe(s);
  });
});
