/**
 * สต็อกเป็นหน่วยหลักสำหรับหน้าจอ: 730 เมตร → "2 ขด 120 เมตร" และรับจำนวนหลายหน่วยกลับเป็นหน่วยเล็กสุด
 *
 * ยอดในฐานข้อมูลนับเป็นหน่วยเล็กสุดเสมอ (ตัดขายเป็นเมตรได้โดยไม่มีเศษ 0.3934 ขดสะสม)
 * หน้าจอห้ามหารเอง: แสดงด้วย stockText() กรอกด้วย packsToBase()
 */
import { mainUnitFromChain, productMainUnit } from "@/lib/main-unit-price";
import { productUnitChain, rateOf, unitsEnabled, type UnitLevel } from "@/lib/product-units";

type Doc = Record<string, any>;
export interface PackQty { unit: string; qty: number }

const SCALE = 10_000; // จำนวนรับทศนิยม 4 ตำแหน่ง เท่ากับอัตราหน่วย
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const int = (v: number) => Math.round(Number((v * SCALE).toPrecision(15)));

/** แยกยอดหน่วยเล็กสุดเป็นหน่วยหลักและหน่วยย่อยที่เหลือ (ไม่ขึ้นไปหน่วยที่ใหญ่กว่าหน่วยหลัก) · ศูนย์ = [0 หน่วยหลัก] */
export function splitPacks(baseQty: unknown, chain: UnitLevel[], mainUnit?: string): PackQty[] {
  const main = mainUnitFromChain(chain, mainUnit);
  const sign = num(baseQty) < 0 ? -1 : 1;
  let left = int(Math.abs(num(baseQty)));
  const out: PackQty[] = [];
  for (const l of chain.filter((x) => x.rateToBase <= main.rate).sort((a, b) => b.rateToBase - a.rateToBase)) {
    const size = int(l.rateToBase);
    if (size <= 0) continue;
    const whole = l.rateToBase === 1 ? left / SCALE : Math.floor(left / size);
    if (!whole) continue;
    out.push({ unit: l.unit, qty: sign * whole });
    left = l.rateToBase === 1 ? 0 : left - whole * size;
  }
  // สายที่มีหน่วยเล็กกว่า 1 (อัตราทศนิยม) อาจเหลือเศษ: รวมไว้ที่หน่วยฐาน
  if (left > 0) {
    const base = out.find((p) => p.unit === main.baseUnit);
    if (base) base.qty = sign * ((int(Math.abs(base.qty)) + left) / SCALE);
    else out.push({ unit: main.baseUnit, qty: sign * (left / SCALE) });
  }
  return out.length ? out : [{ unit: main.unit, qty: 0 }];
}

const fmt = (n: number, locale: string) => n.toLocaleString(locale, { maximumFractionDigits: 4 });

/** "2 ขด 120 เมตร" · ใช้กับสายหน่วยในฟอร์มที่ยังไม่บันทึกได้ · ยอดติดลบขึ้นเครื่องหมายครั้งเดียว */
export function packsText(baseQty: unknown, chain: UnitLevel[], mainUnit?: string, locale = "th-TH"): string {
  const text = splitPacks(baseQty, chain, mainUnit).map((p) => `${fmt(Math.abs(p.qty), locale)} ${p.unit}`).join(" ");
  return num(baseQty) < 0 ? `-${text}` : text;
}

export interface StockText {
  /** ข้อความหลัก เช่น "2 ขด 120 เมตร" */
  text: string;
  /** ยอดรวมหน่วยเล็กสุด เช่น "730 เมตร" (ไว้ใน title หรือบรรทัดรอง) · null = ซ้ำกับ text */
  baseText: string | null;
  packs: PackQty[];
}

/** ข้อความสต็อกของสินค้า · ไม่ได้เปิดหลายหน่วย = นับตาม unit (หน้าสินค้าแก้เฉพาะ unit ค่า baseUnit อาจเป็นของเก่า) */
export function stockText(product: Doc | null | undefined, baseQty: unknown, locale = "th-TH"): StockText {
  if (!unitsEnabled(product)) product = { unit: product?.unit || product?.baseUnit };
  const chain = productUnitChain(product), main = productMainUnit(product);
  const text = packsText(baseQty, chain, main.unit, locale), baseText = `${fmt(num(baseQty), locale)} ${main.baseUnit}`;
  return { text, baseText: text === baseText || num(baseQty) === 0 ? null : baseText, packs: splitPacks(baseQty, chain, main.unit) };
}

