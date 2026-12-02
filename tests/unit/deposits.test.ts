import { describe, expect, it } from "vitest";
import { deductionProblem, depositAmounts, depositRoom, invoiceAfterDeposit, openDeposits, salesOrderTotals, sumDeposits } from "@/lib/deposits";
import { outputVatRows } from "@/lib/vat-reports";
import { computePP30 } from "@/lib/tax-calc";

describe("salesOrderTotals", () => {
  it("แยกภาษี: ยอดรวม = ก่อน VAT + VAT", () => {
    expect(salesOrderTotals({ vatType: "Exclude VAT", subTotal: 100000 }, 7)).toEqual({ vatType: "Exclude VAT", subTotal: 100000, vatAmount: 7000, grandTotal: 107000 });
  });
  it("รวมภาษี: แยก VAT จากยอดรวม", () => {
    const t = salesOrderTotals({ vatType: "Inclusive", grandTotal: 225400 }, 7);
    expect(t.grandTotal).toBe(225400);
    expect(t.subTotal + t.vatAmount).toBeCloseTo(225400, 2);
    expect(t.subTotal).toBe(210654.21);
  });
  it("ไม่มี VAT", () => {
    expect(salesOrderTotals({ vatType: "Non-VAT", grandTotal: 5000 }, 7)).toEqual({ vatType: "Non-VAT", subTotal: 5000, vatAmount: 0, grandTotal: 5000 });
  });
});

describe("depositAmounts", () => {
  it("แยกมัดจำรวม VAT เป็นฐาน + VAT และหัก ณ ที่จ่ายจากฐาน", () => {
    const d = depositAmounts(32100, "Exclude VAT", 7, 3);
    expect(d).toEqual({ gross: 32100, base: 30000, vat: 2100, wht: 900, cash: 31200 });
  });
  it("ใบสั่งขายไม่มี VAT ไม่มีภาษีขาย", () => {
    expect(depositAmounts(10000, "Non-VAT", 7)).toEqual({ gross: 10000, base: 10000, vat: 0, wht: 0, cash: 10000 });
  });
  it("เศษสตางค์: ฐาน + VAT = ยอดรับเสมอ", () => {
    for (const g of [0.01, 1, 99.99, 1234.57, 100000.03]) {
      const d = depositAmounts(g, "Include VAT", 7);
      expect(Math.round((d.base + d.vat) * 100)).toBe(Math.round(g * 100));
    }
  });
});

const rc = (id: string, data: any) => ({ id, data: { docKind: "deposit", status: "posted", ...data } });

describe("openDeposits / depositRoom", () => {
  const list = [
    rc("RE-002", { receiptNo: "RE-002", depositGross: 10700, taxBase: 10000, vatAmount: 700 }),
    rc("RE-001", { receiptNo: "RE-001", depositGross: 21400, taxBase: 20000, vatAmount: 1400, totalWht: 600 }),
    rc("RE-003", { receiptNo: "RE-003", depositGross: 5000, status: "cancelled" }),
    rc("RE-004", { receiptNo: "RE-004", depositGross: 5000, appliedInvoiceNo: "IV-1" }),
    rc("RE-005", { receiptNo: "RE-005", depositGross: 5000, isDeleted: true }),
    { id: "RE-006", data: { receiptNo: "RE-006", amount: 5000, lines: [{}] } },
  ];
  it("เอาเฉพาะมัดจำที่ยังไม่ถูกหัก เรียงตามเลข", () => {
    const open = openDeposits(list);
    expect(open.map((d) => d.receiptNo)).toEqual(["RE-001", "RE-002"]);
    expect(sumDeposits(open)).toEqual({ receiptNos: ["RE-001", "RE-002"], gross: 32100, base: 30000, vat: 2100, wht: 600 });
  });
  it("รับเพิ่มได้ไม่เกินยอดใบสั่งขาย", () => {
    expect(depositRoom(107000, openDeposits(list))).toBe(74900);
    expect(depositRoom(30000, openDeposits(list))).toBe(0);
  });
});

