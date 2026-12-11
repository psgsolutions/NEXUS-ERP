import { describe, expect, it } from "vitest";
import { lineBaseQty, lineUnitFields, normalizeConversions, normalizeUnitPricing, productUnitChain, rateOf, toBaseMovement, resolveUnitChain, toBaseQty, unitPrice, unitPriceTable, unitsEnabled } from "@/lib/product-units";
import { soPickRemaining } from "@/lib/picking";

const rj45Tiers = [
  { toUnit: "แพ็ค", relativeRate: 10, relativeToUnit: "หัว" },
  { toUnit: "กล่อง", relativeRate: 10, relativeToUnit: "แพ็ค" },
  { toUnit: "ลัง", relativeRate: 20, relativeToUnit: "กล่อง" },
];
const row = (rows: ReturnType<typeof unitPriceTable>, unit: string) => rows.find((r) => r.unit === unit)!;

describe("resolveUnitChain", () => {
  it("ต่อสายหน่วย RJ45: แพ็ค 10 หัว · กล่อง 10 แพ็ค · ลัง 20 กล่อง = 2,000 หัว", () => {
    expect(resolveUnitChain("หัว", rj45Tiers)).toEqual([
      { unit: "หัว", rateToBase: 1 },
      { unit: "แพ็ค", rateToBase: 10 },
      { unit: "กล่อง", rateToBase: 100 },
      { unit: "ลัง", rateToBase: 2000 },
    ]);
  });

  it("บันทึกสลับลำดับก็ต่อได้ และไม่ใช้ rateToBase เดิมที่คิดผิด (ไม่สะสม)", () => {
    const shuffled = [
      { toUnit: "ลัง", relativeRate: 20, relativeToUnit: "กล่อง", rateToBase: 20 },
      { toUnit: "กล่อง", relativeRate: 10, relativeToUnit: "แพ็ค", rateToBase: 10 },
      { toUnit: "แพ็ค", relativeRate: 10, relativeToUnit: "หัว", rateToBase: 10 },
    ];
    expect(rateOf("ลัง", resolveUnitChain("หัว", shuffled))).toBe(2000);
  });

  it("ข้อมูลเก่าไม่มีหน่วยแม่ ใช้ rateToBase · ข้ามขั้นเสีย ชื่อซ้ำ และหน่วยแม่ที่ไม่มี", () => {
    const chain = resolveUnitChain("เมตร", [
      { toUnit: "ขด", rateToBase: 305 },
      { toUnit: "ขด", rateToBase: 100 },
      { toUnit: "", relativeRate: 5, relativeToUnit: "เมตร" },
      { toUnit: "ม้วน", relativeRate: 0, relativeToUnit: "เมตร" },
      { toUnit: "พาเลท", relativeRate: 10, relativeToUnit: "ลัง" },
    ]);
    expect(chain).toEqual([{ unit: "เมตร", rateToBase: 1 }, { unit: "ขด", rateToBase: 305 }]);
  });

  it("แปลงจำนวนเป็นหน่วยเล็กสุด · หน่วยไม่รู้จักคืน null", () => {
    const chain = resolveUnitChain("หัว", rj45Tiers);
    expect(toBaseQty(3, "กล่อง", chain)).toBe(300);
    expect(toBaseQty(0.5, "ลัง", chain)).toBe(1000);
    expect(toBaseQty(1, "ถุง", chain)).toBeNull();
  });
});

