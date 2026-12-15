import { describe, expect, it } from "vitest";
import { priceSuggestions, scaleBaseInputs } from "@/lib/price-bases";
import { unitsEnabled } from "@/lib/product-units";
import { poLineBaseCost, supplierPriceRecords } from "@/lib/supplier-price-history";

// สาย LAN: 1 ขด = 305 เมตร
const cable = {
  baseUnit: "เมตร", unit: "เมตร",
  conversions: [{ toUnit: "ขด", relativeRate: 305, relativeToUnit: "เมตร" }],
  unitPricing: { mainUnit: "ขด", mainCost: 2800 },
  supplierConfig: [{ supplierId: "S1", latestCost: 9.180328, lastReceivedAt: "2026-12-01T03:00:00Z", lastGrNo: "GR-1", isPrimary: true }],
};
const coilPo = { poCode: "PO-9", supplierId: "S2", supplierName: "ผู้ขาย ข", date: "2026-12-10", vatType: "Exclusive", exchangeRate: 1, status: "APPROVED", items: [{ productId: "P", qty: 2, unit: "ขด", price: 2800, uomConversionFactor: 305, baseUom: "เมตร" }] };

describe("ราคาเปรียบเทียบจากผู้จำหน่าย", () => {
  it("ตัวอย่างเป็นสินค้าหลายหน่วย", () => expect(unitsEnabled(cable)).toBe(true));

  it("แปลงเป็นหน่วยของบรรทัด: ต่อขดและต่อเมตรมาจากราคาเดียวกัน", () => {
    const coil = supplierPriceRecords("P", cable, [coilPo], { unit: "ขด", vatRate: 7 })!;
    expect(coil.map((r) => [r.supplierId, r.price, r.unit])).toEqual([["S2", 2800, "ขด"], ["S1", 2800, "ขด"]]);
    const metre = supplierPriceRecords("P", cable, [coilPo], { unit: "เมตร", vatRate: 7 })!;
    expect(metre.map((r) => r.price)).toEqual([9.18, 9.18]);
  });

  it("หน่วยที่ไม่อยู่ในสาย = null ไม่เดา", () => {
    expect(supplierPriceRecords("P", cable, [coilPo], { unit: "กล่อง", vatRate: 7 })).toBeNull();
    expect(poLineBaseCost({ qty: 1, unit: "กล่อง", price: 10 }, {}, cable, 7)).toBeNull();
  });

  it("ใบเก่าที่ออกก่อนเปิดหลายหน่วย (ตัวแปลง 1 หน่วยขด) คิดจากสายหน่วยปัจจุบัน", () => {
    expect(poLineBaseCost({ qty: 1, unit: "ขด", price: 3050, uomConversionFactor: 1, baseUom: "ขด" }, {}, cable, 7)).toBe(10);
  });

  it("ถอดส่วนลดบรรทัด VAT และอัตราแลกเปลี่ยนของใบสั่งซื้อ", () => {
    const p = { unit: "ชิ้น" };
    expect(poLineBaseCost({ qty: 2, price: 100, discountType: "PERCENT", discountValue: 10 }, {}, p, 7)).toBe(90);
    expect(poLineBaseCost({ qty: 1, price: 107 }, { vatType: "Inclusive" }, p, 7)).toBe(100);
    expect(poLineBaseCost({ qty: 1, price: 10 }, { exchangeRate: 35 }, p, 7)).toBe(350);
    const rows = supplierPriceRecords("P", p, [{ ...coilPo, items: [{ productId: "P", qty: 1, unit: "ชิ้น", price: 350 }] }], { unit: "ชิ้น", vatRate: 7, exchangeRate: 35, vatInclusiveRate: 7 })!;
    expect(rows[0].price).toBe(10.7);
  });

  it("ผู้ขายรายเดียวกันใช้ราคาที่ใหม่กว่า และข้ามใบที่ยกเลิก", () => {
    const newer = { ...coilPo, supplierId: "S1", supplierName: "ผู้ขาย ก", date: "2026-12-12", items: [{ ...coilPo.items[0], price: 3050 }] };
    const rows = supplierPriceRecords("P", cable, [newer, { ...newer, date: "2026-12-14", status: "CANCELLED", items: [{ ...coilPo.items[0], price: 1 }] }], { unit: "ขด", vatRate: 7 })!;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ price: 3050, docNo: "PO-9", supplierName: "ผู้ขาย ก", isPrimary: true });
  });
});

describe("ราคาแนะนำตามหน่วยที่ขาย", () => {
  it("ขาย 2 ขด (610 ม. ทุน 10/ม.) → ทุน 3,050/ขด ราคา +25% · GP เท่ากับขายเป็นเมตร", () => {
    const inp = { fifoCost: 6100, pickedUnitCosts: [10], newestLotCost: 10, oldestLotCost: 10, lastPurchaseCost: 10, listPrice: 4000, lastSoldPrice: null, qty: 2 };
    const s = priceSuggestions(scaleBaseInputs(inp, 305), 25, 20);
    for (const key of ["lotsAvg", "lotsNew", "lotsOld", "lotsMax", "lastPurchase"]) expect(s.find((x) => x.key === key)).toMatchObject({ base: 3050, price: 3812.5, gpPct: 20 });
    expect(s.find((x) => x.key === "list")!.price).toBe(4000);
  });
});
