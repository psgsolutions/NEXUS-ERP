/**
 * หน่วยสินค้าหลายขนาด: สายขด→เมตร, หัว RJ45 ลัง→กล่อง→แพ็ค→หัว
 *
 * โครงหน่วย (conversions) ต่อกันเป็นสาย เริ่มจากหน่วยเล็กสุด (baseUnit) เช่น
 *   หัว ← แพ็ค (10 หัว) ← กล่อง (10 แพ็ค) ← ลัง (20 กล่อง)  →  1 ลัง = 2,000 หัว
 * สต็อกนับเป็นหน่วยเล็กสุดเสมอ เอกสารเลือกหน่วยไหนก็แปลงด้วย rateToBase
 *
 * ราคา (นโยบายผู้ใช้ 2026-12-11)
 *  - ตั้งต้นทุนและราคาขายที่ "บรรจุภัณฑ์หลัก" หน่วยอื่นคิดตามสัดส่วนอัตโนมัติ
 *  - หน่วยเล็กสุด (ถ้าไม่ใช่หน่วยหลัก) บวกราคาปลีก % (ค่าเริ่มต้น 10) · หน่วยกลางใช้ราคาหารตรง
 *  - ราคาต่อหน่วยที่มีเศษ ปัดขึ้นเป็นบาทเต็ม
 *  - ต้นทุนที่ปัดขึ้นใช้แสดงและตั้งราคาเท่านั้น สต็อก/ต้นทุนขาย/บัญชีใช้ต้นทุนจริงของล็อต
 *  - ทุกค่าแก้เองได้ (overrides) ค่าที่แก้เองชนะค่าคำนวณ
 *
 * คิดเป็นจำนวนเต็ม (สตางค์ × อัตราที่คูณ 10^4) ด้วย BigInt ไม่มีเศษลอยตัว
 */

import { fromSatang, toSatang } from "@/lib/money";

export const DEFAULT_RETAIL_MARKUP_PCT = 10;

/** ขั้นบรรจุภัณฑ์ (รูปแบบเดิมของ ProductConversion ที่หน้าเพิ่มสินค้าบันทึก) */
export interface UnitTierInput {
  toUnit?: string;
  relativeRate?: number;   // 1 toUnit = relativeRate relativeToUnit
  relativeToUnit?: string;
  rateToBase?: number;     // ใช้เมื่อไม่มี relativeToUnit (ข้อมูลเก่า)
}

export interface UnitLevel {
  unit: string;
  /** 1 หน่วยนี้ = กี่หน่วยเล็กสุด */
  rateToBase: number;
}

/** ตั้งค่าราคาหลายหน่วยของสินค้า (เก็บที่ companies/{c}/products/{id}.unitPricing) */
export interface UnitPricingInput {
  mainUnit?: string;
  /** ต้นทุนต่อบรรจุภัณฑ์หลัก (บาท) */
  mainCost?: number | null;
  /** ราคาขายต่อบรรจุภัณฑ์หลัก (บาท) */
  mainPrice?: number | null;
  /** % บวกราคาปลีกของหน่วยเล็กสุด */
  retailMarkupPct?: number | null;
  /** ค่าที่ผู้ใช้แก้เองรายหน่วย (บาท) */
  overrides?: Record<string, { cost?: number | null; price?: number | null } | undefined>;
}

export interface UnitPriceRow {
  unit: string;
  rateToBase: number;
  isMain: boolean;
  isSmallest: boolean;
  /** ต้นทุนตามสัดส่วนก่อนปัด (บาท 2 ตำแหน่ง) — ใช้ดูอย่างเดียว */
  costExact: number | null;
  /** ต้นทุนที่แสดง (ปัดขึ้นเป็นบาท หรือค่าที่แก้เอง) */
  cost: number | null;
  costManual: boolean;
  /** ราคาขาย (ปัดขึ้นเป็นบาท หรือค่าที่แก้เอง) */
  price: number | null;
  priceManual: boolean;
  /** ราคาที่ระบบคำนวณ (ไว้แสดงข้างค่าที่แก้เอง) */
  priceAuto: number | null;
  /** บวกราคาปลีกในหน่วยนี้ไหม */
  retailMarkup: boolean;
}

