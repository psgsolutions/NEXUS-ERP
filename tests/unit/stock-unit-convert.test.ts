import { describe, expect, it } from "vitest";
import { mergeRecord } from "@/lib/master-data";
import { soPickRemaining } from "@/lib/picking";
import { lineBaseQty } from "@/lib/product-units";
import { movementInCurrentUnit, oldUnitFactor, planUnitConversion, type ConvertState } from "@/lib/stock-unit-convert";

const cable = {
  id: "C", name: "สาย CAT6", unit: "กล่อง", itemType: "PRODUCT", stockStatus: { onHand: 5, reserved: 2, available: 3 },
  pricing: { costWAC: 6450.75, pricePOS: 7500, priceProject: 7015, priceWholesale: 6800 }, costPrice: 6450.75, unitPrice: 7500,
  inventoryControl: { reorderPoint: 2, minStock: 1, maxStock: 10, orderUnit: "กล่อง" },
  supplierConfig: [{ supplierId: "S1", latestCost: 6450.75, listPrice: 8000, moq: 2, isPrimary: true }],
  refCost: 6450.75,
};
const input = { baseUnit: "เมตร", conversions: [{ toUnit: "กล่อง", relativeRate: 305, relativeToUnit: "เมตร" }] };
const state = (over: Partial<ConvertState> = {}): ConvertState => ({ product: cable, lots: [], balances: [], salesOrders: [], purchaseOrders: [], purchaseRequests: [], jobs: [], alerts: [], ...over });

describe("แปลงสต็อกเป็นหน่วยเล็กสุด", () => {
  it("จำนวน × อัตรา ต้นทุน ÷ อัตรา มูลค่าเท่าเดิม", () => {
    const p = planUnitConversion(state({
      lots: [{ id: "L1", qtyReceived: 4, qtyRemaining: 3, unitCost: 6450.75 }, { id: "L2", qtyReceived: 2, qtyRemaining: 2, unitCost: 6100 }],
      balances: [{ id: "A1_C", quantity: 4 }],
    }), input);
    expect(p.blockers).toEqual([]);
    expect(p.factor).toBe(305);
    expect(p.after).toMatchObject({ onHand: 1525, reserved: 610, available: 915, costWAC: 21.15 });
    expect(p.after.value).toBe(p.before.value);
    expect(p.lots[0].data).toMatchObject({ unit: "เมตร", qtyReceived: 1220, qtyRemaining: 915, unitCost: 21.15 });
    expect(p.lots[1].data.qtyRemaining * p.lots[1].data.unitCost).toBeCloseTo(12200, 2);
    expect(p.balances).toEqual([{ id: "A1_C", data: { quantity: 1220 } }]);
  });

  it("ราคา จุดสั่งซื้อ และราคาผู้ขายตามหน่วยใหม่", () => {
    const { product: d } = planUnitConversion(state(), input);
    expect(d.unitPricing).toMatchObject({ mainUnit: "กล่อง", mainCost: 6450.75, mainPrice: 7500 });
    // 7500/305 × 1.10 = 27.05 → 28 · ราคาโครงการไม่บวกปลีก 7015/305 = 23 พอดี
    expect(d).toMatchObject({ "pricing.pricePOS": 28, unitPrice: 28, "pricing.priceProject": 23, "pricing.priceWholesale": 23, refCostUnit: "กล่อง" });
    expect(d).toMatchObject({ "inventoryControl.reorderPoint": 610, "inventoryControl.minStock": 305, "inventoryControl.maxStock": 3050 });
    expect(d.supplierConfig[0]).toMatchObject({ supplierId: "S1", latestCost: 21.15, moq: 610, isPrimary: true });
    expect(d.refCost).toBeUndefined();
  });

  it("ราคาที่ผู้ใช้กรอกชนะค่าที่คิดจากของเดิม", () => {
    const { product: d } = planUnitConversion(state(), { ...input, unitPricing: { mainUnit: "กล่อง", mainPrice: 9000, overrides: { เมตร: { price: 35 } } } });
    expect(d.unitPricing.mainPrice).toBe(9000);
    expect(d.unitPrice).toBe(35);
  });

  it("เอกสารค้าง: ใบสั่งขายที่เบิกบางส่วนแล้ว ค้างเบิกเท่าเดิมในหน่วยใหม่ · ใบสั่งซื้อรับเป็นเมตร", () => {
    const so = { id: "SO1", documentNo: "SO1", status: "PROCESSING", picked: { C: 1, X: 4 }, items: [{ productId: "C", qty: 3, unit: "กล่อง", itemType: "PRODUCT", uomConversionFactor: 1 }, { productId: "X", qty: 4, unit: "ชิ้น" }] };
    const po = { id: "PO1", poCode: "PO1", items: [{ productId: "C", qty: 4, qtyReceived: 1, unit: "กล่อง" }] };
    expect(soPickRemaining(so).get("C")).toBe(2);
    const p = planUnitConversion(state({ salesOrders: [so], purchaseOrders: [po] }), input);
    expect(p.ok).toBe(true);
    const next = { ...so, ...p.salesOrders[0].data };
    expect(soPickRemaining(next).get("C")).toBe(610);
    expect(next.picked.X).toBe(4);
    expect(next.items[1]).toEqual(so.items[1]);
    expect(p.purchaseOrders[0].data.items[0]).toMatchObject({ qty: 4, qtyReceived: 1, uomConversionFactor: 305, baseUom: "เมตร" });
    expect(lineBaseQty({ ...p.purchaseOrders[0].data.items[0], qty: 3 })).toBe(915);
  });

  it("วัสดุในสูตรงานบริการแปลงด้วย", () => {
    const so = { id: "SO2", items: [{ itemType: "SERVICE", qty: 2, recipe: { materials: [{ productId: "C", name: "สาย", qty: 1, unit: "กล่อง" }, { productId: "Y", name: "หัว", qty: 3, unit: "ชิ้น" }], labor: [] } }] };
    const p = planUnitConversion(state({ salesOrders: [so] }), input);
    const left = soPickRemaining(p.salesOrders[0].data);
    expect(left.get("C")).toBe(610);
    expect(left.get("Y")).toBe(6);
  });

  it("หน่วยในเอกสารไม่ตรงหน่วยสต็อกเดิม = ให้คนแก้ก่อน ไม่เดา", () => {
    const p = planUnitConversion(state({
      salesOrders: [{ id: "SO3", documentNo: "SO3", items: [{ productId: "C", qty: 100, unit: "เมตร" }] }],
      purchaseRequests: [{ id: "PR1", prCode: "PR1", items: [{ productId: "C", qty: 1, unit: "ม้วน" }] }],
      jobs: [{ id: "J1", jobNo: "J1", equipment: [{ kind: "MATERIAL", productId: "C", qty: 1 }] }, { id: "J2", jobNo: "J2", equipment: [{ kind: "MATERIAL", productId: "C", qty: 1, issuedQty: 1 }] }],
    }), input);
    expect(p.ok).toBe(false);
    expect(p.blockers.map((b) => b.doc)).toEqual(["SO3", "PR1", "J1"]);
  });

  it("กันแปลงซ้ำ หน่วยที่ไม่รู้จัก งานบริการ สินค้าคุมหมายเลขเครื่อง และยอด Lot เกิน", () => {
    const bad = (over: any, st: Partial<ConvertState> = {}, inp: any = input) => planUnitConversion(state({ product: { ...cable, ...over }, ...st }), inp).ok;
    expect(bad({})).toBe(true);
    expect(bad({ unitPricing: { mainUnit: "กล่อง" } })).toBe(false);
    expect(bad({ unitConversion: { factor: 305 } })).toBe(false);
    expect(bad({ unit: "ลัง" })).toBe(false);
    expect(bad({ itemType: "SERVICE" })).toBe(false);
    expect(bad({}, { hasSerials: true })).toBe(false);
    expect(bad({}, { lots: [{ id: "L", qtyRemaining: 6, qtyReceived: 6, unitCost: 1 }] })).toBe(false);
    expect(bad({}, {}, { ...input, stockUnit: "เมตร" })).toBe(true);
  });

  it("สต็อกนับเป็นหน่วยเล็กสุดอยู่แล้ว: เปิดใช้โดยไม่เปลี่ยนตัวเลข", () => {
    const p = planUnitConversion(state({ product: { ...cable, unit: "เมตร", stockStatus: { onHand: 100, reserved: 0, available: 100 }, pricing: { costWAC: 21.15, pricePOS: 28 }, unitPrice: 28 } }), input);
    expect(p.factor).toBe(1);
    expect(p.after).toEqual(p.before);
    expect(p.product.supplierConfig).toBeUndefined();
    expect(p.product.unitPricing.mainUnit).toBe("เมตร");
  });

  it("แจ้งเตือนราคาทุนที่ค้างอยู่ใช้ต้นทุนต่อหน่วยใหม่", () => {
    expect(planUnitConversion(state({ alerts: [{ id: "A", materialCost: 6710, newCost: 6710 }] }), input).alerts).toEqual([{ id: "A", data: { materialCostExact: 22 } }]);
  });
});

