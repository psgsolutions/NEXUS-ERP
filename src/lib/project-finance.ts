import { divRound, fromSatang, percentOfSatang, prorateSatang, toSatang, vatOf } from "./money";
import { addDays } from "./project-plan";
import { constructionReferencePrice } from "./factor-f";
import { DEFAULT_PROFIT_RATES, rateToPct } from "./project-profit";
import { stampDuty, type GuaranteeType } from "./gov-contract";
import type { ProjectExpense } from "./project-templates";

/**
 * แผนการเงินโครงการช่วงวางแผน/ยื่นเสนอราคา (เน้นงานภาครัฐ) — ฟังก์ชันล้วน ใช้ทั้งหน้าจอและ server
 *  หลักประกัน + ค่าธรรมเนียม · อากรแสตมป์ · หัก ณ ที่จ่าย · เงินล่วงหน้า · เงินประกันผลงาน · กระแสเงินสด · ดอกเบี้ย · ค่าปรับ
 *
 * ที่มา (ระเบียบกระทรวงการคลังว่าด้วยการจัดซื้อจัดจ้างฯ พ.ศ. 2560):
 *  ข้อ 89(4), 130 เงินล่วงหน้าเอกชนไม่เกิน 15% · ข้อ 91 เงินล่วงหน้าต้องมีหลักประกันเต็มจำนวน
 *  ข้อ 162 ค่าปรับรายวัน ซื้อ 0.01–0.20% / จ้างที่ต้องการผลสำเร็จพร้อมกัน 0.01–0.10% ไม่ต่ำกว่าวันละ 100 บาท
 *  ข้อ 166 หลักประกันการเสนอราคาเมื่อ e-bidding และวงเงินเกิน 5,000,000 บาท
 *  ข้อ 168 หลักประกัน 5% เป็นจำนวนเต็ม (สำคัญพิเศษไม่เกิน 10%) · ข้อ 170 คืนเมื่อพ้นข้อผูกพัน (รวมระยะรับประกัน)
 *  ข้อ 183 ค่าปรับจะเกิน 10% หน่วยงานพิจารณาบอกเลิกสัญญา
 *  ประมวลรัษฎากร ม.69 ทวิ ภาครัฐหัก ณ ที่จ่ายนิติบุคคล 1% (จ่ายตั้งแต่ 500 บาท)
 * ค่าธรรมเนียมธนาคาร ดอกเบี้ย และจำนวนวันรับเงิน เป็นค่าประมาณที่ผู้ใช้แก้ได้ ไม่ใช่เกณฑ์ราชการ
 * เอกสารประกวดราคาของหน่วยงานกำหนดต่างจากนี้ ให้ยึดเอกสาร
 */

export const GOV_FINANCE_RULES = {
  bidGuaranteeThreshold: 5_000_000,
  guaranteePct: 5,
  guaranteeMaxPct: 10,
  advanceMaxPct: 15,
  whtPct: 1,
  whtMinBaht: 500,
  hirePenaltyMinPerDay: 100,
  penaltyPct: { purchase: 0.2, hire: 0.1 },
  penaltyMaxPct: { purchase: 0.2, hire: 0.1 },
  terminatePct: 10,
} as const;

export type FinanceGuaranteeType = Exclude<GuaranteeType, "WARRANTY">;
export type FinanceGuaranteeForm = "BANK_GUARANTEE" | "CASH";
export const FINANCE_GUARANTEE_TYPES: { code: FinanceGuaranteeType; label: string; baseLabel: string }[] = [
  { code: "BID", label: "หลักประกันการเสนอราคา", baseLabel: "วงเงินงบประมาณ" },
  { code: "PERFORMANCE", label: "หลักประกันสัญญา", baseLabel: "ราคาสัญญารวมภาษี" },
  { code: "ADVANCE", label: "หลักประกันเงินล่วงหน้า", baseLabel: "เงินล่วงหน้ารวมภาษี" },
];
export const FINANCE_GUARANTEE_FORMS: { code: FinanceGuaranteeForm; label: string }[] = [
  { code: "BANK_GUARANTEE", label: "หนังสือค้ำประกันธนาคาร" },
  { code: "CASH", label: "เงินสด / เช็คธนาคาร" },
];
export type RetentionReturn = "FINAL" | "WARRANTY";
export const RETENTION_RETURNS: { code: RetentionReturn; label: string }[] = [
  { code: "FINAL", label: "คืนพร้อมงวดสุดท้าย" },
  { code: "WARRANTY", label: "คืนเมื่อพ้นระยะรับประกัน" },
];