describe("unitPriceTable", () => {
  it("สายไฟขดละ 100 เมตร: ทุน 2,800 ขาย 3,200 → เมตรละ ทุน 28 ขาย 3,200/100 + 10% = 35.20 ปัดขึ้น 36", () => {
    const chain = resolveUnitChain("เมตร", [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "เมตร" }]);
    const rows = unitPriceTable(chain, { mainUnit: "ขด", mainCost: 2800, mainPrice: 3200 });
    expect(row(rows, "ขด")).toMatchObject({ isMain: true, cost: 2800, price: 3200, retailMarkup: false });
    expect(row(rows, "เมตร")).toMatchObject({ isSmallest: true, retailMarkup: true, costExact: 28, cost: 28, price: 36, priceAuto: 36 });
  });

  it("สายขดละ 305 เมตร: ต้นทุนจริง 9.18 แสดงปัดขึ้น 10 · ขาย 3,200/305 × 1.1 = 11.54 → 12", () => {
    const chain = resolveUnitChain("เมตร", [{ toUnit: "ขด", relativeRate: 305, relativeToUnit: "เมตร" }]);
    const m = row(unitPriceTable(chain, { mainUnit: "ขด", mainCost: 2800, mainPrice: 3200 }), "เมตร");
    expect(m).toMatchObject({ costExact: 9.18, cost: 10, price: 12 });
  });

  it("RJ45 ตั้งราคาที่ลัง: หน่วยกลางหารตรงแล้วปัดขึ้น · บวก 10% เฉพาะหัว", () => {
    const rows = unitPriceTable(resolveUnitChain("หัว", rj45Tiers), { mainUnit: "ลัง", mainCost: 6500, mainPrice: 8300 });
    expect(row(rows, "ลัง")).toMatchObject({ cost: 6500, price: 8300 });
    expect(row(rows, "กล่อง")).toMatchObject({ cost: 325, price: 415, retailMarkup: false });
    expect(row(rows, "แพ็ค")).toMatchObject({ costExact: 32.5, cost: 33, price: 42, retailMarkup: false }); // 41.50 → 42
    expect(row(rows, "หัว")).toMatchObject({ costExact: 3.25, cost: 4, price: 5, retailMarkup: true }); // 4.15 × 1.1 = 4.565 → 5
  });

  it("หน่วยหลักอยู่กลางสาย: หน่วยใหญ่กว่าคูณขึ้น", () => {
    const rows = unitPriceTable(resolveUnitChain("หัว", rj45Tiers), { mainUnit: "กล่อง", mainCost: 330.5, mainPrice: 420 });
    expect(row(rows, "ลัง")).toMatchObject({ cost: 6610, price: 8400 });
    expect(row(rows, "กล่อง")).toMatchObject({ cost: 330.5, price: 420 });
  });

  it("หารลงตัวไม่ปัด · % ปลีกแก้ได้ รวม 0%", () => {
    const chain = resolveUnitChain("เมตร", [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "เมตร" }]);
    expect(row(unitPriceTable(chain, { mainUnit: "ขด", mainPrice: 3000, retailMarkupPct: 0 }), "เมตร").price).toBe(30);
    expect(row(unitPriceTable(chain, { mainUnit: "ขด", mainPrice: 3000, retailMarkupPct: 20 }), "เมตร").price).toBe(36);
  });

  it("ค่าที่แก้เองชนะค่าคำนวณ และยังเห็นราคาคำนวณ", () => {
    const chain = resolveUnitChain("เมตร", [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "เมตร" }]);
    const m = row(unitPriceTable(chain, { mainUnit: "ขด", mainCost: 2800, mainPrice: 3200, overrides: { เมตร: { price: 40 } } }), "เมตร");
    expect(m).toMatchObject({ price: 40, priceManual: true, priceAuto: 36, cost: 28, costManual: false });
  });

  it("ยังไม่ตั้งราคาหลัก: ต้นทุน/ราคาว่าง · ไม่ระบุหน่วยหลักใช้หน่วยใหญ่สุด", () => {
    const rows = unitPriceTable(resolveUnitChain("หัว", rj45Tiers), {});
    expect(rows.every((r) => r.cost === null && r.price === null)).toBe(true);
    expect(row(rows, "ลัง").isMain).toBe(true);
  });

  it("สินค้าหน่วยเดียว: หน่วยหลักคือหน่วยเล็กสุด ไม่บวกปลีก", () => {
    const rows = unitPriceTable(resolveUnitChain("ชิ้น", []), { mainCost: 99.5, mainPrice: 150 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ isMain: true, isSmallest: true, retailMarkup: false, cost: 99.5, price: 150 });
  });

  it("unitPrice คืนราคาของหน่วยที่เลือก", () => {
    const chain = resolveUnitChain("หัว", rj45Tiers);
    expect(unitPrice(chain, { mainUnit: "ลัง", mainPrice: 8300 }, "แพ็ค")).toBe(42);
    expect(unitPrice(chain, { mainUnit: "ลัง", mainPrice: 8300 }, "ถุง")).toBeNull();
  });
});

describe("normalizeUnitPricing", () => {
  it("ตัดหน่วยที่ไม่มี ค่าติดลบ ข้อความ และหน่วยหลักที่ไม่อยู่ในสาย", () => {
    const chain = resolveUnitChain("หัว", rj45Tiers);
    expect(normalizeUnitPricing({
      mainUnit: "พาเลท", mainCost: "6500", mainPrice: -1, retailMarkupPct: "",
      overrides: { หัว: { price: 6, cost: "x" }, ถุง: { price: 1 }, แพ็ค: { price: -5 } },
    }, chain)).toEqual({ mainUnit: "ลัง", mainCost: 6500, mainPrice: null, retailMarkupPct: 10, overrides: { หัว: { price: 6 } } });
  });
});

const cable = {
  unit: "เมตร",
  conversions: [{ toUnit: "ขด", relativeRate: 305, relativeToUnit: "เมตร", rateToBase: 305 }],
  unitPricing: { mainUnit: "ขด", mainCost: 2800, mainPrice: 3200 },
};