const RATE_SCALE = 10_000; // อัตรารับทศนิยมได้ 4 ตำแหน่ง (เช่น 0.5 เมตร)
const B = BigInt;

const clean = (s: unknown) => String(s ?? "").trim();

/** ชื่อหน่วยมาตรฐานของระบบ: ความยาวเป็นเมตรใช้ "ม." ทั้งระบบ (ผู้ใช้ตัดสิน 2026-12-18) หน่วยอื่นคงตามที่พิมพ์ */
export const unitName = (u: unknown): string => (/^(ม\.?|เมตร|m\.?|meters?|metres?)$/i.test(clean(u)) ? "ม." : clean(u));

/** แก้ชื่อหน่วยในข้อมูลสินค้าก่อนบันทึก (ทุกช่องที่เก็บชื่อหน่วย) · แก้ใน bag ที่ส่งมา */
export function normalizeProductUnits(bag: Record<string, any>): void {
  for (const k of ["unit", "baseUnit", "packageUnit", "purchaseUnit"]) if (typeof bag[k] === "string" && bag[k]) bag[k] = unitName(bag[k]);
  if (typeof bag.inventoryControl?.orderUnit === "string") bag.inventoryControl = { ...bag.inventoryControl, orderUnit: unitName(bag.inventoryControl.orderUnit) };
  if (Array.isArray(bag.conversions)) bag.conversions = bag.conversions.map((t: any) => (t && typeof t === "object"
    ? { ...t, ...(t.toUnit ? { toUnit: unitName(t.toUnit) } : {}), ...(t.relativeToUnit ? { relativeToUnit: unitName(t.relativeToUnit) } : {}) } : t));
  const p = bag.unitPricing;
  if (p && typeof p === "object") bag.unitPricing = {
    ...p, ...(p.mainUnit ? { mainUnit: unitName(p.mainUnit) } : {}),
    ...(p.overrides && typeof p.overrides === "object" ? { overrides: Object.fromEntries(Object.entries(p.overrides).map(([u, o]) => [unitName(u), o])) } : {}),
  };
}
const posNum = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const scaled = (rate: number) => B(Math.round(rate * RATE_SCALE));

/** หารปัดขึ้น (ค่าบวก) */
function ceilDiv(n: bigint, d: bigint): bigint {
  if (d <= B(0)) return B(0);
  if (n <= B(0)) return B(0);
  return (n + d - B(1)) / d;
}

/** หารปัดครึ่งขึ้น (ค่าบวก) */
function roundDiv(n: bigint, d: bigint): bigint {
  if (d <= B(0)) return B(0);
  return (n * B(2) + d) / (d * B(2));
}

/**
 * ต่อสายหน่วยจาก baseUnit · คืนเรียงจากเล็กไปใหญ่
 * ข้ามขั้นที่ชื่อว่าง ชื่อซ้ำ อัตรา ≤ 0 หรืออ้างหน่วยที่ไม่มี และกันวนซ้ำ
 */
export function resolveUnitChain(baseUnit: string, tiers: UnitTierInput[] | null | undefined): UnitLevel[] {
  const base = clean(baseUnit) || "ชิ้น";
  const levels = new Map<string, number>([[base, 1]]);
  const pending = (Array.isArray(tiers) ? tiers : []).filter((t) => clean(t?.toUnit) && clean(t?.toUnit) !== base);
  // แก้ทีละรอบจนไม่มีขั้นที่ต่อได้เพิ่ม (รองรับลำดับที่บันทึกสลับกัน)
  let progressed = true;
  while (progressed && pending.length) {
    progressed = false;
    for (let i = 0; i < pending.length; i++) {
      const t = pending[i];
      const unit = clean(t.toUnit);
      if (levels.has(unit)) { pending.splice(i--, 1); continue; }
      const named = clean(t.relativeToUnit);
      // "เมตร" กับ "ม." คือหน่วยเดียวกัน (ข้อมูลเก่าสะกดปนกันได้)
      const parent = levels.has(named) ? named : [...levels.keys()].find((k) => unitName(k) === unitName(named)) ?? named;
      const rel = posNum(t.relativeRate);
      let rate = 0;
      if (parent && rel) {
        if (!levels.has(parent)) continue; // รอให้หน่วยแม่ต่อก่อน
        rate = levels.get(parent)! * rel;
      } else if (!parent) {
        rate = posNum(t.rateToBase) || rel;
      }
      pending.splice(i--, 1);
      if (rate > 0 && rate !== 1) { levels.set(unit, Number(rate.toPrecision(12))); progressed = true; }
    }
  }
  return [...levels].map(([unit, rateToBase]) => ({ unit, rateToBase })).sort((a, b) => a.rateToBase - b.rateToBase);
}

