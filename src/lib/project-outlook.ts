import { roundBaht, sumBaht } from "./money";

/** มูลค่าสัญญารวม VAT (ฐานของงวดเงิน) · โครงการรุ่นเก่าที่ไม่มีสรุปงบ ใช้มูลค่าที่บันทึกไว้ */
export const projectContractValue = (p: any): number => roundBaht(p?.budgetSummary?.grandTotalWithVat || p?.budget || 0);

const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 100) : null);

/**
 * คาดการณ์ต้นทุนและกำไรเมื่อจบงาน (ก่อน VAT)
 * ใช้งบเร็วกว่าความคืบหน้า → ประมาณจากอัตราใช้จริง · นอกนั้นใช้งบที่วางไว้หรือที่ใช้จริงแล้วแต่ยอดใดมากกว่า
 * ยังไม่มีข้อมูลต้นทุน = ไม่บอกกำไร (จะดูเหมือนกำไร 100%)
 */
export function projectOutlook(p: any) {
  const value = roundBaht(p?.budget), planned = roundBaht(p?.allocatedCost), actual = roundBaht(p?.actualCost);
  const progress = Number(p?.progress) || 0;
  const pace = progress > 0 ? (actual * 100) / progress : 0;
  const forecast = pace > planned ? roundBaht(pace) : Math.max(planned, actual);
  const known = forecast > 0;
  const profit = sumBaht([value, -forecast]);
  return {
    value, planned, actual, progress, forecast,
    profit: known ? profit : null,
    margin: known && value > 0 ? Math.round((profit / value) * 1000) / 10 : null,
    use: pct(actual, planned),
  };
}

/** สรุปหลายโครงการ: มูลค่ารวม (ก่อน VAT) และ % ใช้งบต้นทุน */
export const projectsValue = (ps: any[]): number => sumBaht(ps.map((p) => p?.budget));
export const projectsBudgetUse = (ps: any[]): number | null => pct(sumBaht(ps.map((p) => p?.actualCost)), sumBaht(ps.map((p) => p?.allocatedCost)));

/** ยอดรวมของตารางงวดงาน · amountMatches = งวดเงินรวมเท่ามูลค่าสัญญา (ต่างได้ไม่เกิน 0.50 บาท) */
export function milestoneTotals(rows: { weight: unknown; amount: unknown }[], contract: number) {
  const weight = sumBaht(rows.map((r) => r.weight)), amount = sumBaht(rows.map((r) => r.amount));
  return { weight, amount, amountPct: pct(amount, contract), amountMatches: !(contract > 0) || Math.abs(sumBaht([amount, -contract])) <= 0.5 };
}
