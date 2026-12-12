import { describe, expect, it } from "vitest";
import { calculateERPDocument } from "@/lib/erp-logic";
import {
  QUOTATION_DOC_DISCOUNT_DEFAULT, docDiscountTypeOf, quotationLineAmounts, quotationSummary, quotationVatType, toQuotationCalcLines,
} from "@/lib/quotation-calc";

/** บรรทัดแบบที่หน้าจอถือ (price/cost) */
const screenLines = [
  { id: 1, itemType: "GROUP_HEADER", qty: 0, price: 0, name: "หมวด Network" },
  { id: 2, itemType: "PRODUCT", qty: 3, price: 1234.57, cost: 900, discountType: "PERCENT", discountValue: 7.5, whtRate: 0 },
  { id: 3, itemType: "SERVICE", qty: 2, price: 4999.99, cost: 3000, discountType: "AMOUNT", discountValue: 333.33, whtRate: 3 },
  { id: 4, itemType: "LABOR", qty: 1, price: 2500, costPrice: 1800, discountType: "PERCENT", discountValue: 0, whtRate: 3 },
];
/** บรรทัดเดียวกันแบบที่บันทึกในฐานข้อมูล (unitPrice/costPrice) */
const savedLines = screenLines.map(({ price, cost, costPrice, ...l }: any) => ({ ...l, unitPrice: price, costPrice: cost ?? costPrice }));

/** สูตรเดิมของหน้าสร้างใบเสนอราคา (ก่อนแยกออกมา) ใช้เทียบว่าผลไม่เปลี่ยน */
const legacyNewPage = (items: any[], taxType: any, whtRate: number, vatRate: number, dType: any, dValue: number) =>
  calculateERPDocument(items.map((i) => ({
    id: i.id, qty: Number(i.qty) || 0, costPrice: Number(i.cost ?? i.costPrice) || 0, projectPrice: Number(i.price) || 0, retailPrice: Number(i.price) || 0,
    whtRate: i.whtRate !== undefined ? Number(i.whtRate) : undefined, itemType: i.itemType, discountType: i.discountType,
    discountValue: Number(i.discountValue) || 0, isGroupHeader: i.isGroupHeader || i.itemType === "GROUP_HEADER",
  })), taxType, true, whtRate, vatRate, dType, dValue);