describe("normalizeConversions", () => {
  it("แก้ rateToBase ให้สะสม ตัดขั้นเสีย และเก็บบาร์โค้ด", () => {
    const out = normalizeConversions("หัว", [
      { toUnit: "แพ็ค", relativeRate: 10, relativeToUnit: "หัว", rateToBase: 10, barcode: " 885 " },
      { toUnit: "กล่อง", relativeRate: 10, relativeToUnit: "แพ็ค", rateToBase: 10 },
      { toUnit: "ลัง", relativeRate: 20, relativeToUnit: "กล่อง", rateToBase: 20 },
      { toUnit: "พาเลท", relativeRate: 5, relativeToUnit: "ไม่มี" },
      { toUnit: "แพ็ค", relativeRate: 12, relativeToUnit: "หัว" },
    ]);
    expect(out.map((t) => [t.toUnit, t.rateToBase])).toEqual([["แพ็ค", 10], ["กล่อง", 100], ["ลัง", 2000]]);
    expect(out[0].barcode).toBe("885");
  });
});

describe("หน่วยในบรรทัดเอกสาร", () => {
  it("เปิดใช้เฉพาะสินค้าที่ตั้ง unitPricing แล้ว (สินค้าเดิมนับหน่วยเดียวเหมือนเดิม)", () => {
    expect(unitsEnabled(cable)).toBe(true);
    const legacy = { unit: "ชิ้น", conversions: [{ toUnit: "กล่อง", relativeRate: 10, relativeToUnit: "ชิ้น" }] };
    expect(unitsEnabled(legacy)).toBe(false);
    expect(productUnitChain(legacy)).toEqual([{ unit: "ชิ้น", rateToBase: 1 }]);
    expect(lineUnitFields(legacy, "กล่อง")).toEqual({ uomConversionFactor: 1, baseUom: "กล่อง" });
  });

  it("ขายเป็นขด = 305 เมตร · ขายเป็นเมตร = 1 · หน่วยที่ไม่รู้จัก = 1", () => {
    expect(lineUnitFields(cable, "ขด")).toEqual({ uomConversionFactor: 305, baseUom: "เมตร" });
    expect(lineUnitFields(cable, "เมตร")).toEqual({ uomConversionFactor: 1, baseUom: "เมตร" });
    expect(lineUnitFields(cable, "ม้วน")).toEqual({ uomConversionFactor: 1, baseUom: "ม้วน" });
    expect(lineUnitFields(null, "ชิ้น")).toEqual({ uomConversionFactor: 1, baseUom: "ชิ้น" });
  });

  it("จำนวนหน่วยเล็กสุดของบรรทัด · ไม่มีตัวแปลง = 1", () => {
    expect(lineBaseQty({ qty: 2, uomConversionFactor: 305 })).toBe(610);
    expect(lineBaseQty({ qty: 1.5, uomConversionFactor: 2000 })).toBe(3000);
    expect(lineBaseQty({ quantity: 7 })).toBe(7);
    expect(lineBaseQty({ qty: 3, uomConversionFactor: -1 })).toBe(3);
  });

  it("ค้างเบิกของใบสั่งขายนับเป็นหน่วยเล็กสุด", () => {
    const so = {
      items: [
        { productId: "CABLE", qty: 2, uomConversionFactor: 305 },
        { productId: "CABLE", qty: 15, uomConversionFactor: 1 },
        { productId: "RJ45", qty: 1, uomConversionFactor: 100 },
      ],
      picked: { CABLE: 300 },
    };
    const left = soPickRemaining(so);
    expect(left.get("CABLE")).toBe(625 - 300);
    expect(left.get("RJ45")).toBe(100);
  });
});

describe("toBaseMovement (รับของ/รับคืนเป็นหน่วยเล็กสุด)", () => {
  it("2 ขด ขดละ 2,800 (305 เมตร) → 610 เมตร ต้นทุนเมตรละ 9.180328 ไม่ปัดขึ้น มูลค่ารวมเท่าเดิม", () => {
    const m = toBaseMovement(2, 2800, 305);
    expect(m).toEqual({ quantity: 610, unitCost: 9.180328, factor: 305 });
    expect(Math.round(m.quantity * m.unitCost * 100) / 100).toBe(5600);
  });
  it("RJ45 1 ลัง 6,500 → 2,000 หัว หัวละ 3.25", () => {
    expect(toBaseMovement(1, 6500, 2000)).toEqual({ quantity: 2000, unitCost: 3.25, factor: 2000 });
  });
  it("ไม่มีตัวแปลงหรือค่าเสีย = 1 (ต้นทุนเดิมไม่ถูกปัด)", () => {
    expect(toBaseMovement(3, 12.3456789, undefined)).toEqual({ quantity: 3, unitCost: 12.3456789, factor: 1 });
    expect(toBaseMovement(3, 10, 0).factor).toBe(1);
  });
});
