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

describe("ใบลดหนี้/เพิ่มหนี้: อัตรา VAT ของบริษัท", async () => {
  const { cndnAmounts, cndnLines } = await import("@/lib/cndn");
  it("cndnAmounts ค่าเริ่มต้น 7% และอัตราอื่น", () => {
    expect(cndnAmounts(1000, { vatAmount: 70 })).toMatchObject({ amount: 1000, vatAmount: 70, totalAmount: 1070, vatRate: 7 });
    expect(cndnAmounts(1000, { vatAmount: 100 }, 10)).toMatchObject({ vatAmount: 100, totalAmount: 1100, vatRate: 10 });
    expect(cndnAmounts(1000, { vatAmount: 0 }, 10)).toMatchObject({ vatAmount: 0, vatRate: 0 });
  });
  it("cndnLines ใบรวม VAT ถอดฐานตามอัตราที่ส่ง", () => {
    const inv = { vatType: "inclusive", subTotal: 1000, items: [{ lineNo: 1, qty: 1, price: 1100 }] };
    const line = cndnLines(inv, [{ lineNo: 1, qty: 1 }] as any, "CN", 10);
    expect(line.error).toBe("");
    const def = cndnLines({ ...inv, subTotal: 1028.04 }, [{ lineNo: 1, qty: 1 }] as any, "CN");
    expect(def.error).toBe("");
    expect(line.amount).toBeGreaterThan(0);
  });
});

describe("sanitizeLines: อัตราหัก ณ ที่จ่ายจากตั้งค่า", async () => {
  const { sanitizeLines } = await import("@/lib/doc-totals");
  it("ค่าเริ่มต้นรับเฉพาะ 0/1/2/3/5 และรับอัตราที่บริษัทตั้งเพิ่ม", () => {
    expect(sanitizeLines([{ name: "ก", qty: 1, price: 10, whtRate: 1.5 }])[0].whtRate).toBe(0);
    expect(sanitizeLines([{ name: "ก", qty: 1, price: 10, whtRate: 3 }])[0].whtRate).toBe(3);
    expect(sanitizeLines([{ name: "ก", qty: 1, price: 10, whtRate: 1.5 }], 300, [0, 1.5, 3])[0].whtRate).toBe(1.5);
  });
});

describe("findAnomalies: ภาษีขายไม่ตรงอัตราของบริษัท", async () => {
  const { findAnomalies } = await import("@/lib/management-reports");
  const inv = (vatAmount: number) => ({ companyId: "c1", invoiceNo: "INV-1", issueDate: "2026-12-01", subTotal: 1000, vatAmount, items: [] });
  const vatIssues = (rows: any[]) => rows.filter((a) => a.kind.startsWith("ภาษีขายไม่ตรง"));
  it("7% ไม่เตือนเมื่อถูก และเตือนตามอัตราที่ส่ง", () => {
    const d = (v: number) => ({ invoices: [inv(v)], expenses: [], payments: [], journals: [] });
    expect(vatIssues(findAnomalies(d(70), "2026-12-01", "2026-12-31", "c1"))).toHaveLength(0);
    expect(vatIssues(findAnomalies(d(100), "2026-12-01", "2026-12-31", "c1", 10))).toHaveLength(0);
    const bad = vatIssues(findAnomalies(d(70), "2026-12-01", "2026-12-31", "c1", 10));
    expect(bad).toHaveLength(1);
    expect(bad[0].kind).toBe("ภาษีขายไม่ตรง 10%");
  });
});
