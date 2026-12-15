import { fromSatang, toSatang, vatOf } from "./money";

/**
 * Factor F งานก่อสร้างอาคาร และราคากลางงานก่อสร้าง (ปร.1–ปร.4) — ฟังก์ชันล้วน
 *
 * ที่มา: ตารางแนบหนังสือกรมบัญชีกลาง ด่วนที่สุด ที่ กค 0433.2/ว 481 ลงวันที่ 26 มิถุนายน 2569
 *        (ดอกเบี้ยเงินกู้ 6% ต่อปี · VAT 7% · 12 ตารางตามอัตราเงินล่วงหน้าและเงินประกันผลงาน)
 * ใช้เฉพาะงานก่อสร้าง/ปรับปรุงอาคาร ไม่ใช้กับงานซื้อหรือจ้างทั่วไป · ครุภัณฑ์จัดซื้อไม่คูณ Factor F
 * เมื่อกรมบัญชีกลางประกาศตารางใหม่ ให้แก้ FACTOR_F_SOURCE และตัวเลขในไฟล์นี้ที่เดียว
 */
export const FACTOR_F_SOURCE = {
  title: "ตาราง Factor F งานก่อสร้างอาคาร กรมบัญชีกลาง ด่วนที่สุด ที่ กค 0433.2/ว 481 ลงวันที่ 26 มิถุนายน 2569",
  date: "2026-06-26",
  interestPct: 6,
  vatPct: 7,
} as const;

export const FACTOR_F_ADVANCE_RATES = [0, 5, 10, 15] as const;
export const FACTOR_F_RETENTION_RATES = [0, 5, 10] as const;

/** ค่างานต้นทุน (ล้านบาท) ของแต่ละแถว · แถวสุดท้ายของตาราง (> 500 ล้าน) เก็บแยกเป็นค่าท้ายสุด */
const COSTS_M = [0.5, 1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 150, 200, 250, 300, 350, 400, 500];

/** Factor F × 10,000 · คีย์ "ล่วงหน้า-ประกันผลงาน" */
const TABLES: Record<string, number[]> = {
  "0-0": [13073, 13049, 13034, 13002, 12942, 12519, 12516, 12247, 12163, 12159, 12158, 12050, 12049, 12048, 12047, 12046, 12012, 12011, 12010, 11950, 11837, 11835, 11834, 11787],
  "0-5": [13077, 13055, 13041, 13015, 12959, 12536, 12535, 12266, 12184, 12180, 12179, 12073, 12072, 12071, 12070, 12069, 12047, 12040, 12038, 11988, 11882, 11881, 11874, 11838],
  "0-10": [13081, 13060, 13047, 13029, 12978, 12554, 12553, 12284, 12204, 12203, 12200, 12097, 12096, 12095, 12094, 12093, 12082, 12070, 12065, 12025, 11929, 11928, 11914, 11888],
  "5-0": [13063, 13039, 13021, 12983, 12920, 12495, 12493, 12223, 12138, 12134, 12130, 12021, 12020, 12019, 12018, 12017, 11979, 11976, 11972, 11908, 11789, 11786, 11782, 11731],
  "5-5": [13067, 13044, 13029, 12997, 12937, 12513, 12511, 12241, 12158, 12154, 12153, 12044, 12043, 12042, 12041, 12040, 12007, 12006, 12005, 11945, 11832, 11829, 11828, 11781],
  "5-10": [13072, 13049, 13035, 13010, 12954, 12530, 12529, 12261, 12178, 12175, 12174, 12068, 12067, 12066, 12065, 12064, 12041, 12035, 12033, 11982, 11877, 11876, 11869, 11833],
  "10-0": [13055, 13028, 13010, 12965, 12897, 12472, 12468, 12199, 12113, 12109, 12102, 11993, 11990, 11989, 11988, 11987, 11947, 11942, 11932, 11865, 11743, 11735, 11731, 11674],
  "10-5": [13058, 13033, 13016, 12978, 12914, 12490, 12487, 12218, 12132, 12129, 12125, 12016, 12015, 12014, 12012, 12011, 11974, 11971, 11966, 11902, 11783, 11780, 11777, 11726],
  "10-10": [13062, 13039, 13024, 12991, 12932, 12508, 12506, 12236, 12153, 12148, 12147, 12039, 12038, 12037, 12036, 12035, 12002, 12001, 12000, 11940, 11826, 11824, 11823, 11776],
  "15-0": [13045, 13017, 12998, 12945, 12874, 12450, 12445, 12175, 12087, 12083, 12073, 11965, 11961, 11960, 11959, 11958, 11914, 11906, 11891, 11822, 11698, 11684, 11679, 11619],
  "15-5": [13049, 13022, 13004, 12959, 12892, 12467, 12463, 12193, 12108, 12103, 12097, 11988, 11985, 11984, 11983, 11982, 11942, 11936, 11927, 11859, 11737, 11730, 11726, 11669],
  "15-10": [13052, 13028, 13011, 12972, 12909, 12484, 12482, 12212, 12127, 12124, 12119, 12010, 12009, 12008, 12007, 12006, 11969, 11965, 11961, 11897, 11778, 11775, 11772, 11720],
};

