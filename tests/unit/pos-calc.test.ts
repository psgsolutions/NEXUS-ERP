import { describe, expect, it } from "vitest";
import { posChange, posLineAmount, posQty, posTotals, posUnitPrice, repriceCart } from "@/lib/pos-calc";
import { productUnitChain, unitPrice } from "@/lib/product-units";

const cable = {
  id: "c1", unit: "เมตร", baseUnit: "เมตร", pricing: { pricePOS: 5 },
  conversions: [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "เมตร", rateToBase: 100 }],
  unitPricing: { mainUnit: "ขด", mainCost: 1000, mainPrice: 1500, retailMarkupPct: 20 },
};

describe("ราคาขายหน้าร้าน", () => {
  it("สินค้าหลายหน่วยใช้ราคาจากตารางหน่วย ไม่ใช่ pricePOS ที่ค้างอยู่", () => {
    const expected = unitPrice(productUnitChain(cable), cable.unitPricing, "เมตร");
    expect(expected).toBeGreaterThan(5);
    expect(posUnitPrice(cable)).toBe(expected);
  });
  it("สินค้าหน่วยเดียวใช้ pricePOS แล้วจึง price / unitPrice", () => {
    expect(posUnitPrice({ pricing: { pricePOS: 99 }, price: 50 })).toBe(99);
    expect(posUnitPrice({ price: 50, unitPrice: 40 })).toBe(50);
    expect(posUnitPrice({ unitPrice: "40" })).toBe(40);
    expect(posUnitPrice(null)).toBe(0);
  });
  it("บิลที่พักไว้ได้ราคาปัจจุบัน สินค้าที่หาไม่พบคงราคาเดิม", () => {
    const cart = [{ id: "a", price: 10, qty: 1 }, { id: "gone", price: 7, qty: 1 }];
    expect(repriceCart(cart, [{ id: "a", pricing: { pricePOS: 12 } }]).map((l) => l.price)).toEqual([12, 7]);
  });
});

describe("ยอดบิลขายหน้าร้าน", () => {
  it("ยอดรวมเท่ากับผลบวกของยอดบรรทัดที่พิมพ์", () => {
    const lines = [{ price: 0.333, qty: 1 }, { price: 0.333, qty: 1 }];
    expect(lines.map(posLineAmount)).toEqual([0.33, 0.33]);
    expect(posTotals(lines, 0, 7).subTotal).toBe(0.66);
  });
  it("หักส่วนลดก่อน VAT และส่วนลดไม่เกินยอดรวม", () => {
    expect(posTotals([{ price: 100, qty: 3 }], "50", 7)).toEqual({ subTotal: 300, discount: 50, netBeforeVat: 250, vatAmount: 17.5, grandTotal: 267.5, items: 3 });
    expect(posTotals([{ price: 100, qty: 1 }], 500, 7)).toMatchObject({ discount: 100, grandTotal: 0 });
    expect(posTotals([{ price: 100, qty: 1 }], -5, 0)).toMatchObject({ discount: 0, vatAmount: 0, grandTotal: 100 });
  });
  it("เงินทอนและจำนวน", () => {
    expect(posChange("300", 267.5)).toBe(32.5);
    expect(posChange(0.3, 0.1)).toBe(0.2);
    expect(posChange(100, 267.5)).toBe(-167.5);
    expect([posQty("2.9"), posQty(-1), posQty("x")]).toEqual([2, 0, 0]);
  });
});
