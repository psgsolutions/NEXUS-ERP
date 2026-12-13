/**
 * ราคาต่อ "หน่วยหลัก" (บรรจุภัณฑ์ที่ซื้อขายกับดีลเลอร์ เช่น ขด ลัง) สำหรับหน้าจอ
 *
 * ฐานข้อมูลเก็บราคาทุนผู้ขายและราคาโครงการ/ส่ง/ต่ำสุดเป็นต่อหน่วยเล็กสุดเสมอ (สต็อก ใบสั่งซื้อ และการเตือนราคาพึ่งค่านี้)
 * หน้าจอแสดงและรับค่าต่อหน่วยหลัก: แปลงด้วย …ToMain ตอนโหลด และ …ToBase ตอนบันทึก ห้ามคูณหารเองในหน้าจอ
 * เก็บ 6 ตำแหน่ง ไป-กลับจึงได้ราคาเดิมทุกสตางค์ (อัตราไม่เกิน ~10,000)
 */
import { divRound, fromSatang, rateBp, roundBaht, toSatang } from "@/lib/money";
import { productBaseUnit, productUnitChain, rateOf, unitsEnabled, type UnitLevel } from "@/lib/product-units";
import type { ProductSupplierInfo } from "@/types/inventory";

export interface MainUnit {
  /** หน่วยหลัก (ใช้ในป้าย "บาท/<unit>") */
  unit: string;
  /** 1 หน่วยหลัก = กี่หน่วยเล็กสุด */
  rate: number;
  baseUnit: string;
}

type Doc = Record<string, any>;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const COST_KEYS = ["latestCost", "quotedCost", "listPrice"] as const;

/** หน่วยหลักจากสายหน่วยในฟอร์มที่ยังไม่บันทึก · หน่วยไม่อยู่ในสาย = หน่วยใหญ่สุด (เหมือน unitPriceTable) */
export function mainUnitFromChain(chain: UnitLevel[], mainUnit?: string): MainUnit {
  const base = chain[0] ?? { unit: "ชิ้น", rateToBase: 1 };
  const name = String(mainUnit ?? "").trim();
  const rate = rateOf(name, chain);
  const main = rate ? { unit: name, rateToBase: rate } : chain[chain.length - 1] ?? base;
  return { unit: main.unit, rate: main.rateToBase, baseUnit: base.unit };
}

/** หน่วยหลักของสินค้าที่บันทึกแล้ว · ไม่ได้เปิดหลายหน่วย = หน่วยของสินค้า อัตรา 1 */
export function productMainUnit(product: Doc | null | undefined): MainUnit {
  if (!unitsEnabled(product)) { const unit = productBaseUnit(product); return { unit, rate: 1, baseUnit: unit }; }
  return mainUnitFromChain(productUnitChain(product), product!.unitPricing.mainUnit);
}

/** ราคาต่อหน่วยเล็กสุด → ต่อหน่วยหลัก (บาท 2 ตำแหน่ง) · หน่วยเดียวคืนค่าเดิม */
export function priceToMain(basePrice: unknown, main: MainUnit): number {
  return main.rate === 1 ? num(basePrice) : roundBaht(num(basePrice) * main.rate);
}

/** ราคาต่อหน่วยหลัก → ต่อหน่วยเล็กสุด (6 ตำแหน่ง ไม่ปัดขึ้น) · หน่วยเดียวคืนค่าเดิม */
export function priceToBase(mainPrice: unknown, main: MainUnit): number {
  return main.rate === 1 ? num(mainPrice) : Math.round((num(mainPrice) / main.rate) * 1e6) / 1e6;
}

const mapCosts = (c: ProductSupplierInfo, fn: (v: unknown) => number): ProductSupplierInfo => {
  const out: Doc = { ...c };
  for (const k of COST_KEYS) if (out[k] !== undefined && out[k] !== null) out[k] = fn(out[k]);
  return out as ProductSupplierInfo;
};

/**
 * ตารางผู้ขาย (ฐานข้อมูล → หน้าจอ): ราคาทุน ราคาเสนอ ราคา List และจำนวนสั่งขั้นต่ำเป็นต่อหน่วยหลัก
 * จำนวนสั่งขั้นต่ำปัดขึ้นเป็นหน่วยหลักเต็ม (ดีลเลอร์ไม่แบ่งขด)
 */