const nearest = (v: unknown, rates: readonly number[]) => {
  const n = Number(v) || 0;
  return rates.reduce((best, r) => (Math.abs(r - n) < Math.abs(best - n) ? r : best), rates[0]);
};

export interface FactorFResult {
  /** Factor F ทศนิยม 4 ตำแหน่ง (รวม VAT แล้ว) */
  factor: number;
  /** อัตราที่ใช้เปิดตาราง (ตารางมีเฉพาะ 0/5/10/15 และ 0/5/10) */
  advancePct: number;
  retentionPct: number;
  /** true = อัตราที่กรอกไม่มีในตาราง จึงใช้อัตราที่ใกล้ที่สุด */
  approximated: boolean;
}

/** หา Factor F ตามค่างานต้นทุน (บาท) · อยู่ระหว่างช่วงเทียบอัตราส่วน D − (D−E)(A−B)/(C−B) */
export function factorF(workCost: unknown, advancePct: unknown = 0, retentionPct: unknown = 0): FactorFResult {
  const adv = nearest(advancePct, FACTOR_F_ADVANCE_RATES);
  const ret = nearest(retentionPct, FACTOR_F_RETENTION_RATES);
  const row = TABLES[`${adv}-${ret}`];
  const a = Math.max(0, toSatang(workCost)) / 100_000_000; // สตางค์ → ล้านบาท
  const last = COSTS_M.length - 1;
  let f: number;
  if (a <= COSTS_M[0]) f = row[0];
  else if (a > COSTS_M[last]) f = row[last + 1];
  else {
    const i = COSTS_M.findIndex((c) => a <= c);
    const [b, c, d, e] = [COSTS_M[i - 1], COSTS_M[i], row[i - 1], row[i]];
    f = Math.round(Number((d - ((d - e) * (a - b)) / (c - b)).toPrecision(12)));
  }
  return {
    factor: f / 10_000, advancePct: adv, retentionPct: ret,
    approximated: adv !== (Number(advancePct) || 0) || ret !== (Number(retentionPct) || 0),
  };
}

export interface ConstructionPriceInput {
  /** ปร.1 ค่างานต้นทุน (วัสดุ + แรงงาน ก่อน VAT) */
  workCost: number;
  /** ปร.2 ค่าครุภัณฑ์จัดซื้อ (ก่อน VAT) */
  equipmentCost?: number;
  /** ปร.3 ค่าใช้จ่ายพิเศษตามข้อกำหนด (ก่อน VAT) */
  specialCost?: number;
  advancePct?: number;
  retentionPct?: number;
  vatRate?: number;
}

/** สรุปราคากลางงานก่อสร้างอาคาร (ปร.4) รวม VAT ทุกส่วน */
export function constructionReferencePrice(x: ConstructionPriceInput) {
  const vatRate = x.vatRate ?? FACTOR_F_SOURCE.vatPct;
  const f = factorF(x.workCost, x.advancePct, x.retentionPct);
  // คูณเป็นจำนวนเต็ม: สตางค์ × (Factor F × 10,000)
  const work = Math.round((Math.max(0, toSatang(x.workCost)) * Math.round(f.factor * 10_000)) / 10_000);
  const withVat = (v?: number) => { const b = Math.max(0, Number(v) || 0); return toSatang(b) + toSatang(vatOf(b, vatRate)); };
  const equipment = withVat(x.equipmentCost);
  const special = withVat(x.specialCost);
  return {
    ...f,
    work: fromSatang(work),
    equipment: fromSatang(equipment),
    special: fromSatang(special),
    total: fromSatang(work + equipment + special),
    /** VAT ของบริษัทไม่ตรงกับที่ใช้ทำตาราง → ต้องตรวจตารางใหม่ก่อนใช้ */
    vatMismatch: vatRate !== FACTOR_F_SOURCE.vatPct,
  };
}