/** 1 หน่วยนี้ = กี่หน่วยเล็กสุด · หน่วยที่ไม่รู้จักคืน 0 */
export function rateOf(unit: string, chain: UnitLevel[]): number {
  const u = unitName(unit);
  return (chain.find((l) => l.unit === clean(unit)) ?? chain.find((l) => unitName(l.unit) === u))?.rateToBase ?? 0;
}

/** จำนวนในหน่วยที่เลือก → จำนวนหน่วยเล็กสุด (สำหรับตัด/รับสต็อก) · หน่วยไม่รู้จัก = null */
export function toBaseQty(qty: number, unit: string, chain: UnitLevel[]): number | null {
  const rate = rateOf(unit, chain);
  if (!rate) return null;
  return Number((Number(qty || 0) * rate).toPrecision(12));
}

/** บาทปัดขึ้นเป็นบาทเต็ม จากสตางค์เศษส่วน n/d */
const ceilBaht = (n: bigint, d: bigint) => Number(ceilDiv(n, d * B(100)));

/**
 * ตารางต้นทุนและราคาขายทุกหน่วย จากราคาบรรจุภัณฑ์หลัก
 * ต้นทุน/ราคาว่าง (null) เมื่อยังไม่ได้ตั้งราคาหลักและไม่ได้แก้เอง
 */
export function unitPriceTable(chain: UnitLevel[], pricing: UnitPricingInput | null | undefined): UnitPriceRow[] {
  if (!chain.length) return [];
  const p = pricing || {};
  const smallest = chain[0].unit;
  const main = chain.find((l) => unitName(l.unit) === unitName(p.mainUnit)) || chain[chain.length - 1];
  const mainRateS = scaled(main.rateToBase);
  const costS = p.mainCost == null || p.mainCost === ("" as any) ? null : B(Math.max(0, toSatang(p.mainCost)));
  const priceS = p.mainPrice == null || p.mainPrice === ("" as any) ? null : B(Math.max(0, toSatang(p.mainPrice)));
  const markupPct = p.retailMarkupPct == null || (p.retailMarkupPct as any) === "" ? DEFAULT_RETAIL_MARKUP_PCT : Math.max(0, Number(p.retailMarkupPct) || 0);
  const markupBp = B(Math.round(markupPct * 100));
  const overrides = p.overrides || {};
  const manual = (v: unknown) => v !== null && v !== undefined && (v as any) !== "" && Number.isFinite(Number(v)) && Number(v) >= 0;

  return chain.map((l) => {
    const isMain = l.unit === main.unit;
    const isSmallest = l.unit === smallest;
    const retailMarkup = isSmallest && !isMain;
    const rS = scaled(l.rateToBase);
    // ราคาหน่วยนี้ = ราคาหลัก × rate / mainRate (สตางค์ เศษส่วน n/d)
    const costExact = costS === null ? null : fromSatang(Number(roundDiv(costS * rS, mainRateS)));
    const costAuto = costS === null ? null : isMain ? fromSatang(Number(costS)) : ceilBaht(costS * rS, mainRateS);
    let priceAuto: number | null = null;
    if (priceS !== null) {
      if (isMain) priceAuto = fromSatang(Number(priceS));
      else if (retailMarkup) priceAuto = ceilBaht(priceS * rS * (B(10_000) + markupBp), mainRateS * B(10_000));
      else priceAuto = ceilBaht(priceS * rS, mainRateS);
    }
    const o = overrides[l.unit] || {};
    const costManual = manual(o.cost);
    const priceManual = manual(o.price);
    return {
      unit: l.unit,
      rateToBase: l.rateToBase,
      isMain,
      isSmallest,
      costExact,
      cost: costManual ? fromSatang(toSatang(o.cost)) : costAuto,
      costManual,
      price: priceManual ? fromSatang(toSatang(o.price)) : priceAuto,
      priceManual,
      priceAuto,
      retailMarkup,
    };
  });
}

