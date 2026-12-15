import { describe, expect, it } from "vitest";
import { poLineUnitCost, receiptLinesFromPo, receiptProductError, receiptSummary, receiptUnitError } from "@/lib/goods-receipt-calc";
import { toBaseMovement } from "@/lib/product-units";

const cable = { id: "C", name: "สาย UTP", unit: "เมตร", baseUnit: "เมตร", conversions: [{ toUnit: "ขด", relativeRate: 305, relativeToUnit: "เมตร", rateToBase: 305 }], unitPricing: { mainUnit: "ขด" } };
const plain = { id: "P", name: "สวิตช์", unit: "เครื่อง" };
const productOf = (id: string) => ({ C: cable, P: plain } as Record<string, any>)[id];

describe("ราคาทุนจากใบสั่งซื้อ", () => {
  it("หักส่วนลด ถอด VAT และคูณอัตราแลกเปลี่ยน", () => {
    expect(poLineUnitCost({ vatType: "Inclusive", items: [{ qty: 2, price: 3210 }] }, 0, 7)).toBe(3000);
    expect(poLineUnitCost({ exchangeRate: 35, items: [{ qty: 2, price: 100 }] }, 0, 7)).toBe(3500);
    expect(poLineUnitCost({ items: [{ qty: 0, price: 100 }] }, 0, 7)).toBeNull();
    expect(poLineUnitCost(null, 0, 7)).toBeNull();
  });
  it("คืนเฉพาะจำนวนค้างรับ โดยเก็บลำดับบรรทัดเดิม", () => {
    const po = { id: "PO1", items: [{ productId: "P", qty: 1, qtyReceived: 1, price: 5 }, { productId: "C", unit: "ขด", uomConversionFactor: 305, qty: 3, qtyReceived: 1, price: 3050 }] };
    const lines = receiptLinesFromPo(po, 7);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ poLineIndex: 1, unit: "ขด", qty: 2, price: 3050, uomConversionFactor: 305 });
  });
});

describe("ตรวจหน่วยที่รับ", () => {
  it("รับเอง: หน่วยต้องอยู่ในสายหน่วยของสินค้า", () => {
    expect(receiptUnitError(cable, { unit: "ขด" })).toBeNull();
    expect(receiptUnitError(cable, { unit: "เมตร" })).toBeNull();
    expect(receiptUnitError(cable, { unit: "ม้วน" })).toContain("ขด, เมตร");
    expect(receiptUnitError(cable, { unit: "" })).toContain("ยังไม่ได้เลือกหน่วย");
    expect(receiptUnitError(plain, { unit: "อะไรก็ได้" })).toBeNull();
  });
  it("ตามใบสั่งซื้อ: ต้องเป็นหน่วยเดียวกับใบสั่งซื้อ", () => {
    expect(receiptUnitError(cable, { unit: "เมตร" }, { unit: "ขด" })).toContain("ขด");
    expect(receiptUnitError(cable, { unit: "ขด" }, { unit: "ขด" })).toBeNull();
  });
});

describe("สินค้าต้องตรงกับใบสั่งซื้อ", () => {
  const po = { items: [{ productId: "P", name: "สวิตช์ A", qty: 1 }, { name: "ของพิมพ์ชื่อเอง", qty: 1 }] };
  it("รับสินค้าอื่นแทนไม่ได้ และยอดตัวอย่างแจ้งเตือน", () => {
    expect(receiptProductError({ productId: "P", poLineIndex: 0 }, po)).toBeNull();
    expect(receiptProductError({ productId: "C", name: "สาย UTP", poLineIndex: 0 }, po)).toContain("สวิตช์ A");
    expect(receiptSummary([{ productId: "C", unit: "ขด", qty: 1, price: 1, poLineIndex: 0 }], 0, productOf, po).lines[0].error).toContain("แก้ใบสั่งซื้อก่อน");
  });
  it("บรรทัดที่ไม่ได้ผูกสินค้า และสินค้านอกใบสั่งซื้อ รับได้ · บรรทัดที่ไม่มีจริง รับไม่ได้", () => {
    expect(receiptProductError({ productId: "C", poLineIndex: 1 }, po)).toBeNull();
    expect(receiptProductError({ productId: "C" }, po)).toBeNull();
    expect(receiptProductError({ productId: "C", poLineIndex: null }, po)).toBeNull();
    expect(receiptProductError({ productId: "C", poLineIndex: 9 }, po)).toContain("ไม่พบบรรทัด");
  });
});

describe("ยอดตัวอย่างก่อนบันทึก", () => {
  it("กระจายต้นทุนอื่น และมูลค่าเท่ากับที่เข้าสต็อกเป็นหน่วยเล็กสุด", () => {
    const s = receiptSummary([{ productId: "C", unit: "ขด", qty: 2, price: 3050 }, { itemType: "GROUP_HEADER", qty: 1 }, { productId: "P", unit: "เครื่อง", qty: 0, price: 9 }], "100", productOf);
    expect(s).toMatchObject({ goodsCost: 6100, otherCosts: 100, totalCost: 6200 });
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ landedCost: 3100, error: null });
    expect(JSON.stringify(s.lines[0].stockIn)).toContain("2 ขด");
    const base = toBaseMovement(2, s.lines[0].landedCost, 305);
    expect(base.quantity).toBe(610);
    expect(base.quantity * base.unitCost).toBeCloseTo(6200, 2);
  });
  it("ใช้อัตราของใบสั่งซื้อ ไม่ใช่อัตราปัจจุบันของสินค้า", () => {
    const po = { items: [{ productId: "C", unit: "ขด", uomConversionFactor: 100, qty: 1 }] };
    const s = receiptSummary([{ productId: "C", unit: "ขด", qty: 1, price: 1000, poLineIndex: 0 }], 0, productOf, po);
    expect(JSON.stringify(s.lines[0].stockIn)).toContain("100 เมตร");
  });
});
