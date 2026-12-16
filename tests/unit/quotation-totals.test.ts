import { describe, expect, it } from "vitest";
import { normalizeLines, quotationTotals } from "@/lib/quotation.server";
import { calculateERPDocument } from "@/lib/erp-logic";

const raw = [
  { itemType: "GROUP_HEADER", productName: "หมวด" },
  { productName: "ตู้", qty: 2, unitPrice: 1500, costPrice: 900, discountType: "PERCENT", discountValue: 10 },
  { productName: "สาย", qty: 3, unitPrice: 333.33, costPrice: 200, discountType: "AMOUNT", discountValue: 50 },
];

describe("quotation header totals are recomputed on the server", () => {
  it("ignores tampered totals from the screen", () => {
    const header = { taxType: "EXCLUSIVE", docDiscountType: "AMOUNT", docDiscountValue: 100, grandTotal: 1, subTotal: 1, vatAmount: 0 };
    const t = quotationTotals(header, normalizeLines(raw));
    // (3000 − 300) + (999.99 − 50) − 100 = 3549.99 · VAT 7% = 248.50
    expect(t.subTotal).toBe(3549.99);
    expect(t.vatAmount).toBe(248.5);
    expect(t.grandTotal).toBe(3798.49);
    expect(t.netPayable).toBe(3798.49);
  });

  it("matches the screen calculation for VAT-inclusive prices and percent bill discount", () => {
    const header = { taxType: "INCLUSIVE", docDiscountType: "PERCENT", docDiscountValue: 5 };
    const t = quotationTotals(header, normalizeLines(raw));
    const screen = calculateERPDocument(normalizeLines(raw).map((l, i) => ({ id: String(i), qty: l.qty, costPrice: l.costPrice, projectPrice: l.unitPrice, retailPrice: l.unitPrice, itemType: l.itemType, discountType: l.discountType, discountValue: l.discountValue, isGroupHeader: l.itemType === "GROUP_HEADER" })), "INCLUSIVE", true, 0, 7, "PERCENT", 5);
    expect(t.grandTotal).toBeCloseTo(screen.grandTotal, 2);
    expect(t.vatAmount).toBeCloseTo(screen.vatAmount, 2);
  });

  it("caps withholding tax and recomputes net payable", () => {
    const t = quotationTotals({ taxType: "EXCLUSIVE", whtAmount: 999999 }, normalizeLines([{ productName: "งาน", qty: 1, unitPrice: 1000 }]));
    expect(t.whtAmount).toBe(150);
    expect(t.netPayable).toBe(1070 - 150);
  });
});

describe("ส่วนลดท้ายบิลเกินจริง", () => {
  const lines = [{ productName: "ตู้", qty: 1, unitPrice: 1000, costPrice: 600 }];
  const calc = (type: "PERCENT" | "AMOUNT", value: number) =>
    calculateERPDocument([{ id: "1", qty: 1, costPrice: 600, projectPrice: 1000, retailPrice: 1000 } as any], "EXCLUSIVE", true, 0, 7, type, value);

  it("% เกิน 100 คิดเป็น 100% (เช่น 5,000 บาทที่ถูกสลับเป็น 5000%)", () => {
    const r = calc("PERCENT", 5000);
    expect(r.error).toBeUndefined();
    expect(r.docDiscountAmount).toBe(1000);
    expect(r.grandTotal).toBe(0);
  });

  it("ส่วนลดติดลบไม่เพิ่มยอด", () => {
    expect(calc("PERCENT", -10).docDiscountAmount).toBe(0);
    expect(calc("AMOUNT", -500).docDiscountAmount).toBe(0);
    expect(calc("AMOUNT", -500).grandTotal).toBe(1070);
  });

  it("server ไม่รับใบเสนอราคาที่ส่วนลดบาทเกินมูลค่ารายการ", () => {
    const header = { taxType: "EXCLUSIVE", docDiscountType: "AMOUNT", docDiscountValue: 5000 };
    expect(() => quotationTotals(header, normalizeLines(lines))).toThrow("ส่วนลดรวมมากกว่ามูลค่าสินค้า/บริการ");
  });

  it("ส่วนลด 100% พอดียังบันทึกได้ (ยอด 0)", () => {
    const header = { taxType: "EXCLUSIVE", docDiscountType: "PERCENT", docDiscountValue: 100 };
    expect(quotationTotals(header, normalizeLines(lines)).grandTotal).toBe(0);
  });
});

describe("normalizeLines ใช้สูตรบรรทัดเดียวกับหน้าจอ (สตางค์)", () => {
  it("ส่วนลด % ปัดเป็นสตางค์ ส่วนลดไม่ระบุประเภท = % และหัวข้อกลุ่ม = 0", () => {
    const [h, a, b, c] = normalizeLines([
      { itemType: "GROUP_HEADER", productName: "หมวด", qty: 1, unitPrice: 100 },
      { productName: "ก", qty: 3, unitPrice: 33.33, costPrice: 10.1, discountType: "PERCENT", discountValue: 7 },
      { productName: "ข", qty: 1, unitPrice: 1000, discountValue: 10 },
      { productName: "ค", qty: 1, unitPrice: 100, discountType: "amount", discountValue: 500 },
    ]);
    expect([h.discountAmount, h.lineTotal]).toEqual([0, 0]);
    expect([a.discountAmount, a.lineTotal, a.margin]).toEqual([7, 92.99, 23.23]);
    expect([b.discountType, b.discountAmount, b.lineTotal]).toEqual(["PERCENT", 100, 900]);
    expect([c.discountType, c.discountAmount, c.lineTotal]).toEqual(["AMOUNT", 100, 0]);
  });
});