describe("อ่านข้อมูลหลังแปลง", () => {
  const product = { unitConversion: { factor: 305, at: { seconds: 1000 } } };
  it("ประวัติก่อนแปลงแสดงเป็นหน่วยใหม่ มูลค่าเท่าเดิม หลังแปลงไม่แตะ", () => {
    const old = { type: "OUT", quantity: 2, unitCost: 6100, totalValue: 12200, previousOnHand: 5, newOnHand: 3, timestamp: { _seconds: 900 }, lots: [{ lotNo: "L", qty: 2, unitCost: 6100 }] };
    expect(movementInCurrentUnit(old, product)).toMatchObject({ quantity: 610, unitCost: 20, totalValue: 12200, previousOnHand: 1525, newOnHand: 915, lots: [{ lotNo: "L", qty: 610, unitCost: 20 }] });
    const later = { ...old, timestamp: { seconds: 1001 } };
    expect(movementInCurrentUnit(later, product)).toBe(later);
    expect(movementInCurrentUnit(old, {})).toBe(old);
    expect(oldUnitFactor(product, undefined)).toBe(1);
  });
  it("หน่วยของบริษัทที่แปลงแล้วเป็นหน่วยเล็กสุด บริษัทอื่นในเครือยังเป็นหน่วยกลาง", () => {
    const master = { name: "สาย", unit: "กล่อง" };
    expect(mergeRecord("products", master, { baseUnit: "เมตร", unitPricing: { mainUnit: "กล่อง" } }).unit).toBe("เมตร");
    expect(mergeRecord("products", master, { baseUnit: "เมตร" }).unit).toBe("กล่อง");
  });
});
