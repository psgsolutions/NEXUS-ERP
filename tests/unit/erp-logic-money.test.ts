import { describe, expect, it } from "vitest";
import { calculateERPDocument, calculateFinancials, calculateLineGP, type LineItem } from "@/lib/erp-logic";

const line = (over: Partial<LineItem> = {}): LineItem => ({
  id: "l", qty: 1, costPrice: 0, projectPrice: 0, retailPrice: 0, ...over,
});

describe("calculateERPDocument (สตางค์ผ่าน money.ts)", () => {
  it("EXCLUSIVE: ยอดรวม = ก่อน VAT + VAT และปัดครึ่งขึ้นถูกต้อง", () => {
    // 1.005 × 100 แบบ float = 100.4999… → สูตรเดิมปัด VAT ผิด 1 สตางค์ได้
    const r = calculateERPDocument([line({ projectPrice: 14.35 })], "EXCLUSIVE", true, 0, 7);
    expect(r.subTotal).toBe(14.35);
    expect(r.vatAmount).toBe(1.0); // 1.0045 → 1.00
    expect(r.grandTotal).toBe(15.35);
  });

  it("0.1 + 0.2 ไม่เพี้ยน", () => {
    const r = calculateERPDocument(
      [line({ id: "a", projectPrice: 0.1 }), line({ id: "b", projectPrice: 0.2 })],
      "NON_VAT",
    );
    expect(r.subTotal).toBe(0.3);
    expect(r.grandTotal).toBe(0.3);
    expect(r.netPayable).toBe(0.3);
  });

  it("INCLUSIVE: ก่อน VAT + VAT เท่ายอดเดิมพอดี", () => {
    const r = calculateERPDocument([line({ projectPrice: 100 })], "INCLUSIVE", true, 0, 7);
    expect(r.subTotal).toBe(93.46);
    expect(r.vatAmount).toBe(6.54);
    expect(r.grandTotal).toBe(100);
  });

  it("ใช้อัตรา VAT ที่ส่งเข้ามา (ตั้งค่าบริษัท)", () => {
    const r = calculateERPDocument([line({ projectPrice: 1000 })], "EXCLUSIVE", true, 0, 10);
    expect(r.vatAmount).toBe(100);
  });

  it("WHT รายบรรทัด กระจายส่วนลดเอกสารครบทุกสตางค์ และยอดสุทธิ = ยอดรวม − WHT", () => {
    const r = calculateERPDocument(
      [
        line({ id: "p", projectPrice: 1000, whtRate: 0 }),
        line({ id: "s1", projectPrice: 333.33, whtRate: 3 }),
        line({ id: "s2", projectPrice: 333.34, whtRate: 3 }),
      ],
      "EXCLUSIVE", true, 0, 7, "AMOUNT", 100,
    );
    expect(r.subTotal).toBe(1566.67);
    expect(r.vatAmount).toBe(109.67);
    expect(r.grandTotal).toBe(1676.34);
    // ฐานบริการหลังส่วนลด: 333.33 − 20.00 = 313.33 และ 333.34 − 20.00 = 313.34 → 9.40 + 9.40
    expect(r.whtAmount).toBe(18.8);
    expect(r.netPayable).toBe(1657.54);
  });

  it("มีบรรทัดติดลบ: ส่วนลดเอกสารแจกเฉพาะบรรทัดบวก ไม่ทำให้ฐาน WHT เพี้ยน", () => {
    const r = calculateERPDocument(
      [
        line({ id: "a", projectPrice: 1000, whtRate: 0 }),
        line({ id: "b", projectPrice: 1000, whtRate: 3 }),
        line({ id: "c", projectPrice: -1000, whtRate: 0 }),
      ],
      "NON_VAT", true, 0, 7, "AMOUNT", 100,
    );
    expect(r.subTotal).toBe(900);
    // b รับส่วนลด 50 → ฐาน 950 → WHT 28.50
    expect(r.whtAmount).toBe(28.5);
  });

  it("WHT ใน INCLUSIVE คิดจากฐานก่อน VAT", () => {
    const r = calculateERPDocument([line({ projectPrice: 1070, whtRate: 3 })], "INCLUSIVE", true, 0, 7);
    expect(r.subTotal).toBe(1000);
    expect(r.whtAmount).toBe(30);
    expect(r.netPayable).toBe(1040);
  });

  it("ส่วนลดรายบรรทัดแบบ % และส่วนลดเอกสารแบบ %", () => {
    const r = calculateERPDocument(
      [line({ projectPrice: 999.99, discountType: "PERCENT", discountValue: 10 })],
      "NON_VAT", true, 0, 7, "PERCENT", 5,
    );
    expect(r.lineDiscountTotal).toBe(100); // 99.999 → 100.00
    expect(r.docDiscountAmount).toBe(45); // 5% ของ 899.99 = 44.9995 → 45.00
    expect(r.subTotal).toBe(854.99);
  });

  it("ส่วนลดเกินยอด ปฏิเสธพร้อมข้อความไทย", () => {
    const r = calculateERPDocument(
      [line({ projectPrice: 1000, discountType: "AMOUNT", discountValue: 1200 })],
      "EXCLUSIVE",
    );
    expect(r.error).toBe("ส่วนลดรวมมากกว่ามูลค่าสินค้า/บริการ");
    expect(r.grandTotal).toBe(0);
  });

  it("GP% และหัวกลุ่มไม่นับยอด", () => {
    const r = calculateERPDocument(
      [line({ id: "h", isGroupHeader: true, projectPrice: 999 }), line({ projectPrice: 1000, costPrice: 666.66, qty: 3 })],
      "EXCLUSIVE",
    );
    expect(r.subTotal).toBe(3000);
    expect(r.totalCost).toBe(1999.98);
    expect(r.profitMargin).toBe(33.33);
  });
});

describe("calculateLineGP / calculateFinancials", () => {
  it("GP% ปัด 2 ตำแหน่ง", () => {
    expect(calculateLineGP(300, 200)).toBe(33.33);
    expect(calculateLineGP(0, 10)).toBe(0);
  });

  it("Non-VAT ปัดเป็นสตางค์", () => {
    const r = calculateFinancials([{ qty: 3, price: 0.1, cost: 0.05 }], "Non-VAT");
    expect(r.total).toBe(0.3);
    expect(r.profit).toBe(0.15);
  });
});