describe("invoiceAfterDeposit", () => {
  const doc = salesOrderTotals({ vatType: "Exclude VAT", subTotal: 100000 }, 7);
  const dep = sumDeposits([{ receiptNo: "RE-001", gross: 32100, base: 30000, vat: 2100, wht: 900 }]);

  it("ยอดค้าง ภาษีขายที่เหลือ และบัญชีลงตัว", () => {
    const a = invoiceAfterDeposit(doc, dep, 3000);
    expect(a).toMatchObject({ paidAmount: 32100, balance: 74900, whtAmount: 2100, netPayable: 72800, arDebit: 74900, depositDebit: 30000, vatCredit: 4900, paymentStatus: "partial" });
    // Dr = Cr
    expect(a.arDebit + a.depositDebit).toBeCloseTo(a.total, 2);
    expect(doc.subTotal + a.vatCredit).toBeCloseTo(a.total, 2);
    // VAT มัดจำ + VAT ใบกำกับ = VAT ทั้งงาน
    expect(dep.vat + a.vatCredit).toBe(doc.vatAmount);
  });
  it("ไม่มีมัดจำ = ใบปกติ", () => {
    const a = invoiceAfterDeposit(doc, sumDeposits([]), 0);
    expect(a).toMatchObject({ paidAmount: 0, balance: 107000, arDebit: 107000, depositDebit: 0, vatCredit: 7000, total: 107000, paymentStatus: "unpaid" });
  });
  it("มัดจำเต็มจำนวน = ชำระครบ", () => {
    const full = sumDeposits([{ receiptNo: "RE-1", gross: 107000, base: 100000, vat: 7000, wht: 0 }]);
    expect(invoiceAfterDeposit(doc, full, 3000)).toMatchObject({ balance: 0, whtAmount: 0, netPayable: 0, vatCredit: 0, paymentStatus: "paid" });
  });
  it("มัดจำเกินยอด/VAT ไม่ตรงประเภท ถูกปฏิเสธ", () => {
    expect(deductionProblem(doc, dep)).toBeNull();
    expect(deductionProblem(doc, sumDeposits([{ receiptNo: "x", gross: 200000, base: 186915.89, vat: 13084.11, wht: 0 }]))).toMatch(/มากกว่ายอดรวม/);
    const nonVat = salesOrderTotals({ vatType: "Non-VAT", grandTotal: 100000 }, 7);
    expect(deductionProblem(nonVat, dep)).toMatch(/ภาษีขาย/);
  });
});

describe("รายงานภาษีขายกับมัดจำ", () => {
  const invoice = { id: "i1", invoiceNo: "IV-001", issueDate: "2026-12-20", subTotal: 100000, vatAmount: 7000, orderRefNo: "SO-1", depositDeducted: { base: 30000, vat: 2100 } };
  const deposit = { id: "RE-001", receiptNo: "RE-001", docKind: "deposit", isTaxInvoice: true, paymentDate: "2026-11-05", taxBase: 30000, vatAmount: 2100, salesOrderNo: "SO-1", lines: [] };

  it("มัดจำนับเดือนที่รับเงิน ใบกำกับนับเฉพาะส่วนที่เหลือ", () => {
    const nov = outputVatRows([invoice], [], "2026-11", [deposit]);
    expect(nov).toEqual([expect.objectContaining({ docNo: "RE-001", refNo: "SO-1", base: 30000, vat: 2100, kind: "ใบรับเงินมัดจำ/ใบกำกับภาษี" })]);
    const dec = outputVatRows([invoice], [], "2026-12", [deposit]);
    expect(dec).toEqual([expect.objectContaining({ docNo: "IV-001", base: 70000, vat: 4900 })]);
  });
  it("มัดจำที่ยกเลิกไม่อยู่ในรายงาน", () => {
    expect(outputVatRows([], [], "2026-11", [{ ...deposit, status: "cancelled" }])).toEqual([]);
  });
  it("ภ.พ.30 จากเอกสาร (ไม่มีสมุดรายวัน) ไม่นับ VAT มัดจำซ้ำ", () => {
    const p = computePP30("c1", "2026-12", [], [invoice]);
    expect(p.outputVat).toBe(4900);
    expect(p.salesBase).toBe(70000);
  });
});
