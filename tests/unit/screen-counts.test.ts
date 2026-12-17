import { describe, expect, it } from "vitest";
import { sumCounts } from "@/lib/dashboard-metrics";
import { layoutCounts, type ZoneDef } from "@/lib/warehouse-location";

describe("จำนวนนับที่หน้าจอเรียกจาก lib", () => {
  it("sumCounts รวมจำนวนและข้ามค่าที่ไม่ใช่ตัวเลข", () => {
    expect(sumCounts([{ total: 2 }, { total: 3 }, { total: NaN }], (x) => x.total)).toBe(5);
    expect(sumCounts([], () => 1)).toBe(0);
  });

  it("layoutCounts นับโซน ชั้นวาง ตำแหน่ง และตำแหน่งที่มีสินค้าเฉพาะคลังนี้", () => {
    const zones: ZoneDef[] = [
      { code: "A", racks: [{ code: "R1", levels: 3, bins: 4 }, { code: "R2", levels: 2, bins: 5 }] },
      { code: "B", racks: [] },
    ];
    const stock = { "WH1-A-R1-L1-B01": {}, "WH1-A-R2-L2-B05": {}, "WH2-A-R1-L1-B01": {} };
    expect(layoutCounts(zones, "WH1", stock)).toEqual({ zones: 2, racks: 2, locations: 22, occupied: 2 });
  });
});