export interface FinanceGuaranteeInput { enabled: boolean; form: FinanceGuaranteeForm; percent: number }
/** ค่าที่ผู้ใช้กรอก (เก็บที่ companies/{c}/projects/{id}.financePlan) */
export interface ProjectFinanceInput {
  guarantees: Record<FinanceGuaranteeType, FinanceGuaranteeInput>;
  /** อายุหลักประกันการเสนอราคา (วัน) ตามประกาศ */
  bidDays: number;
  /** ค่าธรรมเนียมหนังสือค้ำประกัน % ต่อปี และขั้นต่ำต่อฉบับ (บาท) */
  guaranteeFeePct: number;
  guaranteeMinFee: number;
  /** เงินสดที่ธนาคารกันไว้ค้ำ % ของวงเงินหนังสือค้ำประกัน */
  cashMarginPct: number;
  advancePct: number;
  retentionPct: number;
  retentionReturn: RetentionReturn;
  whtPct: number;
  /** วันที่ได้รับเงินหลังครบกำหนดส่งงวด (ตรวจรับ + เบิกจ่าย) */
  collectDays: number;
  /** จ่ายค่าอุปกรณ์ในวันที่เท่าใดหลังเริ่มสัญญา */
  equipmentPayDay: number;
  /** ดอกเบี้ยเงินทุนหมุนเวียน % ต่อปี */
  interestPct: number;
  penaltyPct: number;
  /** ราคาก่อสร้าง: เปิดใช้ Factor F และค่าใช้จ่ายพิเศษ (ปร.3 ก่อน VAT) */
  useFactorF: boolean;
  specialCost: number;
  /** ครุภัณฑ์จัดซื้อที่ไม่คูณ Factor F (ปร.2 ก่อน VAT) · null = ใช้ต้นทุนอุปกรณ์ทั้งหมดของโครงการ */
  furnishingCost: number | null;
}

/** ข้อมูลโครงการที่แผนการเงินใช้ */
export interface FinanceContext {
  sector: "Government" | "Private";
  /** 1 = ซื้อขายอย่างเดียว · อื่น ๆ = มีงานจ้าง */
  typeCode: number | null;
  eBidding: boolean;
  /** วงเงินงบประมาณ (รวม VAT) */
  budgetAmount: number;
  /** ราคาขายก่อน VAT */
  price: number;
  equipCost: number;
  laborCost: number;
  /** ค่าใช้จ่ายดำเนินงานอื่น ไม่รวมค่าหลักประกัน อากร ดอกเบี้ย (ดู operatingExpensesOf) */
  otherExpenses: number;
  vatRate: number;
  startDate: string;
  durationDays: number;
  warrantyMonths: number;
  installments: { dueDay: number; payPct: number }[];
}

/**
 * วงเงินงบประมาณที่ใช้คิดหลักประกันและประเมินกำไร (รวม VAT): ยังไม่กรอกวงเงินให้ใช้มูลค่าโครงการ
 * หน้าจอและ server ต้องเรียกตัวนี้ทั้งคู่ ยอดที่บันทึกจะได้ตรงกับที่เห็น
 */
export function effectiveBudgetAmount(govBudget: unknown, contractValue: number): number {
  const n = Number(govBudget);
  return Number.isFinite(n) && n > 0 ? n : Math.max(0, contractValue);
}