describe("quotation-calc: สูตรยอดใบเสนอราคาชุดเดียว", () => {
  const cases = [
    { taxType: "EXCLUSIVE", dType: "AMOUNT", dValue: 500 },
    { taxType: "EXCLUSIVE", dType: "PERCENT", dValue: 5 },
    { taxType: "INCLUSIVE", dType: "AMOUNT", dValue: 1000 },
    { taxType: "NON_VAT", dType: "PERCENT", dValue: 0 },
  ] as const;

  for (const c of cases) {
    it(`ผลเท่าสูตรเดิมของหน้าสร้าง (${c.taxType}, ส่วนลด ${c.dType} ${c.dValue})`, () => {
      const r = quotationSummary({ lines: screenLines, taxType: c.taxType, vatRate: 7, whtRate: 0, docDiscountType: c.dType, docDiscountValue: c.dValue });
      expect(r).toEqual(legacyNewPage(screenLines, c.taxType, 0, 7, c.dType, c.dValue));
    });

    it(`บรรทัดจากหน้าจอกับจากฐานข้อมูลได้ยอดเท่ากัน (${c.taxType}, ${c.dType})`, () => {
      const input = { taxType: c.taxType, vatRate: 7, docDiscountType: c.dType, docDiscountValue: c.dValue, ignoreLineWht: true };
      const a = quotationSummary({ ...input, lines: screenLines });
      const b = quotationSummary({ ...input, lines: savedLines });
      expect(b.grandTotal).toBe(a.grandTotal);
      expect(b.subTotal).toBe(a.subTotal);
      expect(b.vatAmount).toBe(a.vatAmount);
      expect(b.profitMargin).toBe(a.profitMargin);
    });
  }

  it("ยอดรวม = ก่อน VAT + VAT และยอดสุทธิ = ยอดรวม − หัก ณ ที่จ่าย", () => {
    const r = quotationSummary({ lines: screenLines, taxType: "EXCLUSIVE", vatRate: 7, docDiscountType: "AMOUNT", docDiscountValue: 0 });
    expect(Math.round(r.grandTotal * 100)).toBe(Math.round(r.subTotal * 100) + Math.round(r.vatAmount * 100));
    expect(Math.round(r.netPayable * 100)).toBe(Math.round(r.grandTotal * 100) - Math.round(r.whtAmount * 100));
    expect(r.whtAmount).toBeGreaterThan(0);
  });

  it("ไม่อ่าน discountString เก่า: ส่วนลดมาจาก discountType/discountValue เท่านั้น", () => {
    const r = quotationSummary({ lines: [{ qty: 1, price: 1000, discount: "50%", discountType: "PERCENT", discountValue: 10 } as any], taxType: "NON_VAT" });
    expect(r.subTotal).toBe(900);
  });

  it("ส่วนลดท้ายบิลไม่ระบุประเภท = จำนวนเงิน (หน้าสร้าง หน้าแก้ และ server ใช้ค่าเดียวกัน)", () => {
    expect(QUOTATION_DOC_DISCOUNT_DEFAULT).toBe("AMOUNT");
    expect(docDiscountTypeOf(undefined)).toBe("AMOUNT");
    expect(docDiscountTypeOf("PERCENT")).toBe("PERCENT");
    expect(docDiscountTypeOf("x")).toBe("AMOUNT");
  });

  it("ประเภทภาษีเก่า NONE/EXEMPT = ไม่มี VAT ค่าแปลก = แยก VAT", () => {
    expect(quotationVatType("none")).toBe("NON_VAT");
    expect(quotationVatType("EXEMPT")).toBe("NON_VAT");
    expect(quotationVatType("inclusive_auto")).toBe("INCLUSIVE_AUTO");
    expect(quotationVatType(undefined)).toBe("EXCLUSIVE");
    expect(quotationVatType("weird")).toBe("EXCLUSIVE");
  });

  it("ignoreLineWht ตั้งอัตราหัก ณ ที่จ่ายรายบรรทัดเป็น 0", () => {
    expect(toQuotationCalcLines(screenLines, { ignoreLineWht: true }).every((l) => l.whtRate === 0)).toBe(true);
    expect(toQuotationCalcLines([{ qty: 1, price: 1 }])[0].whtRate).toBeUndefined();
  });
});

describe("quotationLineAmounts: ยอดบรรทัดในตาราง", () => {
  it("ประเภทส่วนลดว่าง = % (ผู้ใช้ตัดสิน 2026-12-12 ตรงกับ server/PDF/doc-totals)", () => {
    expect(quotationLineAmounts({ qty: 1, price: 1000, discountValue: 10 }).net).toBe(900);
    expect(quotationSummary({ lines: [{ qty: 1, price: 1000, discountValue: 10 }], taxType: "NON_VAT" }).subTotal).toBe(900);
  });
  it("ส่วนลด % คิดเป็นสตางค์", () => {
    expect(quotationLineAmounts({ qty: 3, price: 1234.57, discountType: "PERCENT", discountValue: 7.5 })).toEqual({ gross: 3703.71, discount: 277.78, net: 3425.93 });
  });
  it("ส่วนลดจำนวนเงินไม่เกินยอดบรรทัดและไม่ติดลบ", () => {
    expect(quotationLineAmounts({ qty: 1, price: 100, discountType: "AMOUNT", discountValue: 500 }).net).toBe(0);
    expect(quotationLineAmounts({ qty: 1, price: 100, discountType: "AMOUNT", discountValue: -50 }).net).toBe(100);
  });
  it("หัวข้อกลุ่ม = 0 และรับ unitPrice จากฐานข้อมูลได้", () => {
    expect(quotationLineAmounts({ itemType: "GROUP_HEADER", qty: 5, price: 100 }).net).toBe(0);
    expect(quotationLineAmounts({ qty: 2, unitPrice: 50 }).net).toBe(100);
  });
  it("ยอดสุทธิรวมทุกบรรทัดเท่ากับยอดหลังส่วนลดบรรทัดของทั้งใบ", () => {
    const sum = screenLines.reduce((s, l) => s + Math.round(quotationLineAmounts(l).net * 100), 0);
    const r = quotationSummary({ lines: screenLines, taxType: "NON_VAT" });
    expect(sum).toBe(Math.round((r.grossSubTotal - r.lineDiscountTotal) * 100));
  });
});
