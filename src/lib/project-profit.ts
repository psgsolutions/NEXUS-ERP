import { Exact, exactSum } from "./exact";
import type { ProjectLine } from "./project-budget";

/**
 * ประเมินต้นทุนและกำไรโครงการ (ตามไฟล์ Excel "ประเมินต้นทุนฯ") — ฟังก์ชันล้วน ใช้ทั้งหน้าจอและ server
 *  - อัตราทุกตัวเป็นสัดส่วน (0.05 = 5%) และมาจากค่าที่กรอกหรือ DEFAULT_PROFIT_RATES
 *  - คำนวณด้วย Exact ไม่ปัดระหว่างทาง ปัด 2 ตำแหน่งตอนคืนผลเท่านั้น
 *  - คืน 2 โหมด: corrected (ค่าเริ่มต้น) และ excelCompatible (เหมือนไฟล์เดิมทุกช่อง)
 */
export const DEFAULT_PROFIT_RATES = {
  guaranteeRate: 0.05,
  guaranteeInterestRate: 0.025,
  guaranteeYears: 3,
  commissionRate: 0,
  markupRate: 0.3,
  vatRate: 0.07,
} as const;
/** จำนวนวันต่อปีที่ใช้คิดดอกเบี้ยเงินกู้ */
export const LOAN_DAYS_PER_YEAR = 365;

export interface ProfitLoan { name: string; bank: string; annualRate: number; days: number; principal: number }
export interface ProfitItem {
  no: string | number;
  detail: string;
  brand?: string;
  model?: string;
  vendor?: string;
  unit: string;
  qty: number;
  unitCost: number;
  /** markup เฉพาะรายการ (0.3 = 30%) · ไม่ระบุใช้ markupRate */
  markupOverride?: number | null;
  /** ยอดขายก่อน VAT ที่ตั้งไว้แล้ว (หลังส่วนลด) · มีค่า = ไม่คิดจาก markup */
  totalPriceOverride?: number | null;
}
export interface ProfitProject { name: string; contractNo: string; site: string; quotationNo: string; preparedBy: string }

export interface ProfitEstimateInput {
  project?: Partial<ProfitProject>;
  /** ราคาตั้ง e-Bidding */
  bidAmount: number;
  guaranteeRate?: number;
  guaranteeInterestRate?: number;
  guaranteeYears?: number;
  commissionRate?: number;
  negotiationCost?: number;
  entertainmentCost?: number;
  otherCost?: number;
  markupRate?: number;
  vatRate?: number;
  loans?: ProfitLoan[];
  items: ProfitItem[];
}

export type ProfitMode = "corrected" | "excelCompatible";
export const DEFAULT_PROFIT_MODE: ProfitMode = "corrected";
export const PROFIT_MODES: { code: ProfitMode; label: string; hint: string }[] = [
  { code: "corrected", label: "กำไรจริง", hint: "เงินค้ำประกันได้คืน จึงไม่นับเป็นค่าใช้จ่าย · รวมดอกเบี้ยเงินกู้" },
  { code: "excelCompatible", label: "ตามไฟล์ Excel เดิม", hint: "ไว้เทียบกับไฟล์เดิม · หักค่าค้ำประกันสองครั้งและไม่รวมดอกเบี้ยเงินกู้" },
];

export interface ProfitItemResult { no: string | number; totalCost: number; unitPrice: number; totalPrice: number; vat: number; totalWithVat: number }
export interface ProfitModeResult {
  totalExpense: number;
  /** กำไรหลังหักค่าใช้จ่าย (เฉพาะ excelCompatible ต่างจาก estimatedProfit) */
  totalProfits: number;
  estimatedProfit: number;
  /** กำไรประเมินต่อราคาขายก่อน VAT (%) */
  estimatedProfitPct: number;
}
export interface ProfitEstimateResult {
  items: ProfitItemResult[];
  sumCost: number;
  sumPrice: number;
  grossProfit: number;
  /** กำไรต่อราคาขาย (%) */
  marginPct: number;
  /** กำไรต่อต้นทุน (%) */
  markupPct: number;
  vatTotal: number;
  offerWithVat: number;
  /** เงินค้ำประกันที่ต้องสำรอง (ได้คืน) */
  guarantee: number;
  guaranteeInterest: number;
  commission: number;
  loanInterest: number[];
  totalLoanInterest: number;
  corrected: ProfitModeResult;
  excelCompatible: ProfitModeResult;
  /** ข้อผิดพลาดของข้อมูลนำเข้า (key = ตำแหน่งช่อง เช่น items.0.qty) · ช่องที่ผิดถูกคิดเป็น 0 */
  errors: Record<string, string>;
}

