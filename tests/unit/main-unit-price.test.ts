import { describe, expect, it } from "vitest";
import { gpOfPrice, mainUnitFromChain, priceFromGp, priceToBase, priceToMain, productMainUnit, saleTiersToBase, saleTiersToMain, supplierConfigToBase, supplierConfigToMain } from "@/lib/main-unit-price";
import { resolveUnitChain } from "@/lib/product-units";

const cable = { baseUnit: "เมตร", conversions: [{ toUnit: "ขด", relativeRate: 305, relativeToUnit: "เมตร" }], unitPricing: { mainUnit: "ขด" } };
const roll = productMainUnit(cable);
const sup = (o = {}) => ({ supplierId: "S1", latestCost: 6450.75, leadTimeDays: 7, isPrimary: true, ...o });

describe("หน่วยหลัก", () => {
  it("อ่านจากสินค้าและจากสายหน่วยในฟอร์ม", () => {
    expect(roll).toEqual({ unit: "ขด", rate: 305, baseUnit: "เมตร" });
    expect(productMainUnit({ unit: "ตัว" })).toEqual({ unit: "ตัว", rate: 1, baseUnit: "ตัว" });
    expect(mainUnitFromChain(resolveUnitChain("เมตร", cable.conversions), "ไม่มี").unit).toBe("ขด");
    expect(mainUnitFromChain([]).rate).toBe(1);
  });
  it("หน่วยหลักที่เป็นหน่วยกลางของสาย ใช้อัตราของหน่วยนั้น", () => {
    const chain = resolveUnitChain("หัว", [{ toUnit: "กล่อง", relativeRate: 100, relativeToUnit: "หัว" }, { toUnit: "ลัง", relativeRate: 20, relativeToUnit: "กล่อง" }]);
    expect(mainUnitFromChain(chain, "กล่อง")).toEqual({ unit: "กล่อง", rate: 100, baseUnit: "หัว" });
  });
});

describe("ราคาผู้ขาย", () => {
  it("กรอกต่อขด เก็บต่อเมตร เปิดใหม่ได้ราคาเดิมทุกสตางค์", () => {
    const saved = supplierConfigToBase([sup({ listPrice: 8000, moq: 2 })], roll);
    expect(saved[0]).toMatchObject({ latestCost: 21.15, moq: 610 });
    expect(supplierConfigToMain(saved, roll)[0]).toMatchObject({ latestCost: 6450.75, listPrice: 8000, moq: 2 });
  });
  it("ไป-กลับไม่เพี้ยนในหลายอัตราและราคา", () => {
    for (const rate of [3, 7, 100, 305, 2000, 9999]) for (let s = 1; s < 900_000; s += 7919) {
      const m = { unit: "x", rate, baseUnit: "y" };
      expect(priceToMain(priceToBase(s / 100, m), m)).toBe(s / 100);
    }
  });
  it("ขั้นต่ำเดิมที่ไม่ถึงหนึ่งขด ปัดขึ้นเป็น 1 ขด และไม่เติมฟิลด์ที่ไม่มี", () => {
    expect(supplierConfigToMain([sup({ moq: 1 })], roll)[0].moq).toBe(1);
    expect(supplierConfigToMain([sup()], roll)[0]).not.toHaveProperty("moq");
    expect(supplierConfigToMain(undefined, roll)).toEqual([]);
  });
  it("สินค้าหน่วยเดียวไม่เปลี่ยนค่าใด ๆ", () => {
    const one = productMainUnit({ unit: "ตัว" }), list = [sup({ latestCost: 1.234567, moq: 2.5 })];
    expect(supplierConfigToBase(list, one)).toEqual(list);
    expect(supplierConfigToMain(list, one)).toEqual(list);
  });
});

describe("ราคาขายต่อหน่วยหลัก", () => {
  it("โครงการ/ส่ง/ต่ำสุด ไป-กลับ และช่องว่างใช้ราคา/ต้นทุนหน่วยหลัก", () => {
    const base = saleTiersToBase({ priceProject: 7900, priceWholesale: 0 }, roll, { mainCost: 6450, mainPrice: 7500 });
    expect(saleTiersToMain(base, roll)).toEqual({ priceProject: 7900, priceWholesale: 7500, minimumFloorPrice: 6450 });
  });
  it("ตั้งราคาจาก GP และคิด GP กลับจากราคา", () => {
    expect(priceFromGp(6450, 20)).toBe(8062.5);
    expect(priceFromGp(6450, 25)).toBe(8600);
    expect(gpOfPrice(6450, 8600)).toBe(25);
    expect(gpOfPrice(100, 80)).toBe(-25);
    expect(gpOfPrice(100, 0)).toBeNull();
    for (const bad of ["", null, undefined, 100, -1, "ก"]) expect(priceFromGp(100, bad)).toBeNull();
  });
});