const TYPES = FINANCE_GUARANTEE_TYPES.map((t) => t.code);
const clamp = (v: unknown, d: number, min: number, max: number) => {
  const n = v === "" || v === null || v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

export function defaultFinance(c: Pick<FinanceContext, "sector" | "typeCode" | "eBidding" | "budgetAmount">): ProjectFinanceInput {
  const gov = c.sector === "Government";
  const hire = c.typeCode !== 1;
  return {
    guarantees: {
      BID: { enabled: gov && c.eBidding && c.budgetAmount > GOV_FINANCE_RULES.bidGuaranteeThreshold, form: "BANK_GUARANTEE", percent: GOV_FINANCE_RULES.guaranteePct },
      PERFORMANCE: { enabled: gov, form: "BANK_GUARANTEE", percent: GOV_FINANCE_RULES.guaranteePct },
      ADVANCE: { enabled: gov, form: "BANK_GUARANTEE", percent: 100 },
    },
    bidDays: 120, guaranteeFeePct: rateToPct(DEFAULT_PROFIT_RATES.guaranteeInterestRate), guaranteeMinFee: 0, cashMarginPct: 0,
    advancePct: 0, retentionPct: 0, retentionReturn: "WARRANTY",
    whtPct: gov ? GOV_FINANCE_RULES.whtPct : 0,
    collectDays: 45, equipmentPayDay: 30, interestPct: 6,
    penaltyPct: hire ? GOV_FINANCE_RULES.penaltyPct.hire : GOV_FINANCE_RULES.penaltyPct.purchase,
    useFactorF: false, specialCost: 0, furnishingCost: null,
  };
}

/** ทำความสะอาดค่าจากหน้าจอ/ฐานข้อมูล · ช่องที่ไม่มีใช้ค่าเริ่มต้นของโครงการ */
export function normalizeFinance(raw: any, c: Pick<FinanceContext, "sector" | "typeCode" | "eBidding" | "budgetAmount">): ProjectFinanceInput {
  const d = defaultFinance(c);
  if (!raw || typeof raw !== "object") return d;
  const guarantees = Object.fromEntries(TYPES.map((t) => {
    const g = raw.guarantees?.[t];
    const b = d.guarantees[t];
    return [t, {
      enabled: typeof g?.enabled === "boolean" ? g.enabled : b.enabled,
      form: g?.form === "CASH" && t !== "ADVANCE" ? "CASH" : "BANK_GUARANTEE", // ข้อ 91: เงินล่วงหน้ารับเฉพาะพันธบัตร/หนังสือค้ำประกัน
      percent: clamp(g?.percent, b.percent, 0, 100),
    }];
  })) as ProjectFinanceInput["guarantees"];
  return {
    guarantees,
    bidDays: Math.round(clamp(raw.bidDays, d.bidDays, 0, 730)),
    guaranteeFeePct: clamp(raw.guaranteeFeePct, d.guaranteeFeePct, 0, 20),
    guaranteeMinFee: fromSatang(toSatang(clamp(raw.guaranteeMinFee, d.guaranteeMinFee, 0, 1e6))),
    cashMarginPct: clamp(raw.cashMarginPct, d.cashMarginPct, 0, 100),
    advancePct: clamp(raw.advancePct, d.advancePct, 0, 50),
    retentionPct: clamp(raw.retentionPct, d.retentionPct, 0, 20),
    retentionReturn: raw.retentionReturn === "FINAL" ? "FINAL" : "WARRANTY",
    whtPct: clamp(raw.whtPct, d.whtPct, 0, 15),
    collectDays: Math.round(clamp(raw.collectDays, d.collectDays, 0, 730)),
    equipmentPayDay: Math.round(clamp(raw.equipmentPayDay, d.equipmentPayDay, 0, 3650)),
    interestPct: clamp(raw.interestPct, d.interestPct, 0, 30),
    penaltyPct: clamp(raw.penaltyPct, d.penaltyPct, 0, 10),
    useFactorF: raw.useFactorF === true,
    specialCost: fromSatang(toSatang(clamp(raw.specialCost, 0, 0, 1e11))),
    furnishingCost: raw.furnishingCost === null || raw.furnishingCost === undefined || raw.furnishingCost === "" ? null : fromSatang(toSatang(clamp(raw.furnishingCost, 0, 0, 1e11))),
  };
}

export interface FinanceGuaranteeRow {
  type: FinanceGuaranteeType;
  label: string;
  form: FinanceGuaranteeForm;
  percent: number;
  base: number;
  /** มูลค่าหลักประกัน (บาทเต็ม ปัดขึ้น) */
  amount: number;
  days: number;
  fee: number;
  /** เงินสดของบริษัทที่ถูกกันไว้ */
  cashHeld: number;
  from: string;
  to: string;
}
export interface CashEvent { date: string; label: string; inflow: number; outflow: number; balance: number }

export interface ProjectFinancePlan {
  contractInclVat: number;
  guarantees: FinanceGuaranteeRow[];
  guaranteeFees: number;
  /** วงเงินหนังสือค้ำประกันและเงินสดค้ำสูงสุดที่ใช้พร้อมกัน */
  peakGuaranteeLine: number;
  peakCashHeld: number;
  stamp: number;
  /** เงินล่วงหน้าก่อน VAT */
  advance: number;
  retention: number;
  /** ภาษีถูกหัก ณ ที่จ่าย (เครดิตภาษี ไม่ใช่ต้นทุน) */
  wht: number;
  cashFlow: CashEvent[];
  /** เงินทุนสูงสุดที่บริษัทต้องสำรองเอง และวันที่ต้องใช้ */
  peakFunding: number;
  peakDate: string;
  interest: number;
  /** ค่าหลักประกัน + อากร + ดอกเบี้ย */
  financeCost: number;
  profit: number;
  profitPct: number;
  penaltyPerDay: number;
  /** ส่งช้ากี่วันค่าปรับจึงกินกำไรหมด / ครบ 10% ของสัญญา */
  daysToZeroProfit: number;
  daysToTerminate: number;
  warnings: string[];
}

const addMonthDays = (months: number) => Math.round((months * 365) / 12);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400e3);

