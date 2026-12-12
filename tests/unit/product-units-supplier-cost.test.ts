import { describe, expect, it } from "vitest";
import { toBaseMovement, unitCostFactor } from "@/lib/product-units";
import { isSignificant, repriceLine } from "@/lib/price-alerts";
import { onOrderByProduct, reorderSuggestions } from "@/lib/reorder";
import { mergeSupplierPrice, priceInProductUnit } from "@/lib/supplier-prices";

const cable = { id: "C", name: "สาย CAT6", unit: "ขด", baseUnit: "เมตร", conversions: [{ toUnit: "ขด", relativeRate: 305, relativeToUnit: "เมตร" }], unitPricing: { mainUnit: "ขด", mainCost: 2800, mainPrice: 3200 } };
const single = { id: "S", name: "สวิตช์", unit: "เครื่อง" };
const perMeter = toBaseMovement(1, 2800, 305).unitCost; // ใบรับ ขดละ 2,800 → เมตรละ 9.180328

describe("ต้นทุนจากใบรับของ → บรรทัดเอกสาร", () => {
  it("ตัวคูณหน่วย: ขด 305 · เมตร 1 · ไม่รู้จักหน่วย = null · หน่วยเดียว = 1 เสมอ", () => {
    expect(unitCostFactor(cable, "ขด")).toBe(305);
    expect(unitCostFactor(cable, "เมตร")).toBe(1);
    expect(unitCostFactor(cable, "")).toBe(1);
    expect(unitCostFactor(cable, "ม้วน")).toBeNull();
    expect(unitCostFactor(single, "ลัง")).toBe(1);
    expect(unitCostFactor(null, "ลัง")).toBe(1);
  });
  it("บรรทัดขายเป็นขด: ต้นทุนใหม่เป็นต่อขด ไม่ใช่ราคาต่อเมตร (ราคาเท่าเดิมไม่แจ้งเตือน)", () => {
    const line = { productId: "C", uom: "ขด", qty: 2, costPrice: 2800, unitPrice: 3200 };
    const next = repriceLine(line, "C", perMeter, "costPrice", cable);
    expect(next.costPrice).toBe(2800);
    expect(isSignificant(line.costPrice, next.costPrice)).toBe(false);
    expect(repriceLine(line, "C", toBaseMovement(1, 3100, 305).unitCost, "costPrice", cable).costPrice).toBe(3100);
  });
  it("บรรทัดเมตร · รายการโครงการ (unit) · หน่วยไม่รู้จัก = ไม่แตะ", () => {
    expect(repriceLine({ productId: "C", uom: "เมตร", costPrice: 10 }, "C", perMeter, "costPrice", cable).costPrice).toBe(9.18);
    expect(repriceLine({ productId: "C", unit: "ขด", unitCost: 1 }, "C", perMeter, "unitCost", cable).unitCost).toBe(2800);
    expect(repriceLine({ productId: "C", uom: "ม้วน", costPrice: 2800 }, "C", perMeter, "costPrice", cable)).toBeNull();
  });
  it("สินค้าหน่วยเดียวเหมือนเดิม และวัสดุในสูตรงานบริการคิดตามหน่วยวัสดุ", () => {
    expect(repriceLine({ productId: "S", uom: "กล่อง", costPrice: 100 }, "S", 120.555, "costPrice", single).costPrice).toBe(120.56);
    const svc = { productId: "JOB", costPrice: 500, recipe: { laborCost: 200, materials: [{ productId: "C", name: "สาย", unit: "เมตร", qty: 30, cost: 10 }] } };
    const n = repriceLine(svc, "C", 12, "costPrice", cable);
    expect(n.costPrice).toBe(560);
    expect(n.recipe.materials[0].cost).toBe(12);
    const roll = { ...svc, recipe: { materials: [{ productId: "C", name: "สาย", unit: "ขด", qty: 0.1, cost: 2800 }] } };
    expect(repriceLine(roll, "C", perMeter, "costPrice", cable).costPrice).toBe(500);
  });
});

describe("จุดสั่งซื้อของสินค้าหลายหน่วย", () => {
  const pos = [{ status: "Approved", items: [{ productId: "C", qty: 3, receivedQty: 1, unit: "ขด", uomConversionFactor: 305 }] }];
  const prs = [{ status: "APPROVED", items: [{ productId: "C", qty: 1, unit: "ขด" }, { productId: "S", qty: 4, unit: "เครื่อง" }] }];
  it("กำลังสั่งนับเป็นหน่วยเล็กสุด", () => {
    const m = onOrderByProduct(prs, pos, [cable, single]);
    expect(m.get("C")).toBe(915);
    expect(m.get("S")).toBe(4);
  });
  it("รายการแนะนำใช้หน่วยเล็กสุดคู่กับราคาต่อหน่วยเล็กสุด", () => {
    const p = { ...cable, inventoryControl: { reorderPoint: 1000, maxStock: 2000 }, stockStatus: { onHand: 50, available: 50 }, supplierConfig: [{ supplierId: "S1", latestCost: perMeter, isPrimary: true }] };
    expect(reorderSuggestions([p], prs, pos)[0]).toMatchObject({ unit: "เมตร", onOrder: 915, qty: 1035, unitCost: perMeter });
  });
});

describe("นำเข้าราคาผู้ขายของสินค้าหลายหน่วย", () => {
  it("ราคาต่อขดแปลงเป็นต่อเมตร · ต่อเมตรใช้ตรง · ไม่ระบุหน่วย/ไม่รู้จัก = ไม่นำเข้า", () => {
    expect(priceInProductUnit(2800, "ขด", cable)).toBe(9.180328);
    expect(priceInProductUnit(9.5, "ม.", cable)).toBe(9.5);
    expect(priceInProductUnit(2800, "", cable)).toBeNull();
    expect(priceInProductUnit(2800, "ลัง", cable)).toBeNull();
    const cfg = mergeSupplierPrice([], { productId: "C", supplierId: "S1", kind: "QUOTE", price: 9.180328 });
    expect(cfg[0].latestCost * 305).toBeCloseTo(2800, 2);
  });
});
