import { roundBaht, sumBaht } from "./money";
import { compareCosts, costBudgetOf, forecastProfit } from "./project-costs";

/** มูลค่าสัญญารวม VAT (ฐานของงวดเงิน) · โครงการรุ่นเก่าที่ไม่มีสรุปงบ ใช้มูลค่าที่บันทึกไว้ */
export const projectContractValue = (p: any): number => roundBaht(p?.budgetSummary?.grandTotalWithVat || p?.budget || 0);

const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** ต้นทุนจริงและยอดผูกพัน (ใบสั่งซื้อโครงการที่ยังไม่ตั้งหนี้) ก่อน VAT */
export function projectSpend(p: any) {
  const actual = roundBaht(p?.costSummary?.actual ?? p?.actualCost), committed = roundBaht(p?.costSummary?.committed);
  return { actual, committed, used: sumBaht([actual, committed]) };
}

/**
 * คาดการณ์ต้นทุนและกำไรเมื่อจบงาน (ก่อน VAT)
 * มียอดสรุปต้นทุน (costSummary) → รายหมวดใช้ยอดที่มากกว่าระหว่างงบกับ จริง+ผูกพัน (ตรงกับหน้ารายละเอียดโครงการ)
 *   ไม่ประมาณจากอัตราใช้จริงต่อความคืบหน้า เพราะของมักซื้อครบตั้งแต่ต้นงาน จะได้ต้นทุนสูงเกินจริงหลายเท่า
 * ยังไม่มียอดสรุป (โครงการรุ่นเก่า) → ประมาณจากอัตราใช้จริงถ้าใช้งบเร็วกว่าความคืบหน้า
 * ยังไม่มีข้อมูลต้นทุน = ไม่บอกกำไร (จะดูเหมือนกำไร 100%)
 */
export function projectOutlook(p: any) {
  const value = roundBaht(p?.budget), planned = roundBaht(p?.allocatedCost), { actual, committed, used } = projectSpend(p);
  const progress = Number(p?.progress) || 0;
  const pace = !p?.costSummary && progress > 0 ? (actual * 100) / progress : 0;
  const forecast = p?.costSummary && p?.budgetSummary
    ? forecastProfit(value, compareCosts(costBudgetOf(p.budgetSummary), p.costSummary)).expectedCost
    : pace > planned ? roundBaht(pace) : Math.max(planned, used);
  const known = forecast > 0;
  const profit = sumBaht([value, -forecast]);
  return {
    value, planned, actual, committed, progress, forecast,
    profit: known ? profit : null,
    margin: known && value > 0 ? Math.round((profit / value) * 1000) / 10 : null,
    use: pct(used, planned),
  };
}

/** สรุปหลายโครงการ: มูลค่ารวม (ก่อน VAT) และ % ใช้งบต้นทุน (จริง + ผูกพัน) */
export const projectsValue = (ps: any[]): number => sumBaht(ps.map((p) => p?.budget));
export const projectsBudgetUse = (ps: any[]): number | null => pct(sumBaht(ps.map((p) => projectSpend(p).used)), sumBaht(ps.map((p) => p?.allocatedCost)));

/** ยอดรวมของตารางงวดงาน · amountMatches = งวดเงินรวมเท่ามูลค่าสัญญา (ต่างได้ไม่เกิน 0.50 บาท) */
export function milestoneTotals(rows: { weight: unknown; amount: unknown }[], contract: number) {
  const weight = sumBaht(rows.map((r) => r.weight)), amount = sumBaht(rows.map((r) => r.amount));
  return { weight, amount, amountPct: pct(amount, contract), amountMatches: !(contract > 0) || Math.abs(sumBaht([amount, -contract])) <= 0.5 };
}