/** รายการค่าใช้จ่ายที่แผนการเงินคิดให้แทน */
export const FINANCE_EXPENSE_KEYS = ["GUARANTEE", "STAMP", "FINANCE"] as const;
const isFinanceKey = (k?: string) => (FINANCE_EXPENSE_KEYS as readonly string[]).includes(k || "");

/** ค่าใช้จ่ายดำเนินงานที่ไม่ใช่รายการการเงิน (รับ expenseLines จาก computeProjectBudget) */
export function operatingExpensesOf(lines: { key?: string; amount: number }[]): number {
  return fromSatang(lines.reduce((s, e) => s + (isFinanceKey(e.key) ? 0 : toSatang(e.amount)), 0));
}

/** ยอดรวม VAT ของงวดที่ i โดยเศษสตางค์อยู่งวดสุดท้าย */
function splitByPct(total: number, rows: { payPct: number }[]): number[] {
  const sum = rows.reduce((s, r) => s + Math.round(r.payPct * 100), 0);
  if (sum <= 0) return rows.map(() => 0);
  let done = 0, acc = 0;
  return rows.map((r) => {
    acc += Math.round(r.payPct * 100);
    const upTo = prorateSatang(total, acc, sum);
    const v = upTo - done;
    done = upTo;
    return v;
  });
}

/**
 * คำนวณแผนการเงิน · เงินสดคิดก่อน VAT (VAT ขายหักกับ VAT ซื้อ ไม่ใช่รายได้หรือต้นทุนของโครงการ)
 * สมมติฐาน: จ่ายค่าอุปกรณ์ครั้งเดียวตาม equipmentPayDay · ค่าแรงและค่าดำเนินงานจ่ายทุก 30 วันเท่า ๆ กัน
 */