export function supplierConfigToMain(config: ProductSupplierInfo[] | null | undefined, main: MainUnit): ProductSupplierInfo[] {
  return (Array.isArray(config) ? config : []).map((c) => ({
    ...mapCosts(c, (v) => priceToMain(v, main)),
    ...(num(c.moq) > 0 && main.rate !== 1 ? { moq: Math.ceil(Number((num(c.moq) / main.rate).toFixed(6))) || 1 } : {}),
  }));
}

/** ตารางผู้ขาย (หน้าจอ → ฐานข้อมูล): กลับเป็นต่อหน่วยเล็กสุด · เรียกครั้งเดียวตอนบันทึก */
export function supplierConfigToBase(config: ProductSupplierInfo[] | null | undefined, main: MainUnit): ProductSupplierInfo[] {
  return (Array.isArray(config) ? config : []).map((c) => ({
    ...mapCosts(c, (v) => priceToBase(v, main)),
    ...(num(c.moq) > 0 && main.rate !== 1 ? { moq: Number((num(c.moq) * main.rate).toPrecision(12)) } : {}),
  }));
}

/** ราคาขายระดับอื่นของสินค้า (บาท ก่อน VAT) · 0 = ยังไม่ได้ตั้ง */
export interface SaleTiers { priceProject: number; priceWholesale: number; minimumFloorPrice: number }

/** ราคาโครงการ/ส่ง/ต่ำสุดที่บันทึกไว้ → ต่อหน่วยหลัก */
export function saleTiersToMain(pricing: Doc | null | undefined, main: MainUnit): SaleTiers {
  return {
    priceProject: priceToMain(pricing?.priceProject, main),
    priceWholesale: priceToMain(pricing?.priceWholesale, main),
    minimumFloorPrice: priceToMain(pricing?.minimumFloorPrice, main),
  };
}

/**
 * ราคาโครงการ/ส่ง/ต่ำสุดต่อหน่วยหลัก → ค่าที่บันทึกใน pricing (ต่อหน่วยเล็กสุด)
 * ช่องที่ว่างหรือ 0: โครงการและส่งใช้ราคาขายหน่วยหลัก ต่ำสุดใช้ต้นทุนหน่วยหลัก
 */
export function saleTiersToBase(tiers: Partial<SaleTiers>, main: MainUnit, fallback: { mainCost: number; mainPrice: number }): SaleTiers {
  const pick = (v: unknown, blank: number) => priceToBase(num(v) > 0 ? v : blank, main);
  return {
    priceProject: pick(tiers.priceProject, fallback.mainPrice),
    priceWholesale: pick(tiers.priceWholesale, fallback.mainPrice),
    minimumFloorPrice: pick(tiers.minimumFloorPrice, fallback.mainCost),
  };
}

/** GP ตั้งต้นที่ใช้เสนอราคา (% ของราคาขาย) ผู้ใช้แก้ได้ทุกช่อง */
export const DEFAULT_RETAIL_GP_PCT = 20;
export const DEFAULT_PROJECT_GP_PCT = 25;

/** ราคาขายที่ได้ GP ตามต้องการ = ต้นทุน ÷ (1 − GP%) · GP ≥ 100 หรือไม่ใช่ตัวเลข = null (คงราคาเดิม) */
export function priceFromGp(cost: unknown, gpPct: unknown): number | null {
  const gp = Number(gpPct);
  if (gpPct === "" || gpPct === null || gpPct === undefined || !Number.isFinite(gp) || gp < 0 || gp >= 100) return null;
  const rest = 10_000 - rateBp(gp);
  if (rest <= 0) return null;
  return fromSatang(divRound(BigInt(Math.max(0, toSatang(cost))) * BigInt(10_000), rest));
}

/** GP% ของราคาขาย (ทศนิยม 2 ตำแหน่ง) · ยังไม่มีราคาขาย = null */
export function gpOfPrice(cost: unknown, price: unknown): number | null {
  const p = toSatang(price);
  return p > 0 ? divRound(BigInt(p - toSatang(cost)) * BigInt(10_000), p) / 100 : null;
}
