import { describe, expect, it } from "vitest";
import { lineUnitFields, normalizeProductUnits, productUnitChain, rateOf, unitName, unitPriceTable } from "@/lib/product-units";
import { planUnitConversion } from "@/lib/stock-unit-convert";

describe('หน่วยความยาวใช้ "ม." ทั้งระบบ', () => {
  it("เมตร / m / meter = ม. · หน่วยอื่นไม่เปลี่ยน", () => {
    expect(["เมตร", " ม ", "ม.", "m", "M.", "Meter"].map(unitName)).toEqual(Array(6).fill("ม."));
    expect(["มม.", "ม้วน", "กล่อง", "mm", "เมตริก", ""].map(unitName)).toEqual(["มม.", "ม้วน", "กล่อง", "mm", "เมตริก", ""]);
  });

  it("บันทึกสินค้า: แก้ทุกช่องที่เก็บชื่อหน่วย", () => {
    const bag: Record<string, any> = {
      unit: "เมตร", baseUnit: "เมตร", packageUnit: "ขด", inventoryControl: { minStock: 5, orderUnit: "เมตร" },
      conversions: [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "เมตร" }], unitPricing: { mainUnit: "ขด", overrides: { "เมตร": { price: 12 } } },
    };
    normalizeProductUnits(bag);
    expect(bag).toEqual({
      unit: "ม.", baseUnit: "ม.", packageUnit: "ขด", inventoryControl: { minStock: 5, orderUnit: "ม." },
      conversions: [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "ม." }], unitPricing: { mainUnit: "ขด", overrides: { "ม.": { price: 12 } } },
    });
    const name = { name: "x" }; normalizeProductUnits(name); expect(name).toEqual({ name: "x" });
  });

  it("ข้อมูลเก่าที่สะกดปนกันยังคิดอัตราและราคาถูก", () => {
    const p = { unit: "เมตร", conversions: [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "ม." }], unitPricing: { mainUnit: "ม.", mainPrice: 9 } };
    const chain = productUnitChain(p);
    expect([rateOf("ขด", chain), rateOf("ม.", chain), rateOf("เมตร", chain), rateOf("ม้วน", chain)]).toEqual([100, 1, 1, 0]);
    expect(lineUnitFields(p, "ม.").uomConversionFactor).toBe(1);
    expect(unitPriceTable(chain, p.unitPricing).map((r) => r.price)).toEqual([9, 900]);
  });

  it('แปลงหน่วยสต็อก: ส่ง "เมตร" มาก็บันทึกเป็น "ม." และเอกสารค้างที่เขียน "ม." ถือเป็นหน่วยเดียวกัน', () => {
    const none = { lots: [], balances: [], purchaseOrders: [], purchaseRequests: [], jobs: [], alerts: [] };
    const box = planUnitConversion({ ...none, salesOrders: [], product: { id: "C", unit: "กล่อง", stockStatus: { onHand: 2 } } },
      { baseUnit: "เมตร", conversions: [{ toUnit: "กล่อง", relativeRate: 305, relativeToUnit: "เมตร" }] });
    expect([box.ok, box.toUnit, box.after.onHand, box.product.conversions[0].relativeToUnit]).toEqual([true, "ม.", 610, "ม."]);
    const old = planUnitConversion({ ...none, salesOrders: [{ id: "S", items: [{ productId: "C", qty: 5, unit: "ม." }] }], product: { id: "C", unit: "เมตร", stockStatus: { onHand: 10 } } },
      { baseUnit: "เมตร", conversions: [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "เมตร" }], unitPricing: { mainUnit: "ขด" } });
    expect([old.ok, old.factor, old.blockers]).toEqual([true, 1, []]);
  });
});
