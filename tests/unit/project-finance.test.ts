import { describe, expect, it } from "vitest";
import { constructionReferencePrice, factorF } from "@/lib/factor-f";
import { computeProjectBudget, milestoneAmounts } from "@/lib/project-budget";
import {
  effectiveBudgetAmount,
  applyFinanceExpenses, computeProjectFinance, defaultFinance, financeExpenseGap, financeInstallments, normalizeFinance, operatingExpensesOf, projectReferencePrice,
  type FinanceContext,
} from "@/lib/project-finance";

const ctx = (over: Partial<FinanceContext> = {}): FinanceContext => ({
  sector: "Government", typeCode: 4, eBidding: true, budgetAmount: 10_700_000, price: 10_000_000, equipCost: 6_000_000, laborCost: 1_500_000, otherExpenses: 500_000,
  vatRate: 7, startDate: "2027-01-01", durationDays: 180, warrantyMonths: 24, installments: [{ dueDay: 90, payPct: 40 }, { dueDay: 180, payPct: 60 }], ...over,
});

describe("Factor F (ว 481 · 26 มิ.ย. 2569)", () => {
  it("ตรงตารางที่จุดของแถว และค่าปลายสองด้าน", () => {
    expect(factorF(300_000).factor).toBe(1.3073);
    expect(factorF(10_000_000).factor).toBe(1.2942);
    expect(factorF(500_000_000).factor).toBe(1.1834);
    expect(factorF(500_000_000.01).factor).toBe(1.1787);
    expect(factorF(400_000_000, 15, 10).factor).toBe(1.1775);
  });
  it("ระหว่างช่วงเทียบอัตราส่วน 4 ตำแหน่ง", () => {
    // 12 ล้าน: 1.2942 − (1.2942−1.2519)×(2/5) = 1.27728 → 1.2773
    expect(factorF(12_000_000).factor).toBe(1.2773);
  });
  it("อัตราที่ไม่มีในตารางใช้ค่าใกล้สุดและบอกว่าประมาณ", () => {
    expect(factorF(1_000_000, 12, 0)).toMatchObject({ advancePct: 10, approximated: true });
    expect(factorF(1_000_000, 10, 5).approximated).toBe(false);
  });
  it("ครุภัณฑ์ไม่คูณ Factor F บวกเฉพาะ VAT", () => {
    const r = constructionReferencePrice({ workCost: 1_000_000, equipmentCost: 2_000_000, specialCost: 100_000 });
    expect(r).toMatchObject({ work: 1_304_900, equipment: 2_140_000, special: 107_000, total: 3_551_900, vatMismatch: false });
  });
});

