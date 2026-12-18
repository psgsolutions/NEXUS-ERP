import { describe, expect, it } from "vitest";
import { boxedCableData, boxMeters, canFillPrice, normalizeUnit } from "../../scripts/import-ablelink-2026-12/units";
import { stockText } from "@/lib/stock-packs";
import { priceToMain, productMainUnit } from "@/lib/main-unit-price";

const cable = { unit: "กล่อง", name: "Cat6 UTP Cable 23AWG, CMR", supplierSku: "FUL-013", cost: 4816, price: 12040 };

describe("นำเข้า Able Link: หน่วยของสาย", () => {
  it("เมตร/m บันทึกเป็น ม. หน่วยอื่นคงเดิม", () => {
    expect([normalizeUnit("ม."), normalizeUnit(" เมตร "), normalizeUnit("m"), normalizeUnit("ตัว")]).toEqual(["ม.", "ม.", "ม.", "ตัว"]);
  });

  it("ความยาวต่อกล่อง: ระบุในเว็บ / ค่าสมมติ / ไม่ใช่สาย", () => {
    expect(boxMeters({ ...cable, supplierSku: "FUL-001" })).toEqual({ meters: 100, assumed: false });
    expect(boxMeters(cable)).toEqual({ meters: 305, assumed: true });
    expect(boxMeters({ ...cable, unit: "ม." })).toBeNull();
  });

  it("สต็อกแสดงกล่องเต็ม + เมตรที่แบ่งแล้ว และราคาต่อกล่องเท่ากับไฟล์", () => {
    const p = boxedCableData(cable, 305);
    expect(stockText(p, 50 * 305).text).toBe("50 กล่อง");
    expect(stockText(p, 50 * 305 + 72).text).toBe("50 กล่อง 72 ม.");
    const main = productMainUnit(p);
    expect(main).toEqual({ unit: "กล่อง", rate: 305, baseUnit: "ม." });
    expect(priceToMain(p.costPrice, main)).toBe(4816);
    expect(priceToMain(p.pricing.priceProject, main)).toBe(12040);
    expect(p.unitPrice).toBe(44); // 12040/305 = 39.48 +10% ปัดขึ้น
  });

  it("ไม่มีราคา (Call): ตั้งหน่วยได้ ราคาเป็น 0", () => {
    const p = boxedCableData({ ...cable, cost: undefined, price: undefined }, 100);
    expect([p.costPrice, p.unitPrice, p.pricing.priceProject]).toEqual([0, 0, 0]);
    expect(stockText(p, 250).text).toBe("2 กล่อง 50 ม.");
  });

  it("เติมราคาสินค้าเดิมเฉพาะหน่วยตรงกัน", () => {
    expect(canFillPrice({}, { unit: "เมตร" }, "ม.")).toBe(true);
    expect(canFillPrice({}, { unit: "ม." }, "กล่อง")).toBe(false);
    expect(canFillPrice(boxedCableData(cable, 305), {}, "กล่อง")).toBe(false);
  });
});