export function computeProjectFinance(x: ProjectFinanceInput, c: FinanceContext): ProjectFinancePlan {
  const price = Math.max(0, toSatang(c.price));
  const contract = price + toSatang(vatOf(fromSatang(price), c.vatRate));
  const duration = Math.max(1, Math.round(c.durationDays) || 1);
  const endDay = duration; // นับจากวันเริ่มสัญญา
  const warrantyDay = endDay + addMonthDays(Math.max(0, c.warrantyMonths || 0));
  const at = (day: number) => addDays(c.startDate, day, "calendar");
  const gov = c.sector === "Government";
  const hire = c.typeCode !== 1;

  const advance = percentOfSatang(price, x.advancePct);
  const advanceInclVat = advance + toSatang(vatOf(fromSatang(advance), c.vatRate));

  // ---- หลักประกัน ----
  const spec: Record<FinanceGuaranteeType, { base: number; from: number; to: number }> = {
    BID: { base: toSatang(c.budgetAmount) > 0 ? toSatang(c.budgetAmount) : contract, from: -x.bidDays, to: 0 },
    PERFORMANCE: { base: contract, from: 0, to: warrantyDay },
    ADVANCE: { base: advanceInclVat, from: 0, to: endDay },
  };
  const guarantees: FinanceGuaranteeRow[] = [];
  for (const t of FINANCE_GUARANTEE_TYPES) {
    const g = x.guarantees[t.code];
    const s = spec[t.code];
    if (!g.enabled || s.base <= 0 || g.percent <= 0) continue;
    const amount = Math.ceil(percentOfSatang(s.base, g.percent) / 100) * 100;
    const days = s.to - s.from;
    const bank = g.form === "BANK_GUARANTEE";
    const fee = bank && days > 0
      ? Math.max(toSatang(x.guaranteeMinFee), divRound(BigInt(percentOfSatang(amount, x.guaranteeFeePct)) * BigInt(days), BigInt(365)))
      : 0;
    guarantees.push({
      type: t.code, label: t.label, form: g.form, percent: g.percent, base: fromSatang(s.base), amount: fromSatang(amount), days,
      fee: fromSatang(fee), cashHeld: fromSatang(bank ? percentOfSatang(amount, x.cashMarginPct) : amount), from: at(s.from), to: at(s.to),
    });
  }
  const feesS = guarantees.reduce((s, g) => s + toSatang(g.fee), 0);
  /** ยอดสูงสุดที่ซ้อนกัน (หลักประกันซองคืนหลังทำสัญญา จึงนับวันชนกันว่าซ้อน) */
  const peakOf = (v: (g: FinanceGuaranteeRow) => number) => fromSatang(Math.max(0, ...guarantees.map((a) =>
    guarantees.filter((b) => b.from <= a.from && b.to >= a.from).reduce((s, b) => s + toSatang(v(b)), 0))));

  const stampS = hire ? toSatang(stampDuty(fromSatang(price))) : 0;

  // ---- กระแสเงินสด ----
  type Ev = { day: number; label: string; amt: number };
  const ev: Ev[] = [];
  const push = (day: number, label: string, amt: number) => { if (amt !== 0) ev.push({ day, label, amt }); };
  const whtOfS = (base: number) => (gov && base < toSatang(GOV_FINANCE_RULES.whtMinBaht) ? 0 : percentOfSatang(base, x.whtPct));

  for (const g of guarantees) {
    const day = dayDiff(c.startDate, g.from), end = dayDiff(c.startDate, g.to);
    push(day, `ค่าธรรมเนียม${g.label}`, -toSatang(g.fee));
    push(day, `วางเงินสด${g.label}`, -toSatang(g.cashHeld));
    push(end, `รับคืนเงินสด${g.label}`, toSatang(g.cashHeld));
  }
  push(0, "อากรแสตมป์", -stampS);

  let whtS = 0;
  if (advance > 0) {
    const w = whtOfS(advance);
    whtS += w;
    push(Math.min(x.collectDays, 30), "รับเงินล่วงหน้า", advance - w);
  }
  push(Math.min(x.equipmentPayDay, duration), "จ่ายค่าอุปกรณ์", -toSatang(c.equipCost));
  const running = toSatang(c.laborCost) + toSatang(c.otherExpenses);
  const months = Math.max(1, Math.ceil(duration / 30));
  splitByPct(running, Array.from({ length: months }, () => ({ payPct: 1 }))).forEach((v, i) =>
    push(Math.min(duration, (i + 1) * 30), "ค่าแรงและค่าดำเนินงาน", -v));

  const inst = c.installments.filter((i) => i.payPct > 0);
  const rows = inst.length ? inst : [{ dueDay: duration, payPct: 100 }];
  const works = splitByPct(price, rows);
  const recover = splitByPct(advance, rows);
  let retentionS = 0, lastCollect = 0;
  rows.forEach((r, i) => {
    const keep = Math.min(percentOfSatang(works[i], x.retentionPct), Math.max(0, works[i] - recover[i]));
    const bill = works[i] - keep - recover[i];
    const w = whtOfS(bill);
    retentionS += keep;
    whtS += w;
    const day = Math.max(1, Math.round(r.dueDay) || duration) + x.collectDays;
    lastCollect = Math.max(lastCollect, day);
    push(day, `รับเงินงวดที่ ${i + 1}`, bill - w);
  });
  if (retentionS > 0) {
    const w = whtOfS(retentionS);
    whtS += w;
    push(x.retentionReturn === "FINAL" ? lastCollect : Math.max(lastCollect, warrantyDay), "รับคืนเงินประกันผลงาน", retentionS - w);
  }

  // วันเดียวกันให้จ่ายก่อนรับ (ประเมินเงินทุนแบบระวังไว้ก่อน)
  ev.sort((a, b) => a.day - b.day || a.amt - b.amt);
  let bal = 0, peak = 0, peakDay = 0, weighted = BigInt(0);
  const cashFlow: CashEvent[] = ev.map((e, i) => {
    bal += e.amt;
    if (bal < peak) { peak = bal; peakDay = e.day; }
    const next = ev[i + 1]?.day ?? e.day;
    if (bal < 0) weighted += BigInt(-bal) * BigInt(next - e.day);
    return { date: at(e.day), label: e.label, inflow: fromSatang(Math.max(0, e.amt)), outflow: fromSatang(Math.max(0, -e.amt)), balance: fromSatang(bal) };
  });
  const interestS = divRound(weighted * BigInt(Math.round(x.interestPct * 100)), BigInt(365 * 10_000));

  // ---- สรุป ----
  const financeS = feesS + stampS + interestS;
  const profitS = price - toSatang(c.equipCost) - running - financeS;
  const minPenalty = gov && hire && x.penaltyPct > 0 ? toSatang(GOV_FINANCE_RULES.hirePenaltyMinPerDay) : 0;
  const penaltyS = contract > 0 ? Math.max(percentOfSatang(contract, x.penaltyPct), minPenalty) : 0;

  const warnings: string[] = [];
  if (gov) {
    if (x.advancePct > GOV_FINANCE_RULES.advanceMaxPct) warnings.push(`เงินล่วงหน้า ${x.advancePct}% เกินเพดาน ${GOV_FINANCE_RULES.advanceMaxPct}% ของคู่สัญญาเอกชน`);
    for (const t of ["BID", "PERFORMANCE"] as const) {
      const g = x.guarantees[t];
      if (g.enabled && g.percent > GOV_FINANCE_RULES.guaranteeMaxPct) warnings.push(`${t === "BID" ? "หลักประกันการเสนอราคา" : "หลักประกันสัญญา"} ${g.percent}% เกินเพดาน ${GOV_FINANCE_RULES.guaranteeMaxPct}%`);
    }
    if (c.eBidding && c.budgetAmount > GOV_FINANCE_RULES.bidGuaranteeThreshold && !x.guarantees.BID.enabled) warnings.push("งาน e-bidding วงเงินเกิน 5,000,000 บาท ต้องวางหลักประกันการเสนอราคา");
    if (advance > 0 && (!x.guarantees.ADVANCE.enabled || x.guarantees.ADVANCE.percent < 100)) warnings.push("รับเงินล่วงหน้าต้องวางหลักประกันเต็มจำนวน");
    const maxPen = hire ? GOV_FINANCE_RULES.penaltyMaxPct.hire : GOV_FINANCE_RULES.penaltyMaxPct.purchase;
    if (x.penaltyPct > maxPen) warnings.push(`ค่าปรับ ${x.penaltyPct}% ต่อวัน สูงกว่าอัตราทั่วไป ${maxPen}% ตรวจกับเอกสารประกวดราคา`);
  }
  if (price > 0 && profitS < 0) warnings.push("รวมต้นทุนการเงินแล้วโครงการขาดทุน");

  return {
    contractInclVat: fromSatang(contract),
    guarantees, guaranteeFees: fromSatang(feesS),
    peakGuaranteeLine: peakOf((g) => (g.form === "BANK_GUARANTEE" ? g.amount : 0)), peakCashHeld: peakOf((g) => g.cashHeld),
    stamp: fromSatang(stampS), advance: fromSatang(advance), retention: fromSatang(retentionS), wht: fromSatang(whtS),
    cashFlow, peakFunding: fromSatang(peak < 0 ? -peak : 0), peakDate: peak < 0 ? at(peakDay) : "", interest: fromSatang(interestS),
    financeCost: fromSatang(financeS),
    profit: fromSatang(profitS), profitPct: price > 0 ? Math.round((profitS / price) * 1000) / 10 : 0,
    penaltyPerDay: fromSatang(penaltyS),
    daysToZeroProfit: penaltyS > 0 && profitS > 0 ? Math.ceil(profitS / penaltyS) : 0,
    daysToTerminate: penaltyS > 0 ? Math.ceil(percentOfSatang(contract, GOV_FINANCE_RULES.terminatePct) / penaltyS) : 0,
    warnings,
  };
}

