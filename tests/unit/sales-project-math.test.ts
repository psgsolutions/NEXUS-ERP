import { describe, expect, it } from "vitest";
import { creditStatus, invoiceOutstanding } from "@/lib/receivables";
import { milestoneTotals, projectContractValue, projectOutlook, projectsBudgetUse } from "@/lib/project-outlook";
import { invoiceLineUnit, invoicePosition } from "@/lib/cndn";
import { priceBelowStandard } from "@/lib/line-amounts";

describe("ยอดค้างลูกหนี้และวงเงินเครดิต", () => {
  it("ใช้ยอดคงเหลือหลังรับชำระบางส่วน ไม่นับใบที่ยกเลิก ลบ หรือตัวอย่าง", () => {
    expect(invoiceOutstanding({ grandTotal: 1070, balance: 70, paymentStatus: "partial" })).toBe(70);
    expect(invoiceOutstanding({ grandTotal: 1070, paidAmount: 1000 })).toBe(70);
    expect(invoiceOutstanding({ grandTotal: 1070, paymentStatus: "paid" })).toBe(0);
    for (const x of [{ status: "cancelled" }, { isDeleted: true }, { isSample: true }]) expect(invoiceOutstanding({ grandTotal: 1070, ...x })).toBe(0);
  });
  it("เท่าวงเงินพอดีผ่าน เกินหนึ่งสตางค์ไม่ผ่าน วงเงิน 0 = ไม่จำกัด", () => {
    const inv = [{ grandTotal: 1000, balance: 400 }, { grandTotal: 5000, balance: 0, status: "cancelled" }];
    expect(creditStatus({ creditLimit: 1000 }, inv, 600)).toMatchObject({ outstanding: 400, remaining: 600, exceeded: false });
    expect(creditStatus({ credit_limit: 1000 }, inv, 600.01).exceeded).toBe(true);
    expect(creditStatus({}, inv, 1e9)).toMatchObject({ hasLimit: false, exceeded: false });
  });
});

describe("ภาพรวมโครงการ", () => {
  it("ใช้งบเร็วกว่าความคืบหน้า คาดการณ์จากอัตราใช้จริง", () => {
    expect(projectOutlook({ budget: 1000, allocatedCost: 700, actualCost: 400, progress: 50 })).toMatchObject({ forecast: 800, profit: 200, margin: 20, use: 57 });
    expect(projectOutlook({ budget: 1000, allocatedCost: 700, actualCost: 100, progress: 50 })).toMatchObject({ forecast: 700, profit: 300 });
    expect(projectOutlook({ budget: 1000 })).toMatchObject({ profit: null, margin: null, use: null });
  });
  it("% ใช้งบรวมทุกโครงการ", () => {
    expect(projectsBudgetUse([{ allocatedCost: 100, actualCost: 50 }, { allocatedCost: 300, actualCost: 50 }])).toBe(25);
    expect(projectsBudgetUse([])).toBeNull();
  });
  it("งวดเงินเทียบมูลค่าสัญญารวม VAT", () => {
    const contract = projectContractValue({ budget: 1000, budgetSummary: { grandTotalWithVat: 1070 } });
    expect(contract).toBe(1070);
    expect(projectContractValue({ budget: 1000 })).toBe(1000);
    expect(milestoneTotals([{ weight: "30", amount: "321" }, { weight: "70", amount: "749" }], contract)).toEqual({ weight: 100, amount: 1070, amountPct: 100, amountMatches: true });
    expect(milestoneTotals([{ weight: 30, amount: 300 }], contract).amountMatches).toBe(false);
  });
});

describe("ใบลดหนี้/เพิ่มหนี้และราคามาตรฐาน", () => {
  it("มูลค่าปัจจุบันของใบกำกับและราคาต่อหน่วยหลังส่วนลด", () => {
    expect(invoicePosition({ subTotal: 1000, creditNoteTotal: 100.1, debitNoteTotal: 50, grandTotal: 1070, balance: 500 })).toEqual({ value: 949.9, balance: 500 });
    expect(invoicePosition({ subTotal: 1000, grandTotal: 1070, paidAmount: 70 })).toEqual({ value: 1000, balance: 1000 });
    expect(invoiceLineUnit({ qty: 3, price: 100, discountType: "PERCENT", discountValue: 10 })).toBe(90);
    expect(invoiceLineUnit({ qty: 2, price: 100, discountType: "AMOUNT", discountValue: 50 })).toBe(75);
  });
  it("เตือนเมื่อราคาต่ำกว่ามาตรฐานเกินเกณฑ์", () => {
    expect(priceBelowStandard(80, 100, 10)).toEqual({ below: true, percent: 20 });
    expect(priceBelowStandard(90, 100, 10)).toEqual({ below: false, percent: 0 });
    expect(priceBelowStandard(0, 100, 10).below).toBe(false);
  });
});