type RateKey = keyof typeof DEFAULT_PROFIT_RATES;
const RATE_KEYS = Object.keys(DEFAULT_PROFIT_RATES) as RateKey[];
const COST_KEYS = ["negotiationCost", "entertainmentCost", "otherCost"] as const;
const FIELD_TH: Record<string, string> = {
  bidAmount: "ราคาตั้ง e-Bidding", guaranteeRate: "อัตราเงินค้ำประกัน", guaranteeInterestRate: "ดอกเบี้ยค้ำประกัน", guaranteeYears: "จำนวนปีค้ำประกัน",
  commissionRate: "ค่าคอม", markupRate: "Markup", vatRate: "VAT", negotiationCost: "ต่อรองของแถม", entertainmentCost: "ค่ารับรอง", otherCost: "ค่าใช้จ่ายอื่น",
  unitCost: "ต้นทุนต่อหน่วย", markupOverride: "Markup รายการ", totalPriceOverride: "ยอดขาย", annualRate: "ดอกเบี้ยเงินกู้", days: "จำนวนวันกู้", principal: "เงินต้น",
};
const empty = (v: unknown) => v === undefined || v === null || v === "";

/** ตรวจข้อมูลนำเข้า · ว่าง = ถูกต้อง */
export function profitInputErrors(x: ProfitEstimateInput): Record<string, string> {
  const out: Record<string, string> = {};
  const check = (path: string, key: string, v: unknown) => {
    if (empty(v)) return;
    if (!Number.isFinite(Number(v))) out[path] = `${FIELD_TH[key]}ต้องเป็นตัวเลข`;
    else if (Number(v) < 0) out[path] = `${FIELD_TH[key]}ติดลบไม่ได้`;
  };
  check("bidAmount", "bidAmount", x.bidAmount);
  for (const k of [...RATE_KEYS, ...COST_KEYS]) check(k, k, x[k]);
  x.items.forEach((it, i) => {
    if (!(Number(it.qty) > 0)) out[`items.${i}.qty`] = "จำนวนต้องมากกว่า 0";
    for (const k of ["unitCost", "markupOverride", "totalPriceOverride"] as const) check(`items.${i}.${k}`, k, it[k]);
  });
  (x.loans || []).forEach((l, i) => { for (const k of ["annualRate", "days", "principal"] as const) check(`loans.${i}.${k}`, k, l[k]); });
  return out;
}

export function computeProfitEstimate(x: ProfitEstimateInput): ProfitEstimateResult {
  const errors = profitInputErrors(x);
  const val = (path: string, v: unknown, fallback: number = 0) => Exact.of(errors[path] ? 0 : empty(v) ? fallback : v);
  const rate = (k: RateKey) => val(k, x[k], DEFAULT_PROFIT_RATES[k]);
  const one = Exact.of(1);
  const vatRate = rate("vatRate");
  const markupRate = rate("markupRate");

  const items = x.items.map((it, i) => {
    const at = `items.${i}`;
    const qty = val(`${at}.qty`, it.qty);
    const unitCost = val(`${at}.unitCost`, it.unitCost);
    const markup = empty(it.markupOverride) ? markupRate : val(`${at}.markupOverride`, it.markupOverride);
    const fixed = !empty(it.totalPriceOverride);
    const totalPrice = fixed ? val(`${at}.totalPriceOverride`, it.totalPriceOverride) : qty.mul(unitCost.mul(one.add(markup)));
    const unitPrice = fixed ? totalPrice.div(qty) : unitCost.mul(one.add(markup));
    const vat = totalPrice.mul(vatRate);
    return { no: it.no, totalCost: qty.mul(unitCost), unitPrice, totalPrice, vat, totalWithVat: totalPrice.add(vat) };
  });

  const sumCost = exactSum(items.map((i) => i.totalCost));
  const sumPrice = exactSum(items.map((i) => i.totalPrice));
  const grossProfit = sumPrice.sub(sumCost);
  const vatTotal = sumPrice.mul(vatRate);

  const guarantee = val("bidAmount", x.bidAmount).mul(rate("guaranteeRate"));
  const guaranteeInterest = guarantee.mul(rate("guaranteeInterestRate")).mul(rate("guaranteeYears"));
  // โครงการขาดทุนไม่มีค่าคอม (ไม่อย่างนั้นค่าคอมติดลบจะทำให้กำไรดูสูงขึ้น)
  const commission = grossProfit.isNegative ? Exact.of(0) : grossProfit.mul(rate("commissionRate"));
  const loans = (x.loans || []).map((l, i) =>
    val(`loans.${i}.annualRate`, l.annualRate).mul(val(`loans.${i}.days`, l.days)).mul(val(`loans.${i}.principal`, l.principal)).div(LOAN_DAYS_PER_YEAR));
  const totalLoanInterest = exactSum(loans);
  const running = exactSum([guaranteeInterest, commission, ...COST_KEYS.map((k) => val(k, x[k]))]);

  const mode = (expense: Exact, estimated: Exact): ProfitModeResult => ({
    totalExpense: expense.toBaht(), totalProfits: grossProfit.sub(expense).toBaht(),
    estimatedProfit: estimated.toBaht(), estimatedProfitPct: estimated.div(sumPrice).toPercent(),
  });
  const realExpense = running.add(totalLoanInterest);
  const excelExpense = running.add(guarantee);

  return {
    items: items.map((i) => ({ no: i.no, totalCost: i.totalCost.toBaht(), unitPrice: i.unitPrice.toBaht(), totalPrice: i.totalPrice.toBaht(), vat: i.vat.toBaht(), totalWithVat: i.totalWithVat.toBaht() })),
    sumCost: sumCost.toBaht(), sumPrice: sumPrice.toBaht(), grossProfit: grossProfit.toBaht(),
    marginPct: grossProfit.div(sumPrice).toPercent(), markupPct: grossProfit.div(sumCost).toPercent(),
    vatTotal: vatTotal.toBaht(), offerWithVat: sumPrice.add(vatTotal).toBaht(),
    guarantee: guarantee.toBaht(), guaranteeInterest: guaranteeInterest.toBaht(), commission: commission.toBaht(),
    loanInterest: loans.map((l) => l.toBaht()), totalLoanInterest: totalLoanInterest.toBaht(),
    corrected: mode(realExpense, grossProfit.sub(realExpense)),
    excelCompatible: mode(excelExpense, grossProfit.sub(excelExpense).add(guarantee.sub(guaranteeInterest))),
    errors,
  };
}