/** ราคาขายของหน่วยที่เลือก (ใช้เติมราคาตอนเลือกหน่วยในเอกสาร) · ไม่มี = null */
export function unitPrice(chain: UnitLevel[], pricing: UnitPricingInput | null | undefined, unit: string): number | null {
  return unitPriceTable(chain, pricing).find((r) => unitName(r.unit) === unitName(unit))?.price ?? null;
}

/** ทำความสะอาดค่าก่อนบันทึก (ฝั่ง API) · หน่วยหลักต้องอยู่ในสาย ค่าติดลบ/ไม่ใช่ตัวเลขถูกตัดทิ้ง */
export function normalizeUnitPricing(input: unknown, chain: UnitLevel[]): UnitPricingInput {
  const p = (input && typeof input === "object" ? input : {}) as UnitPricingInput;
  // ชื่อหน่วยในสาย ("เมตร" ตรงกับ "ม.")
  const known = (u: unknown) => chain.find((l) => unitName(l.unit) === unitName(u))?.unit;
  const money = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : fromSatang(toSatang(v)));
  const overrides: NonNullable<UnitPricingInput["overrides"]> = {};
  for (const [name, o] of Object.entries(p.overrides || {})) {
    const unit = known(name);
    if (!unit || !o) continue;
    const cost = money(o.cost);
    const price = money(o.price);
    if (cost !== null || price !== null) overrides[unit] = { ...(cost !== null ? { cost } : {}), ...(price !== null ? { price } : {}) };
  }
  const mainUnit = known(p.mainUnit) ?? chain[chain.length - 1]?.unit ?? "";
  const markup = p.retailMarkupPct === null || p.retailMarkupPct === undefined || (p.retailMarkupPct as any) === "" ? DEFAULT_RETAIL_MARKUP_PCT : Number(p.retailMarkupPct);
  return {
    mainUnit,
    mainCost: money(p.mainCost),
    mainPrice: money(p.mainPrice),
    retailMarkupPct: Number.isFinite(markup) && markup >= 0 && markup <= 1000 ? markup : DEFAULT_RETAIL_MARKUP_PCT,
    overrides,
  };
}

/**
 * ทำความสะอาดโครงหน่วยก่อนบันทึก: เก็บเฉพาะขั้นที่ต่อสายได้ และแก้ rateToBase ให้เป็นค่าสะสมจริง
 * (หน้าเพิ่มสินค้าเดิมบันทึก rateToBase = relativeRate ซึ่งผิดเมื่อมีหลายขั้น)
 */
export function normalizeConversions(baseUnit: string, tiers: unknown): Record<string, any>[] {
  const list = (Array.isArray(tiers) ? tiers : []).slice(0, 20).filter((t) => t && typeof t === "object") as Record<string, any>[];
  const chain = resolveUnitChain(baseUnit, list as UnitTierInput[]);
  const rate = new Map(chain.map((l) => [l.unit, l.rateToBase]));
  const seen = new Set<string>();
  const out: Record<string, any>[] = [];
  for (const t of list) {
    const unit = clean(t.toUnit).slice(0, 40);
    if (!rate.has(unit) || rate.get(unit) === 1 || seen.has(unit)) continue;
    seen.add(unit);
    const parent = clean(t.relativeToUnit).slice(0, 40);
    out.push({
      toUnit: unit,
      relativeRate: posNum(t.relativeRate) || rate.get(unit)!,
      relativeToUnit: parent && rate.has(parent) ? parent : clean(baseUnit) || "ชิ้น",
      rateToBase: rate.get(unit)!,
      barcode: clean(t.barcode).slice(0, 60),
      ...(posNum(t.weightKg) ? { weightKg: posNum(t.weightKg) } : {}),
      ...(t.dimensions && typeof t.dimensions === "object" ? { dimensions: { w: posNum(t.dimensions.w), l: posNum(t.dimensions.l), h: posNum(t.dimensions.h) } } : {}),
    });
  }
  return out;
}

