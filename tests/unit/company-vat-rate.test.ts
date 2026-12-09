import { describe, expect, it } from "vitest";
import { computeDocTotals } from "@/lib/doc-totals";
import { quotationTotals } from "@/lib/project-quotation";
import { calculateFinancials } from "@/lib/erp-logic";

// อัตรา VAT จากตั้งค่าบริษัท (settings.vatRate): ไม่ส่ง = 7% เหมือนเดิม, ส่งอัตราอื่นได้ และคิดเป็นสตางค์
const lines = [{ qty: 2, price: 500, cost: 300 }, { qty: 1, price: 1000, cost: 700, whtRate: 3 }];

describe("computeDocTotals: vatRate", () => {
  it("ค่าเริ่มต้น 7% เท่าเดิม", () => {
    expect(computeDocTotals(lines, "exclusive", "lines")).toEqual(computeDocTotals(lines, "exclusive", "lines", 0, 7));
    expect(computeDocTotals(lines, "exclusive", 0)).toMatchObject({ subTotal: 2000, vatAmount: 140, grandTotal: 2140 });
  });
  it("อัตราอื่น (9%, 10%) ทั้งแยกและรวม VAT", () => {
    expect(computeDocTotals(lines, "exclusive", 0, 0, 9)).toMatchObject({ subTotal: 2000, vatAmount: 180, grandTotal: 2180 });
    const inc = computeDocTotals([{ qty: 1, price: 1100 }], "inclusive", 0, 0, 10);
    expect(inc).toMatchObject({ subTotal: 1000, vatAmount: 100, grandTotal: 1100 });
    // หัก ณ ที่จ่ายรายบรรทัดในใบรวม VAT ใช้ฐานก่อน VAT ตามอัตราเดียวกัน: 1,100 / 1.10 × 3% = 30
    expect(computeDocTotals([{ qty: 1, price: 1100, whtRate: 3 }], "inclusive", "lines", 0, 10).whtAmount).toBe(30);
  });
});

describe("project-quotation quotationTotals: vatRate", () => {
  const q = [{ lineTotal: 1000, whtRate: 3 }];
  it("ค่าเริ่มต้น 7% และอัตราอื่น", () => {
    expect(quotationTotals(q, "EXCLUSIVE")).toMatchObject({ vatAmount: 70, grandTotal: 1070, whtAmount: 30 });
    expect(quotationTotals(q, "EXCLUSIVE", 0, 10)).toMatchObject({ vatAmount: 100, grandTotal: 1100, whtAmount: 30 });
    expect(quotationTotals([{ lineTotal: 1100, whtRate: 3 }], "INCLUSIVE", 0, 10)).toMatchObject({ vatAmount: 100, whtAmount: 30 });
  });
});

describe("calculateFinancials (ใบสั่งซื้อรุ่นเก่า): สตางค์ + vatRate", () => {
  it("ยอดรวม = ก่อน VAT + VAT พอดี", () => {
    const ex = calculateFinancials([{ qty: 3, price: 33.33 }], "Exclusive");
    expect(ex).toMatchObject({ net: 99.99, vat: 7, total: 106.99 });
    const inc = calculateFinancials([{ qty: 1, price: 100 }], "Inclusive");
    expect(inc.net + inc.vat).toBe(100);
    expect(inc).toMatchObject({ net: 93.46, vat: 6.54, total: 100 });
    expect(calculateFinancials([{ qty: 1, price: 100 }], "Exclusive", 0, 10)).toMatchObject({ vat: 10, total: 110 });
  });
});