// ---------------------------------------------------------------------------
// ใช้กับโครงการใน NEXUS
// ---------------------------------------------------------------------------
/** ค่าที่ผู้ใช้ปรับเอง (companies/{c}/projects/{id}.profitPlan) · null = ใช้ค่าจากโครงการ/ค่าเริ่มต้น */
export interface ProjectProfitInput {
  /** null = วงเงินงบประมาณของโครงการ */
  bidAmount: number | null;
  guaranteeRate: number;
  guaranteeInterestRate: number;
  guaranteeYears: number;
  commissionRate: number;
  negotiationCost: number;
  entertainmentCost: number;
  /** null = ค่าใช้จ่ายดำเนินงานในงบโครงการ (ไม่รวมรายการการเงิน) */
  otherCost: number | null;
  loans: ProfitLoan[];
}
export interface ProjectProfitContext {
  lines: Pick<ProjectLine, "kind" | "name" | "qty" | "unit" | "unitCost" | "amount" | "isOptional">[];
  budgetAmount: number;
  /** ดู operatingExpensesOf() ใน project-finance.ts */
  otherExpenses: number;
  /** อัตรา VAT ของบริษัทเป็น % (7) */
  vatRatePct: number;
}

/** จำนวนเงินกู้สูงสุดต่อโครงการ (หน้าจอและ server ใช้ค่าเดียวกัน) */
export const MAX_PROFIT_LOANS = 10;
const bounded = (v: unknown, fallback: number, max: number) => {
  const n = empty(v) ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : fallback;
};
const nullable = (v: unknown, max: number) => (empty(v) || !Number.isFinite(Number(v)) ? null : bounded(v, 0, max));
const text = (v: unknown) => String(v ?? "").trim().slice(0, 120);

export const newProfitLoan = (): ProfitLoan => ({ name: "", bank: "", annualRate: 0, days: 0, principal: 0 });

export function normalizeProjectProfit(raw: any): ProjectProfitInput {
  const r = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_PROFIT_RATES;
  return {
    bidAmount: nullable(r.bidAmount, 1e12),
    guaranteeRate: bounded(r.guaranteeRate, d.guaranteeRate, 1),
    guaranteeInterestRate: bounded(r.guaranteeInterestRate, d.guaranteeInterestRate, 1),
    guaranteeYears: bounded(r.guaranteeYears, d.guaranteeYears, 30),
    commissionRate: bounded(r.commissionRate, d.commissionRate, 1),
    negotiationCost: bounded(r.negotiationCost, 0, 1e11),
    entertainmentCost: bounded(r.entertainmentCost, 0, 1e11),
    otherCost: nullable(r.otherCost, 1e11),
    loans: (Array.isArray(r.loans) ? r.loans : []).slice(0, MAX_PROFIT_LOANS).map((l: any) => ({
      name: text(l?.name), bank: text(l?.bank), annualRate: bounded(l?.annualRate, 0, 1), days: Math.round(bounded(l?.days, 0, 3650)), principal: bounded(l?.principal, 0, 1e12),
    })),
  };
}

/** ประเมินกำไรจากรายการจริงของโครงการ (ราคาขายหลังส่วนลดที่ตั้งไว้แล้ว ไม่คิด markup ซ้ำ) */
export function projectProfitEstimate(x: ProjectProfitInput, c: ProjectProfitContext): ProfitEstimateResult {
  return computeProfitEstimate({
    ...x,
    bidAmount: x.bidAmount ?? c.budgetAmount,
    otherCost: x.otherCost ?? c.otherExpenses,
    vatRate: pctToRate(c.vatRatePct),
    items: c.lines.filter((l) => l.kind !== "GROUP" && !l.isOptional && l.qty > 0)
      .map((l, i) => ({ no: i + 1, detail: l.name, unit: l.unit, qty: l.qty, unitCost: l.unitCost, totalPriceOverride: l.amount })),
  });
}

/** ช่องกรอกเป็น % แต่สูตรใช้สัดส่วน */
export const pctToRate = (pct: number) => Exact.of(pct).div(100).round(8);
export const rateToPct = (rate: number) => Exact.of(rate).mul(100).round(6);