describe("แผนการเงินโครงการ", () => {
  it("ค่าเริ่มต้นงานราชการ: หลักประกันซองเฉพาะ e-bidding เกิน 5 ล้าน", () => {
    expect(defaultFinance(ctx()).guarantees.BID.enabled).toBe(true);
    expect(defaultFinance(ctx({ budgetAmount: 5_000_000 })).guarantees.BID.enabled).toBe(false);
    expect(defaultFinance(ctx({ eBidding: false })).guarantees.BID.enabled).toBe(false);
    expect(defaultFinance(ctx()).penaltyPct).toBe(0.1);
    expect(defaultFinance(ctx({ typeCode: 1 })).penaltyPct).toBe(0.2);
    const p = defaultFinance(ctx({ sector: "Private" }));
    expect([p.guarantees.PERFORMANCE.enabled, p.whtPct]).toEqual([false, 0]);
  });

  it("หลักประกัน: มูลค่าบาทเต็มปัดขึ้น ค่าธรรมเนียมนับถึงพ้นรับประกัน", () => {
    const c = ctx({ price: 9_999_999.99 });
    const r = computeProjectFinance(defaultFinance(c), c);
    const [bid, perf] = r.guarantees;
    expect(r.guarantees.map((g) => g.type)).toEqual(["BID", "PERFORMANCE"]); // ไม่มีเงินล่วงหน้า
    expect(bid.amount).toBe(535_000); // 5% ของวงเงินงบประมาณ
    expect(perf.amount).toBe(535_000);
    expect(perf.days).toBe(180 + 730);
    expect(perf.fee).toBe(33_345.89); // 535,000 × 2.5% × 910/365
    expect(bid.fee).toBe(4_397.26);
    expect(r.guaranteeFees).toBe(37_743.15);
    expect(r.peakGuaranteeLine).toBe(1_070_000);
    expect(r.stamp).toBe(10_000);
  });

  it("เงินสดวางค้ำ: ไม่มีค่าธรรมเนียม แต่กันเงินและเพิ่มเงินทุนที่ต้องใช้", () => {
    const c = ctx();
    const bank = computeProjectFinance(defaultFinance(c), c);
    const x = defaultFinance(c);
    x.guarantees.PERFORMANCE.form = "CASH";
    const cash = computeProjectFinance(x, c);
    expect(cash.guarantees[1]).toMatchObject({ fee: 0, cashHeld: 535_000 });
    expect(cash.peakFunding).toBeGreaterThan(bank.peakFunding);
    expect(cash.interest).toBeGreaterThan(bank.interest);
  });

  it("กระแสเงินสดปิดยอดตรงกับกำไร (ก่อนดอกเบี้ย หลังภาษีถูกหัก)", () => {
    for (const over of [{}, { advancePct: 15, retentionPct: 10 }, { advancePct: 15, retentionPct: 5, retentionReturn: "FINAL" as const, cashMarginPct: 30 }]) {
      const c = ctx({ price: 10_000_000.37 });
      const x = { ...defaultFinance(c), ...over };
      const r = computeProjectFinance(x, c);
      const end = r.cashFlow[r.cashFlow.length - 1].balance;
      expect(Math.round((end + r.wht - r.interest) * 100)).toBe(Math.round(r.profit * 100));
      expect(r.wht).toBeCloseTo(100_000, 0);
      expect(r.peakFunding).toBeGreaterThan(0);
    }
  });

  it("เงินล่วงหน้าลดเงินทุนที่ต้องสำรอง และต้องมีหลักประกันเต็มจำนวนรวม VAT", () => {
    const c = ctx();
    const a = computeProjectFinance(defaultFinance(c), c);
    const b = computeProjectFinance({ ...defaultFinance(c), advancePct: 15 }, c);
    expect(b.guarantees.find((g) => g.type === "ADVANCE")!.amount).toBe(1_605_000);
    expect(b.peakFunding).toBeLessThan(a.peakFunding);
  });

  it("ค่าปรับ: งานจ้างไม่ต่ำกว่า 100 บาท/วัน และวันครบ 10%", () => {
    const c = ctx();
    expect(computeProjectFinance(defaultFinance(c), c)).toMatchObject({ penaltyPerDay: 10_700, daysToTerminate: 100 });
    const small = ctx({ price: 50_000, budgetAmount: 53_500 });
    expect(computeProjectFinance(defaultFinance(small), small).penaltyPerDay).toBe(100);
  });

  it("คำเตือนเมื่อเกินระเบียบ", () => {
    const c = ctx();
    const x = normalizeFinance({ advancePct: 20, guarantees: { BID: { enabled: false }, PERFORMANCE: { percent: 12 } } }, c);
    expect(computeProjectFinance(x, c).warnings).toHaveLength(3);
    expect(computeProjectFinance(defaultFinance(c), c).warnings).toEqual([]);
  });

  it("ราคา 0 และไม่มีงวด ไม่พัง", () => {
    const c = ctx({ price: 0, budgetAmount: 0, equipCost: 0, laborCost: 0, otherExpenses: 0, installments: [] });
    expect(computeProjectFinance(defaultFinance(c), c)).toMatchObject({ financeCost: 0, peakFunding: 0, penaltyPerDay: 0, profit: 0 });
  });

  it("ใส่ลงค่าใช้จ่ายแทนอัตราเดิม แล้วส่วนต่างเป็น 0 และไม่นับซ้ำเป็นค่าดำเนินงาน", () => {
    const c = ctx();
    const plan = computeProjectFinance(defaultFinance(c), c);
    const rows = applyFinanceExpenses([{ id: "1", key: "GUARANTEE", name: "เดิม", basis: "PCT_PRICE", value: 0.1, auto: true }, { id: "2", key: "TRAVEL", name: "เดินทาง", basis: "AMOUNT", value: 500, auto: false }], plan);
    expect(rows.map((r) => r.key)).toEqual(["GUARANTEE", "TRAVEL", "STAMP", "FINANCE"]);
    const b = computeProjectBudget([], { expenses: rows });
    expect(financeExpenseGap(b.expenseLines, plan)).toBe(0);
    expect(operatingExpensesOf(b.expenseLines)).toBe(500);
  });

  it("ราคากลาง: งานที่เหลือจากครุภัณฑ์เท่านั้นที่คูณ Factor F", () => {
    const c = ctx({ equipCost: 2_000_000, laborCost: 1_000_000 });
    expect(projectReferencePrice(defaultFinance(c), c)).toBeNull();
    expect(projectReferencePrice({ ...defaultFinance(c), useFactorF: true }, c)).toMatchObject({ workCost: 1_000_000, work: 1_304_900, equipment: 2_140_000 });
    expect(projectReferencePrice({ ...defaultFinance(c), useFactorF: true, furnishingCost: 0 }, c)).toMatchObject({ workCost: 3_000_000, equipment: 0 });
  });

  it("งวดจากช่วงวันที่", () => {
    expect(financeInstallments([{ endDate: "2027-01-30", weight: 0 }, { endDate: "2027-03-31", weight: 100 }], "2027-01-01")).toEqual([{ dueDay: 90, payPct: 100 }]);
  });
});

describe("งวดเงินตามสัญญา", () => {
  it("รวมทุกงวดเท่ามูลค่าสัญญาพอดี งวด 0% ไม่มีเงิน", () => {
    const a = milestoneAmounts(1000.01, [33.33, 33.33, 33.34, 0]);
    expect(Math.round(a.reduce((s, v) => s + v, 0) * 100)).toBe(100001);
    expect(a[3]).toBe(0);
    expect(milestoneAmounts(1000, [30])).toEqual([300]);
  });
});

describe("วงเงินงบประมาณที่ใช้คำนวณ", () => {
  it("ยังไม่กรอกวงเงิน ใช้มูลค่าโครงการ · กรอกแล้วใช้ที่กรอก", () => {
    expect(effectiveBudgetAmount(0, 107_000)).toBe(107_000);
    expect(effectiveBudgetAmount(undefined, 107_000)).toBe(107_000);
    expect(effectiveBudgetAmount("x", 107_000)).toBe(107_000);
    expect(effectiveBudgetAmount(500_000, 107_000)).toBe(500_000);
  });
});