/**
 * จำนวนที่กรอกหลายหน่วย (2 ขด + 120 เมตร) → หน่วยเล็กสุดที่ส่งให้ API
 * หน่วยไม่อยู่ในสาย ค่าติดลบ หรือไม่ใช่ตัวเลข = null (ห้ามเดา) · ช่องว่าง = 0
 */
export function packsToBase(packs: { unit: string; qty: unknown }[], chain: UnitLevel[]): number | null {
  let total = 0;
  for (const p of packs) {
    const raw = p.qty === "" || p.qty === null || p.qty === undefined ? 0 : Number(p.qty), rate = rateOf(p.unit, chain);
    if (!rate || !Number.isFinite(raw) || raw < 0) return null;
    total += raw * rate;
  }
  return Number(total.toPrecision(12));
}

/** จำนวนเดียวกับหน่วยเดียว สำหรับช่องจุดสั่งซื้อ/ขั้นต่ำ/สูงสุด: หน่วยใหญ่สุด (ไม่เกินหน่วยหลัก) ที่หารลงตัว · 610 → 2 ขด, 100 → 100 เมตร */
export function wholeUnitFor(baseQty: unknown, chain: UnitLevel[], mainUnit?: string): PackQty {
  const packs = splitPacks(baseQty, chain, mainUnit);
  return packs.length === 1 ? packs[0] : { unit: mainUnitFromChain(chain, mainUnit).baseUnit, qty: num(baseQty) };
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const COST_KEYS = ["latestCost", "quotedCost", "listPrice"];
const TIER_KEYS = ["priceProject", "priceWholesale", "minimumFloorPrice"];

/**
 * แก้อัตราบรรจุของหน่วยหลักเดิม (1 ขด = 305 → 300 เมตร): ดีลเลอร์ขายต่อขดราคาเดิม จึงต้องคิดราคาต่อเมตรใหม่
 * คืนฟิลด์ที่ต้องเขียนเพิ่ม (ราคาผู้ขาย ขั้นต่ำสั่งซื้อ ราคาโครงการ/ส่ง/ต่ำสุด) · {} = ไม่ต้องปรับ
 * ไม่แตะยอดสต็อก Lot และต้นทุนเฉลี่ย: ของที่รับไปแล้วนับจริงเป็นหน่วยเล็กสุด ถ้ายอดจริงต่างให้ตรวจนับ
 */
export function repackPatch(product: Doc | null | undefined, newChain: UnitLevel[]): Doc {
  if (!unitsEnabled(product)) return {};
  const main = productMainUnit(product), next = rateOf(main.unit, newChain);
  if (!next || next === main.rate) return {};
  const cost = (v: unknown) => r6((num(v) * main.rate) / next);
  const out: Doc = {};
  const list = product!.supplierConfig;
  if (Array.isArray(list) && list.length) out.supplierConfig = list.map((c: Doc) => ({
    ...c,
    ...Object.fromEntries(COST_KEYS.filter((k) => num(c?.[k]) > 0).map((k) => [k, cost(c[k])])),
    // ขั้นต่ำที่เป็นหน่วยหลักเต็มอยู่แล้วเท่านั้น (ค่าตั้งต้น 1 หน่วยเล็กสุดคงเดิม)
    ...(num(c?.moq) >= main.rate ? { moq: Number(((num(c.moq) * next) / main.rate).toPrecision(12)) } : {}),
  }));
  const tiers = TIER_KEYS.filter((k) => num(product!.pricing?.[k]) > 0);
  if (tiers.length) out.pricing = Object.fromEntries(tiers.map((k) => [k, cost(product!.pricing[k])]));
  if (num(product!.wholesalePrice) > 0) out.wholesalePrice = cost(product!.wholesalePrice);
  return out;
}
