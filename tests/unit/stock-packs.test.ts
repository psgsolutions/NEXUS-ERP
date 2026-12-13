import { describe, expect, it } from "vitest";
import { packsText, packsToBase, repackPatch, splitPacks, stockText, wholeUnitFor } from "@/lib/stock-packs";
import { priceToMain, productMainUnit } from "@/lib/main-unit-price";
import { resolveUnitChain } from "@/lib/product-units";

const roll = (rate: number) => [{ toUnit: "ขด", relativeRate: rate, relativeToUnit: "เมตร" }];
const cable = { unit: "เมตร", baseUnit: "เมตร", conversions: roll(305), unitPricing: { mainUnit: "ขด" } };
const chain = resolveUnitChain("เมตร", roll(305));
const rj45 = resolveUnitChain("หัว", [
  { toUnit: "แพ็ค", relativeRate: 10, relativeToUnit: "หัว" }, { toUnit: "กล่อง", relativeRate: 10, relativeToUnit: "แพ็ค" }, { toUnit: "ลัง", relativeRate: 20, relativeToUnit: "กล่อง" }]);

describe("แสดงสต็อกเป็นหน่วยหลัก", () => {
  it("แยกเป็นหน่วยหลักและเศษ", () => {
    expect(stockText(cable, 730)).toMatchObject({ text: "2 ขด 120 เมตร", baseText: "730 เมตร" });
    expect(stockText(cable, 610).text).toBe("2 ขด");
    expect(stockText(cable, 100)).toMatchObject({ text: "100 เมตร", baseText: null });
    expect(stockText(cable, 0)).toMatchObject({ text: "0 ขด", baseText: null });
    expect(stockText(cable, -315).text).toBe("-1 ขด 10 เมตร");
    expect(stockText(cable, 305.5).text).toBe("1 ขด 0.5 เมตร");
    expect(stockText({ unit: "ตัว" }, 12)).toMatchObject({ text: "12 ตัว", baseText: null });
    expect(stockText({ unit: "กล่อง", baseUnit: "ชิ้น" }, 3)).toMatchObject({ text: "3 กล่อง", baseText: null });
    expect(stockText(undefined, 2).text).toBe("2 ชิ้น");
  });
  it("หลายชั้น และไม่ขึ้นไปใหญ่กว่าหน่วยหลัก", () => {
    expect(packsText(4235, rj45, "ลัง")).toBe("2 ลัง 2 กล่อง 3 แพ็ค 5 หัว");
    expect(packsText(4235, rj45, "กล่อง")).toBe("42 กล่อง 3 แพ็ค 5 หัว");
  });
  it("แยกแล้วรวมกลับได้ยอดเดิมเสมอ", () => {
    for (let q = 0; q < 5000; q += 0.75) {
      expect(packsToBase(splitPacks(q, rj45, "ลัง"), rj45)).toBe(q);
      expect(packsToBase(splitPacks(q, chain, "ขด"), chain)).toBe(q);
    }
    const odd = resolveUnitChain("กก.", [{ toUnit: "ม้วน", relativeRate: 12.5, relativeToUnit: "กก." }, { toUnit: "ขีด", relativeRate: 0.1, relativeToUnit: "กก." }]);
    for (const q of [0.1, 0.35, 12.5, 26.23]) expect(packsToBase(splitPacks(q, odd, "ม้วน"), odd)).toBeCloseTo(q, 6);
  });
  it("กรอกไม่ถูกต้องไม่เดา", () => {
    expect(packsToBase([{ unit: "ขด", qty: "2" }, { unit: "เมตร", qty: "" }], chain)).toBe(610);
    for (const bad of [{ unit: "ลัง", qty: 1 }, { unit: "ขด", qty: -1 }, { unit: "ขด", qty: "ก" }]) expect(packsToBase([bad], chain)).toBeNull();
  });
  it("ช่องระดับสต็อกใช้หน่วยใหญ่สุดที่ลงตัว", () => {
    expect(wholeUnitFor(610, chain, "ขด")).toEqual({ unit: "ขด", qty: 2 });
    expect(wholeUnitFor(100, chain, "ขด")).toEqual({ unit: "เมตร", qty: 100 });
    expect(wholeUnitFor(400, chain, "ขด")).toEqual({ unit: "เมตร", qty: 400 });
  });
});

describe("แก้อัตราบรรจุ", () => {
  const p = { ...cable, supplierConfig: [{ supplierId: "S", latestCost: 21.15, listPrice: 0, moq: 610 }, { supplierId: "T", latestCost: 20, moq: 1 }], pricing: { costWAC: 21, pricePOS: 28, priceProject: 24.590164 } };
  it("ราคาต่อขดคงเดิม ราคาต่อเมตรคิดใหม่ ไม่แตะต้นทุนเฉลี่ยและราคาปลีก", () => {
    const next = { ...p, conversions: roll(300) }, patch = repackPatch(p, resolveUnitChain("เมตร", next.conversions)), main = productMainUnit(next);
    expect(priceToMain(patch.supplierConfig[0].latestCost, main)).toBe(6450.75);
    expect(patch.supplierConfig.map((c: any) => c.moq)).toEqual([600, 1]);
    expect(Object.keys(patch.pricing)).toEqual(["priceProject"]);
    expect(priceToMain(patch.pricing.priceProject, main)).toBe(7500);
  });
  it("อัตราเดิม หน่วยหลักถูกลบ หรือสินค้าหน่วยเดียว ไม่ปรับ", () => {
    expect(repackPatch(p, chain)).toEqual({});
    expect(repackPatch(p, resolveUnitChain("เมตร", []))).toEqual({});
    expect(repackPatch({ unit: "ตัว", supplierConfig: [{ latestCost: 5 }] }, chain)).toEqual({});
  });
});
