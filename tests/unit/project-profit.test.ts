import { describe, expect, it } from "vitest";
import { Exact } from "@/lib/exact";
import { computeProfitEstimate, normalizeProjectProfit, pctToRate, projectProfitEstimate, rateToPct, type ProfitEstimateInput } from "@/lib/project-profit";

const item = (over = {}) => ({ no: 1, detail: "x", unit: "งาน", qty: 1, unitCost: 100, ...over });
/** ยอดตามไฟล์ Excel: ต้นทุน 2,710,340 · ขาย 3,211,442 */
const excel = (over: Partial<ProfitEstimateInput> = {}): ProfitEstimateInput => ({
  bidAmount: 3_120_000, loans: [], items: [item({ qty: 2, unitCost: 1_000_000, totalPriceOverride: 2_400_000 }), item({ no: 2, unitCost: 710_340, totalPriceOverride: 811_442 })], ...over,
});

describe("เทียบไฟล์ Excel ประเมินต้นทุนฯ", () => {
  it("ตรงทุกยอด ทั้ง 2 โหมด", () => {
    const r = computeProfitEstimate(excel());
    expect(r).toMatchObject({
      sumCost: 2_710_340, sumPrice: 3_211_442, guarantee: 156_000, guaranteeInterest: 11_700, grossProfit: 501_102,
      marginPct: 15.6, vatTotal: 224_800.94, offerWithVat: 3_436_242.94, errors: {},
    });
    expect(r.markupPct).toBe(18.49); // คนละค่ากับ margin
    expect(r.excelCompatible).toMatchObject({ totalExpense: 167_700, totalProfits: 333_402, estimatedProfit: 477_702 });
    expect(r.corrected).toMatchObject({ totalExpense: 11_700, estimatedProfit: 489_402 });
  });
});

describe("สูตรรายการและค่าใช้จ่าย", () => {
  it("markup เริ่มต้น 30% และ markup เฉพาะรายการ", () => {
    const r = computeProfitEstimate({ bidAmount: 0, items: [item({ qty: 3 }), item({ no: 2, markupOverride: 0.1 }), item({ no: 3, markupOverride: 0 })] });
    expect(r.items.map((i) => i.unitPrice)).toEqual([130, 110, 100]);
    expect(r.items[0]).toEqual({ no: 1, totalCost: 300, unitPrice: 130, totalPrice: 390, vat: 27.3, totalWithVat: 417.3 });
  });
  it("ไม่ปัดระหว่างทาง: 3 รายการ รายการละ 0.335 รวมได้ 1.01 ไม่ใช่ 1.02", () => {
    const r = computeProfitEstimate({ bidAmount: 0, markupRate: 0, items: [1, 2, 3].map((no) => item({ no, unitCost: 0.335 })) });
    expect(r.items[0].totalCost).toBe(0.34);
    expect(r.sumCost).toBe(1.01);
  });
  it("ดอกเบี้ยเงินกู้รวมเฉพาะโหมดกำไรจริง ค่าคอมคิดจากกำไร", () => {
    const loans = [{ name: "ก", bank: "ข", annualRate: 0.06, days: 90, principal: 1_000_000 }, { name: "ค", bank: "ง", annualRate: 0.0725, days: 365, principal: 100_000 }];
    const r = computeProfitEstimate(excel({ loans, commissionRate: 0.1, negotiationCost: 1000, entertainmentCost: 2000, otherCost: 3000 }));
    expect(r.loanInterest).toEqual([14_794.52, 7_250]);
    expect(r.commission).toBe(50_110.2);
    expect(r.corrected.totalExpense).toBe(89_854.72);
    expect(r.corrected.estimatedProfit).toBe(411_247.28);
    expect(r.excelCompatible.totalExpense).toBe(223_810.2);
  });
  it("ขาดทุน: ไม่มีค่าคอมติดลบ", () => {
    const r = computeProfitEstimate({ bidAmount: 0, commissionRate: 0.1, items: [item({ totalPriceOverride: 50 })] });
    expect([r.commission, r.corrected.estimatedProfit, r.corrected.estimatedProfitPct]).toEqual([0, -50, -100]);
  });
});

describe("ตรวจข้อมูลนำเข้า", () => {
  it("ไม่มีรายการ: หารศูนย์ได้ 0", () => {
    const r = computeProfitEstimate({ bidAmount: 0, items: [] });
    expect([r.marginPct, r.markupPct, r.corrected.estimatedProfitPct, r.corrected.estimatedProfit]).toEqual([0, 0, 0, 0]);
  });
  it("ติดลบ จำนวน 0 และไม่ใช่ตัวเลข แจ้งตำแหน่งและคิดเป็น 0", () => {
    const r = computeProfitEstimate({ bidAmount: -1, otherCost: Number.NaN, items: [item({ qty: 0 }), item({ no: 2, unitCost: -5 })], loans: [{ name: "", bank: "", annualRate: 0.1, days: -1, principal: 1 }] });
    expect(Object.keys(r.errors).sort()).toEqual(["bidAmount", "items.0.qty", "items.1.unitCost", "loans.0.days", "otherCost"]);
    expect(r.corrected.estimatedProfit).toBe(0);
  });
});

describe("ใช้กับโครงการ", () => {
  const line = (over = {}) => ({ kind: "PRODUCT" as const, name: "กล้อง", qty: 2, unit: "ตัว", unitCost: 1000, amount: 2500, isOptional: false, ...over });
  const ctx = { lines: [line(), line({ isOptional: true }), line({ kind: "GROUP" as const, qty: 0 })], budgetAmount: 10_000, otherExpenses: 100, vatRatePct: 7 };
  it("ใช้ราคาขายจริง ไม่นับรายการทางเลือก และดึงวงเงิน/ค่าดำเนินงานจากโครงการ", () => {
    const r = projectProfitEstimate(normalizeProjectProfit({}), ctx);
    expect(r).toMatchObject({ sumCost: 2000, sumPrice: 2500, guarantee: 500, guaranteeInterest: 37.5, errors: {} });
    expect(r.corrected.estimatedProfit).toBe(362.5);
  });
  it("ค่าที่กรอกเองรวมถึง 0 มาก่อนค่าโครงการ", () => {
    const r = projectProfitEstimate(normalizeProjectProfit({ bidAmount: 0, otherCost: 0 }), ctx);
    expect([r.guarantee, r.corrected.estimatedProfit]).toEqual([0, 500]);
  });
  it("ทำความสะอาดค่าและตัดฟิลด์แปลกปลอม", () => {
    const x = normalizeProjectProfit({ commissionRate: 5, guaranteeYears: "2", foo: 1, loans: [{ days: 1.6, principal: -5 }] });
    expect(x).toMatchObject({ commissionRate: 1, guaranteeYears: 2, loans: [{ days: 2, principal: 0 }] });
    expect(x).not.toHaveProperty("foo");
  });
  it("แปลง % ไม่เพี้ยน", () => {
    expect([pctToRate(2.5), rateToPct(0.07), rateToPct(0.0725), pctToRate(0.1)]).toEqual([0.025, 7, 7.25, 0.001]);
  });
});

describe("Exact", () => {
  it("0.1 + 0.2 = 0.3 และปัดครึ่งขึ้น", () => {
    expect(Exact.of(0.1).add(0.2).sub(0.3).round(10)).toBe(0);
    expect([Exact.of("1.005").toBaht(), Exact.of(-1.005).toBaht(), Exact.of(1e-7).round(7), Exact.of("abc").toBaht(), Exact.of(1).div(0).toBaht()]).toEqual([1.01, -1.01, 1e-7, 0, 0]);
  });
});