/** หน่วยเล็กสุดของสินค้า */
export const productBaseUnit = (p: Record<string, any> | null | undefined) => clean(p?.baseUnit || p?.unit) || "ชิ้น";

/**
 * สินค้าเปิดใช้หลายหน่วยแล้วหรือยัง: ต้องตั้ง unitPricing (ผ่านตารางหน่วยในหน้าสินค้า)
 * สินค้าเดิมที่มีแค่ conversions จากหน้าเพิ่มสินค้ารุ่นเก่า ยังนับเป็นหน่วยเดียว — สต็อกเดิมอาจนับเป็นหน่วยใหญ่อยู่
 */
export function unitsEnabled(p: Record<string, any> | null | undefined): boolean {
  return !!(p?.unitPricing && typeof p.unitPricing === "object" && clean(p.unitPricing.mainUnit));
}

/** สายหน่วยของสินค้า (หน่วยเดียวเมื่อยังไม่เปิดใช้) */
export function productUnitChain(p: Record<string, any> | null | undefined): UnitLevel[] {
  const base = productBaseUnit(p);
  return unitsEnabled(p) ? resolveUnitChain(base, p!.conversions) : [{ unit: base, rateToBase: 1 }];
}

/**
 * ตัวแปลงหน่วยของบรรทัดเอกสาร (server คิดเอง ไม่เชื่อหน้าจอ)
 * หน่วยที่ไม่อยู่ในสาย หรือสินค้ายังไม่เปิดหลายหน่วย = 1 (นับตามหน่วยที่พิมพ์ เหมือนเดิม)
 */
export function lineUnitFields(p: Record<string, any> | null | undefined, unit: string): { uomConversionFactor: number; baseUom: string } {
  const base = productBaseUnit(p);
  if (!unitsEnabled(p)) return { uomConversionFactor: 1, baseUom: clean(unit) || base };
  const rate = rateOf(unit, productUnitChain(p));
  return rate ? { uomConversionFactor: rate, baseUom: base } : { uomConversionFactor: 1, baseUom: clean(unit) || base };
}

/**
 * ตัวคูณต้นทุนต่อหน่วยเล็กสุด → ต้นทุนต่อหน่วยของบรรทัด (ใช้เทียบ/แก้ต้นทุนในเอกสารจากราคารับจริง)
 * ยังไม่เปิดหลายหน่วย หรือไม่ระบุหน่วย = 1 · หน่วยที่ไม่อยู่ในสาย = null (เทียบไม่ได้ ห้ามเดา)
 */
export function unitCostFactor(p: Record<string, any> | null | undefined, unit: unknown): number | null {
  if (!unitsEnabled(p) || !clean(unit)) return 1;
  return rateOf(clean(unit), productUnitChain(p)) || null;
}

/** จำนวนของบรรทัดเป็นหน่วยเล็กสุด (ใช้จอง/เบิก/ตัดสต็อก) */
export function lineBaseQty(line: Record<string, any>): number {
  const qty = Number(line?.qty ?? line?.quantity) || 0;
  const f = Number(line?.uomConversionFactor);
  return Number((qty * (Number.isFinite(f) && f > 0 ? f : 1)).toPrecision(12));
}

/**
 * จำนวนและต้นทุนของบรรทัด (หน่วยในเอกสาร) → การเคลื่อนไหวสต็อกเป็นหน่วยเล็กสุด
 * ต้นทุนต่อหน่วยเล็กสุด = ต้นทุนต่อหน่วยเอกสาร ÷ อัตรา (ไม่ปัดขึ้น — นโยบาย: บัญชีใช้ต้นทุนจริง) เก็บ 6 ตำแหน่ง
 * มูลค่ารวม (จำนวน × ต้นทุน) จึงเท่าเดิมภายในเศษสตางค์
 */
export function toBaseMovement(qty: number, unitCost: number, factor: unknown): { quantity: number; unitCost: number; factor: number } {
  const f = Number(factor);
  const rate = Number.isFinite(f) && f > 0 ? f : 1;
  return {
    quantity: Number((Number(qty || 0) * rate).toPrecision(12)),
    unitCost: rate === 1 ? Number(unitCost || 0) : Math.round((Number(unitCost || 0) / rate) * 1e6) / 1e6,
    factor: rate,
  };
}
