import { describe, expect, it } from "vitest";
import { depreciationForPeriod, depreciationSummary } from "@/lib/depreciation";

const asset = (over = {}) => ({ purchasePrice: 1000, salvageValue: 0, usefulLifeYears: 3, status: "active", ...over }); // 27.777… ต่อเดือน

describe("ค่าเสื่อมราคาประจำงวด", () => {
  it("ยอดรวมเท่ากับผลบวกของยอดรายตัวที่ปัดแล้ว", () => {
    expect(depreciationForPeriod(asset(), "2026-12")).toBe(27.78);
    expect(depreciationSummary([asset(), asset(), asset()], "2026-12")).toEqual({ count: 3, amount: 83.34, bookValue: 3000, bookValueAfter: 2916.66 });
  });
  it("ไม่นับสินทรัพย์ที่ลบแล้ว และไม่คิดซ้ำงวดที่ประมวลผลไปแล้ว", () => {
    const r = depreciationSummary([asset({ isDeleted: true }), asset({ lastDepreciationPeriod: "2026-12" }), asset()], "2026-12");
    expect(r).toMatchObject({ count: 1, amount: 27.78, bookValue: 2000 });
  });
});