/** งวดงาน (ช่วงวันที่) → งวดรับเงินของแผนการเงิน */
export function financeInstallments(timeline: { endDate: string; weight: number }[], startDate: string): FinanceContext["installments"] {
  return timeline.filter((p) => p.weight > 0 && p.endDate).map((p) => ({ dueDay: Math.max(1, dayDiff(startDate, p.endDate) + 1), payPct: p.weight }));
}

/**
 * ราคากลางงานก่อสร้างของโครงการ (ปร.1 × Factor F + ปร.2 + ปร.3) · null = ไม่ได้เปิดใช้
 * ค่างานต้นทุน = ต้นทุนตรงทั้งหมด − ครุภัณฑ์จัดซื้อ
 */
export function projectReferencePrice(x: ProjectFinanceInput, c: Pick<FinanceContext, "equipCost" | "laborCost" | "vatRate">) {
  if (!x.useFactorF) return null;
  const direct = toSatang(c.equipCost) + toSatang(c.laborCost);
  const furnishing = Math.min(direct, toSatang(x.furnishingCost ?? c.equipCost));
  const workCost = fromSatang(direct - furnishing);
  return { workCost, furnishingCost: fromSatang(furnishing), ...constructionReferencePrice({ workCost, equipmentCost: fromSatang(furnishing), specialCost: x.specialCost, advancePct: x.advancePct, retentionPct: x.retentionPct, vatRate: c.vatRate }) };
}

