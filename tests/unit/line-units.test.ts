import { describe, expect, it } from "vitest";
import { lineUnitOptions, saleLineForUnit } from "@/lib/line-units";

const cable = {
  unit: "เมตร", baseUnit: "เมตร",
  conversions: [{ toUnit: "ขด", relativeRate: 305, relativeToUnit: "เมตร" }],
  unitPricing: { mainUnit: "ขด", mainCost: 7200, mainPrice: 9000, retailMarkupPct: 10, overrides: {} },
  pricing: { pricePOS: 33, costWAC: 23.606557 }, costPrice: 23.606557,
};
const rj45 = {
  baseUnit: "หัว",
  conversions: [
    { toUnit: "ลัง", relativeRate: 20, relativeToUnit: "กล่อง" },
    { toUnit: "แพ็ค", relativeRate: 10, relativeToUnit: "หัว" },
    { toUnit: "กล่อง", relativeRate: 10, relativeToUnit: "แพ็ค" },
  ],
  unitPricing: { mainUnit: "กล่อง", mainCost: 400, mainPrice: 600 }, pricing: { costWAC: 4 },
};

describe("หน่วยในบรรทัดเอกสารขาย", () => {
  it("เรียงหน่วยใหญ่ไปเล็ก · สินค้าหน่วยเดียวหรือไม่มีสินค้า = ไม่มีตัวเลือก", () => {
    expect(lineUnitOptions(cable)).toEqual(["ขด", "เมตร"]);
    expect(lineUnitOptions(rj45)).toEqual(["ลัง", "กล่อง", "แพ็ค", "หัว"]);
    expect(lineUnitOptions({ unit: "กล่อง", conversions: cable.conversions })).toEqual([]);
    expect(lineUnitOptions(null)).toEqual([]);
  });
  it("สลับ เมตร ↔ ขด ได้ราคาและต้นทุนของหน่วยนั้น", () => {
    expect(saleLineForUnit(cable, "ขด")).toEqual({ unit: "ขด", price: 9000, cost: 7200, costPrice: 7200 });
    expect(saleLineForUnit(cable, "เมตร")).toEqual({ unit: "เมตร", price: 33, cost: 23.606557, costPrice: 23.606557 });
  });
  it("หลายขั้น: ต้นทุนคูณอัตราสะสม", () => {
    expect(saleLineForUnit(rj45, "ลัง")).toMatchObject({ price: 12000, cost: 8000 });
    expect(saleLineForUnit(rj45, "แพ็ค")).toMatchObject({ price: 60, cost: 40 });
  });
  it("ใช้ราคาที่แก้เอง แต่ต้นทุนใช้ต้นทุนจริง ไม่ใช่ต้นทุนที่แก้ในตาราง", () => {
    const p = { ...cable, unitPricing: { ...cable.unitPricing, overrides: { "ขด": { price: 8800, cost: 9999 } } } };
    expect(saleLineForUnit(p, "ขด")).toMatchObject({ price: 8800, cost: 7200 });
  });
  it("ยังไม่ตั้งราคาในตาราง: หน่วยเล็กสุดใช้ราคาขายปลีก หน่วยอื่นเป็น 0 ให้กรอก", () => {
    const p = { ...cable, unitPricing: { mainUnit: "ขด" } };
    expect(saleLineForUnit(p, "เมตร")?.price).toBe(33);
    expect(saleLineForUnit(p, "ขด")?.price).toBe(0);
  });
  it("หน่วยนอกสาย หรือสินค้าหน่วยเดียว = null", () => {
    expect(saleLineForUnit(cable, "กล่อง")).toBeNull();
    expect(saleLineForUnit(cable, "")).toBeNull();
    expect(saleLineForUnit({ unit: "กล่อง" }, "กล่อง")).toBeNull();
    expect(saleLineForUnit(undefined, "ขด")).toBeNull();
  });
});
