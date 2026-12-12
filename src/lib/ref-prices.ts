/**
 * ราคากลาง (BOM) — ราคาอ้างอิงต่อหน่วยของอุปกรณ์/ค่าแรง จาก Template_SOW_BOM (ชีต "ราคากลาง")
 * เก็บที่สินค้า (ข้อมูลของบริษัท): bomCode (รหัสในสูตร เช่น EMT-3/4"), refCost (ต่อหน่วยหลักของสินค้า),
 *   refCostUnit/refCostPer (หน่วยในราคากลาง และกี่หน่วยนั้นต่อ 1 หน่วยหลัก), refCostSource, refCostStatus ("" บริษัท / WEB / Y ประมาณการ)
 * ตัดสินใจ 2026-11-20: คิด BOM ด้วยราคากลางก่อน (ไม่มี → ต้นทุนเฉลี่ยจริง) · จับคู่กับสินค้าเดิมให้คนตรวจก่อนบันทึก
 */

import { productBaseUnit, productUnitChain, unitCostFactor, unitsEnabled, type UnitLevel } from "@/lib/product-units";

export type RefStatus = "" | "WEB" | "Y";
export const REF_STATUS_TH: Record<RefStatus, string> = { "": "ไฟล์บริษัท", WEB: "ราคาเว็บ", Y: "ประมาณการ (ต้องยืนยัน)" };
export interface RefPriceRow { code: string; name: string; nameEn: string; category: string; unit: string; cost: number; source: string; status: RefStatus }

/** หมวดในราคากลางที่เป็นงานบริการ/ค่าแรง (ไม่นับสต็อก) */
const SERVICE_CATEGORIES = ["ค่าแรง", "ทดสอบ/ส่งมอบ", "บริหารโครงการ", "เครื่องมือ", "งานโครงสร้าง", "โยธา"];
export const isServiceCategory = (cat: string) => SERVICE_CATEGORIES.includes(String(cat || "").trim());

const s = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** แถวจากชีต (header แถวแรก: รหัส, รายการ (ไทย), Description (EN), หมวด, หน่วย, ต้นทุน/หน่วย, ที่มาของราคา, สถานะราคา) */
export function parseRefRows(rows: unknown[][]): RefPriceRow[] {
  const head = (rows[0] || []).map((h) => s(h));
  const idx = (re: RegExp, d: number) => { const i = head.findIndex((h) => re.test(h)); return i >= 0 ? i : d; };
  const c = { code: idx(/^รหัส/, 0), name: idx(/รายการ/, 1), en: idx(/Description/i, 2), cat: idx(/หมวด/, 3), unit: idx(/หน่วย$/, 4), cost: idx(/ต้นทุน/, 5), src: idx(/ที่มา/, 6), st: idx(/สถานะ/, 7) };
  const seen = new Set<string>();
  return rows.slice(1).map((r) => {
    const st = s(r[c.st], 10).toUpperCase();
    return { code: s(r[c.code], 40), name: s(r[c.name]), nameEn: s(r[c.en]), category: s(r[c.cat], 60), unit: s(r[c.unit], 20), cost: Math.max(0, Math.round(n(r[c.cost]) * 100) / 100), source: s(r[c.src], 500), status: (st === "WEB" || st === "Y" ? st : "") as RefStatus };
  }).filter((r) => r.code && r.name && !seen.has(r.code) && (seen.add(r.code), true)).slice(0, 2000);
}