/** ยอดที่แผนคิดได้ของแต่ละรายการค่าใช้จ่าย */
const planAmounts = (p: ProjectFinancePlan) => [
  { key: "GUARANTEE", name: "ค่าธรรมเนียมหนังสือค้ำประกัน", amount: p.guaranteeFees },
  { key: "STAMP", name: "ค่าอากรแสตมป์สัญญาจ้าง", amount: p.stamp },
  { key: "FINANCE", name: "ดอกเบี้ยเงินทุนหมุนเวียน", amount: p.interest },
];

/** ใส่ต้นทุนการเงินตามแผนลงค่าใช้จ่ายโครงการ (แทนอัตราประมาณเดิม) เป็นจำนวนเงิน รายการอื่นคงเดิม */
export function applyFinanceExpenses(rows: ProjectExpense[], plan: ProjectFinancePlan): ProjectExpense[] {
  const out = rows.map((e) => ({ ...e }));
  for (const a of planAmounts(plan)) {
    const i = out.findIndex((e) => e.key === a.key);
    if (i >= 0) out[i] = { ...out[i], name: a.name, basis: "AMOUNT", value: a.amount, auto: false };
    else if (a.amount > 0) out.push({ id: `EXP-${a.key}`, key: a.key, name: a.name, basis: "AMOUNT", value: a.amount, auto: false });
  }
  return out;
}

/** ส่วนต่าง (บาท) ระหว่างแผนกับค่าใช้จ่ายที่อยู่ในงบตอนนี้ · 0 = ตรงกัน (ไม่ต้องกดใส่อีก) */
export function financeExpenseGap(expenseLines: { key?: string; amount: number }[], plan: ProjectFinancePlan): number {
  const inBudget = expenseLines.reduce((s, e) => s + (isFinanceKey(e.key) ? toSatang(e.amount) : 0), 0);
  return fromSatang(toSatang(plan.financeCost) - inBudget);
}

/** อัตราต้นทุนการเงินต่อราคาขาย (%) ไว้แสดง */
export const financeCostPct = (plan: ProjectFinancePlan, price: number) => (price > 0 ? r4((plan.financeCost / price) * 100) : 0);
