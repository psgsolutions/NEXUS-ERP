import { describe, expect, it } from "vitest";
import { costVsBudget, forecastProfit, projectCostLines, projectCostState, summarizeCosts } from "@/lib/project-costs";
import { projectOutlook, projectsBudgetUse } from "@/lib/project-outlook";

const input = {
  expenses: [
    { expenseId: "EXP1", documentType: "Expense", poRef: "PO1", subTotal: 30000, vatAmount: 2100 },        // PO โครงการ
    { expenseId: "EXP2", documentType: "Expense", poRef: "PO2", subTotal: 9999 },                          // PO เข้าสต็อก (ไม่นับ)
    { expenseId: "EXP3", documentType: "Subcontract", subTotal: 20000 },
    { expenseId: "EXP4", documentType: "ExpenseClaim", subTotal: 1500, description: "ค่าน้ำมัน" },
    { expenseId: "EXP5", documentType: "ExpenseClaim", subTotal: 800, status: "Cancelled" },
  ],
  purchaseOrders: [
    { poCode: "PO1", orderType: "PROJECT", status: "RECEIVED", subTotal: 30000, expenseId: "EXP1" },
    { poCode: "PO2", orderType: "STOCK", status: "RECEIVED", subTotal: 9999 },
    { poCode: "PO3", orderType: "PROJECT", status: "APPROVED", subTotal: 12000 },
    { poCode: "PO4", orderType: "PROJECT", status: "PENDING_APPROVAL", subTotal: 5000 },
  ],
  siteJournals: [{ reference: "WIP-1", totalDebit: 700, description: "[WIP ASSET] ค่าเดินทาง", status: "draft" }],
  stockIssueJournals: [{ soNo: "SO1", journal: { items: [{ accountCode: "5111-00", debit: 4500, credit: 0 }, { accountCode: "1141-00", debit: 0, credit: 4500 }] } }],
};

describe("project actual cost vs budget", () => {
  it("collects actual lines by category without double counting stock purchases", () => {
    const { lines, committed } = projectCostLines(input);
    expect(lines.map((l) => [l.docNo, l.category, l.amount])).toEqual(expect.arrayContaining([
      ["EXP1", "materials", 30000], ["EXP3", "labor", 20000], ["EXP4", "operating", 1500], ["WIP-1", "operating", 700], ["SO1", "materials", 4500],
    ]));
    expect(lines.find((l) => l.docNo === "EXP2")).toBeUndefined();
    expect(lines.find((l) => l.docNo === "EXP5")).toBeUndefined();
    expect(committed.map((c) => [c.docNo, c.amount])).toEqual([["PO3", 12000]]);
  });

  it("ของที่ลูกค้าคืนเข้าคลังหักออกจากต้นทุนวัสดุ ยกเลิกใบลดหนี้แล้วกลับเท่าเดิม", () => {
    const cogs = (debit: number, credit: number) => ({ items: [{ accountCode: "5111-00", debit, credit }, { accountCode: "1141-00", debit: credit, credit: debit }] });
    const issued = { ...input, stockIssueJournals: [...input.stockIssueJournals, { soNo: "CN1", journal: cogs(0, 1500) }] };
    const { lines, committed } = projectCostLines(issued);
    expect(lines.find((l) => l.docNo === "CN1")).toMatchObject({ amount: -1500, source: "คืนเข้าคลัง", category: "materials" });
    expect(summarizeCosts(lines, committed).materials.actual).toBe(33000);
    const back = projectCostLines({ ...issued, stockIssueJournals: [...issued.stockIssueJournals, { soNo: "CN1", journal: cogs(1500, 0) }] });
    expect(summarizeCosts(back.lines, back.committed).materials.actual).toBe(34500);
  });

  it("compares with budget and forecasts profit", () => {
    const { lines, committed } = projectCostLines(input);
    const cmp = costVsBudget({ materials: 40000, labor: 25000, operating: 2000 }, lines, committed);
    expect(cmp.rows[0]).toMatchObject({ category: "materials", actual: 34500, committed: 12000, remaining: -6500, usedPercent: 116.3 });
    expect(cmp.total).toMatchObject({ budget: 67000, actual: 56700, committed: 12000, remaining: -1700 });
    // วัสดุเกินงบ 6,500 -> ต้นทุนคาด = 46,500 + 25,000 + 2,200 = 73,700
    expect(forecastProfit(100000, cmp)).toEqual({ expectedCost: 73700, profit: 26300, percent: 26.3 });
  });
});

describe("ยอดสรุปต้นทุนบนเอกสารโครงการ", () => {
  const { lines, committed } = projectCostLines(input);
  const costSummary = summarizeCosts(lines, committed, 1000);
  const budgetSummary = { equipCost: 40000, laborCost: 25000, expenseLines: [], expensesTotal: 2000 };
  const project = { budget: 100000, allocatedCost: 67000, actualCost: 700, progress: 10, budgetSummary, costSummary };

  it("รวมใบสั่งซื้อ ค่าแรง เบิกคลัง และค่าใช้จ่ายหน้างาน แยกยอดผูกพัน", () => {
    expect(costSummary).toMatchObject({ actual: 56700, committed: 12000, materials: { actual: 34500, committed: 12000 }, labor: { actual: 20000, committed: 0 }, operating: { actual: 2200, committed: 0 }, at: 1000 });
  });
  it("ตารางรวมได้กำไรคาดการณ์เท่าหน้ารายละเอียด แม้ซื้อของครบตั้งแต่ต้นงาน", () => {
    const detail = forecastProfit(100000, costVsBudget({ materials: 40000, labor: 25000, operating: 2000 }, lines, committed));
    expect(projectOutlook(project)).toMatchObject({ actual: 56700, committed: 12000, forecast: detail.expectedCost, profit: detail.profit, margin: detail.percent, use: 103 });
    expect(projectsBudgetUse([project, { allocatedCost: 70400, actualCost: 0 }])).toBe(50);
  });
  it("คำนวณใหม่เมื่อยังไม่เคย มีเอกสารเปลี่ยน หรือเกิน 24 ชม.", () => {
    expect(projectCostState({}, 2000).stale).toBe(true);
    expect(projectCostState({ costSummary }, 2000).stale).toBe(false);
    expect(projectCostState({ costSummary, costStaleAt: 999 }, 2000).stale).toBe(false);
    expect(projectCostState({ costSummary, costStaleAt: 1000 }, 2000).stale).toBe(true);
    expect(projectCostState({ costSummary }, 1001 + 24 * 3600e3).stale).toBe(true);
    expect(projectCostState({ costSummary }, 0).key).toBe(projectCostState({ costSummary: { ...costSummary, at: 5 } }, 0).key);
    expect(projectCostState({ costSummary: summarizeCosts(lines, [], 1000) }, 0).key).not.toBe(projectCostState({ costSummary }, 0).key);
  });
});