// ---------------------------------------------------------------------------
// จับคู่กับสินค้าเดิม
// ---------------------------------------------------------------------------
const norm = (t: string) => t.toLowerCase().replace(/["'”″]/g, "").replace(/[^a-z0-9ก-๙/.]+/g, " ").trim();
const tokens = (t: string) => new Set(norm(t).split(" ").filter((x) => x.length > 1));
const UNIT_ALIAS: Record<string, string> = { "ม.": "เมตร", "ม": "เมตร", m: "เมตร", "เมตร": "เมตร", "ตัว": "ตัว", "ชิ้น": "ตัว", "ชุด": "ชุด", "เส้น": "เส้น" };
export const sameUnit = (a: string, b: string) => { const x = UNIT_ALIAS[s(a).toLowerCase()] || s(a), y = UNIT_ALIAS[s(b).toLowerCase()] || s(b); return !!x && x === y; };

export interface MatchCandidate { productId: string; sku: string; name: string; unit: string; score: number; reason: string; wac: number }

/** สินค้าที่น่าจะตรงกับรายการราคากลาง (เรียงคะแนนมาก→น้อย) — ผูก bomCode ไว้แล้วได้คะแนนเต็ม */
export function matchCandidates(row: RefPriceRow, products: any[], limit = 5): MatchCandidate[] {
  const a = new Set([...tokens(row.name), ...tokens(row.nameEn), ...tokens(row.code)]);
  const out: MatchCandidate[] = [];
  for (const p of products) {
    if (p.isDeleted === true) continue;
    const wac = n(p.pricing?.costWAC ?? p.costPrice);
    const base = { productId: String(p.id), sku: s(p.sku, 80), name: s(p.name), unit: s(p.unit, 20), wac };
    if (s(p.bomCode, 40) && s(p.bomCode, 40) === row.code) { out.push({ ...base, score: 1, reason: "ผูกรหัสนี้ไว้แล้ว" }); continue; }
    const b = tokens(`${p.name || ""} ${p.sku || ""} ${p.model || ""} ${p.partNumber || ""}`);
    let inter = 0;
    for (const t of a) if (b.has(t)) inter++;
    let score = inter / Math.max(3, a.size);
    if (score <= 0) continue;
    if (sameUnit(row.unit, p.unit)) score += 0.1;
    const svc = String(p.itemType || "PRODUCT").toUpperCase() === "SERVICE";
    if (svc !== isServiceCategory(row.category)) score -= 0.2;
    if (score >= 0.3) out.push({ ...base, score: Math.round(Math.min(0.99, score) * 100) / 100, reason: `คำตรงกัน ${inter} คำ${sameUnit(row.unit, p.unit) ? " · หน่วยเดียวกัน" : ""}` });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, limit);
}

/** ราคากลางต่อหน่วยหลักของสินค้า: ราคาต่อหน่วยในชีต × จำนวนหน่วยนั้นใน 1 หน่วยหลัก (เช่น 12.46/ม. × 305 ม./กล่อง) */
export const refCostPerBase = (cost: number, per: number) => Math.round(n(cost) * (n(per) > 0 ? n(per) : 1) * 10000) / 10000;

/**
 * ราคากลางขยับตามราคาซื้อจริง (หลังรับสินค้า): ซื้อแพงกว่าราคากลาง → ราคากลางใหม่ = ราคาซื้อ × (1 + เผื่อ)
 * ขยับขึ้นอย่างเดียว (ซื้อถูกลงไม่ลดราคากลางเอง — ให้คนตัดสินใจ) · ไม่มีราคากลาง/ปิดอยู่ = null
 */
export function followRefCost(refCost: number, buyCost: number, s: { refFollow?: string; refFollowPct?: number }): number | null {
  if (s.refFollow === "ปิด" || !(n(refCost) > 0) || !(n(buyCost) > n(refCost))) return null;
  const next = Math.round(n(buyCost) * (1 + Math.max(0, n(s.refFollowPct))) * 100) / 100;
  return next > n(refCost) ? next : null;
}

// ---------------------------------------------------------------------------
// สินค้าหลายหน่วย (unitPricing): สต็อก/ต้นทุนเฉลี่ยนับเป็นหน่วยเล็กสุด
//  refCost ÷ refCostPer = ราคาต่อ 1 refCostUnit เสมอ ไม่ว่าสินค้าจะเปลี่ยนหน่วยทีหลังหรือไม่ จึงแปลงเข้าสายหน่วยได้โดยไม่ต้องแก้ข้อมูลเดิม
// ---------------------------------------------------------------------------
/** ขั้นของหน่วยในสายหน่วยของสินค้า (ม. = เมตร) */
export const unitLevel = (p: any, unit: unknown): UnitLevel | null => productUnitChain(p).find((l) => sameUnit(l.unit, s(unit))) || null;
const refUnitOf = (p: any) => s(p?.refCostUnit) || s(p?.unit) || productBaseUnit(p);

/**
 * refCost 1 หน่วย = กี่หน่วยสต็อกของสินค้า (หน่วยเดียว = 1 · สายขดละ 305 ม. ที่นับเป็นเมตร = 305)
 * หน่วยราคากลางไม่อยู่ในสายหน่วย = null (เทียบไม่ได้ ห้ามเดา)
 */
export function refCostStockUnits(p: any): number | null {
  if (!unitsEnabled(p)) return 1;
  const l = unitLevel(p, refUnitOf(p));
  return l ? Number((l.rateToBase * (n(p.refCostPer) > 0 ? n(p.refCostPer) : 1)).toPrecision(12)) : null;
}

/** หน่วยที่ refCost คิดอยู่ (แสดงข้างราคา): หน่วยสินค้า หรือขั้นในสายหน่วยที่ตรงกับ refCostPer */
export function refCostUnitLabel(p: any): string {
  if (!unitsEnabled(p)) return s(p?.unit);
  const per = n(p.refCostPer) > 0 ? n(p.refCostPer) : 1, k = refCostStockUnits(p);
  const l = k === null ? null : productUnitChain(p).find((x) => Math.abs(x.rateToBase - k) < 1e-9);
  return l?.unit || (per === 1 ? refUnitOf(p) : `${per} ${refUnitOf(p)}`);
}

/** ต้นทุนวัสดุ 1 หน่วยที่ระบุในสูตร (สินค้าหลายหน่วย: ต้นทุนต่อหน่วยเล็กสุด × อัตรา) */
export const materialUnitCost = (p: any, unit?: string) => bomUnitCost(p).cost * (unitCostFactor(p, unit) ?? 1);

/**
 * จำนวนหน่วยราคากลางใน 1 หน่วยหลักของสินค้า (เช่น สายผูกกับกล่อง 305 ม. = 305) · หน่วยเดียวกัน = 1
 * สินค้าหลายหน่วย: ต่อ 1 หน่วยเล็กสุด จึงน้อยกว่า 1 ได้ (ราคากลางต่อกล่อง สต็อกเป็นเมตร = 1/305)
 * สูตร BOM นับจำนวนเป็นหน่วยราคากลาง (ม.) ส่วนสต็อก/สูตรงานบริการ/ใบขอซื้อ นับเป็นหน่วยหลักของสินค้า (กล่อง)
 */
export function refPerOf(p: any): number {
  if (unitsEnabled(p)) { const l = unitLevel(p, refUnitOf(p)); return l ? 1 / l.rateToBase : 1; }
  const per = n(p?.refCostPer);
  return per > 1 && s(p?.refCostUnit) && !sameUnit(p.refCostUnit, p.unit) ? per : 1;
}

/** ต้นทุนต่อหน่วยราคากลาง (หน่วยที่สูตร BOM ใช้) — refCost เก็บต่อหน่วยหลัก จึงหารด้วยจำนวนต่อหน่วย */
export function bomRefUnitCost(p: any): { cost: number; basis: "ref" | "wac" | "none"; status?: RefStatus; unit: string; per: number; baseUnit: string } {
  const c = bomUnitCost(p), per = refPerOf(p);
  if (unitsEnabled(p)) {
    const l = unitLevel(p, refUnitOf(p)), baseUnit = productBaseUnit(p);
    if (l) return { ...c, cost: Math.round(c.cost * l.rateToBase * 10000) / 10000, unit: l.unit, per, baseUnit };
    // หน่วยในชีตไม่อยู่ในสายหน่วย: สูตรยังนับตามหน่วยในชีต ใช้ราคาในชีตตรง ๆ
    const ref = n(p.refCost) / (n(p.refCostPer) > 0 ? n(p.refCostPer) : 1);
    return ref > 0 ? { cost: Math.round(ref * 10000) / 10000, basis: "ref", status: (p.refCostStatus || "") as RefStatus, unit: refUnitOf(p), per: 1, baseUnit } : { ...c, unit: baseUnit, per: 1, baseUnit };
  }
  return { ...c, cost: per > 1 ? Math.round((c.cost / per) * 10000) / 10000 : c.cost, unit: per > 1 ? s(p.refCostUnit) : s(p?.unit), per, baseUnit: s(p?.unit) };
}

/** ต้นทุนต่อหน่วยหลักของสินค้า (สินค้าหลายหน่วย = ต่อหน่วยเล็กสุด): ราคากลาง (ถ้ามี) ไม่งั้นต้นทุนเฉลี่ยจริง (สูตรงานบริการ/เอกสาร — ไม่ใช่ตัวคำนวณ BOM ใช้ bomRefUnitCost) */
export function bomUnitCost(p: any): { cost: number; basis: "ref" | "wac" | "none"; status?: RefStatus } {
  const k = refCostStockUnits(p);
  if (p && Number(p.refCost) > 0 && k) return { cost: k === 1 ? Number(p.refCost) : Math.round((Number(p.refCost) / k) * 1e6) / 1e6, basis: "ref", status: (p.refCostStatus || "") as RefStatus };
  const wac = n(p?.pricing?.costWAC ?? p?.costPrice ?? p?.cost);
  return wac > 0 ? { cost: wac, basis: "wac" } : { cost: 0, basis: "none" };
}

// ---------------------------------------------------------------------------
// งานบริการ LAN 3 รูปแบบ — สูตร BOM อยู่ที่ lib/bom.ts (lanBomSpec)
// ---------------------------------------------------------------------------
export const LAN_VARIANTS = [
  { key: "PB", bomCode: "SVC-LAN-PB", name: "เดินสาย LAN CAT6 แบบ Patch + Box", desc: "ต้นทางเข้า Patch Panel ปลายทางติดตั้งกล่อง + Modular Jack + Face Plate", col: 0 },
  { key: "PLUG2", bomCode: "SVC-LAN-2PLUG", name: "เดินสาย LAN CAT6 แบบเข้าหัวตัวผู้ 2 ฝั่ง", desc: "เข้าหัว RJ45 ตัวผู้ทั้ง 2 ปลาย", col: 1 },
  { key: "PPLUG", bomCode: "SVC-LAN-PPLUG", name: "เดินสาย LAN CAT6 แบบ Patch + ตัวผู้", desc: "ต้นทางเข้า Patch Panel ปลายทางเข้าหัว RJ45 ตัวผู้", col: 2 },
] as const;
