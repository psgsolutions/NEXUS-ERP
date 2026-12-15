/**
 * แจ้งเตือนราคาทุนเปลี่ยน (ใช้ทั้ง server และหน้าจอ)
 * - รับสินค้าเข้าแล้วราคาล็อตใหม่ต่างจากต้นทุนเดิมเกินเกณฑ์ → หาใบเสนอราคา/โครงการที่ยังเปิดอยู่ที่ใช้สินค้านั้น
 * - เทียบต้นทุนในเอกสาร (คัดลอกไว้ตอนสร้าง) กับราคาซื้อล่าสุด แล้วแสดง GP เดิม/ใหม่
 */

import { unitCostFactor } from "@/lib/product-units";

/** ต่างเกินกี่ % จึงแจ้ง (ผู้ใช้เลือก 5% ทั้งขึ้นและลง — 10 พ.ย. 2569) */
export const PRICE_ALERT_THRESHOLD_PCT = 5;

/** ใบเสนอราคาที่ยังไม่ปิด (ยังแก้ราคา/ต่อรองได้) */
export const OPEN_QUOTATION_STATUSES = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT"];
/** โครงการที่ยังไม่จบ */
export const CLOSED_PROJECT_STATUSES = ["Completed", "Cancelled", "Rejected"];

export type PriceAlertDocType = "quotation" | "project";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** % การเปลี่ยนจาก before → after (before ≤ 0 = เทียบไม่ได้ คืน null) */
export function changePct(before: number, after: number): number | null {
  if (!(before > 0) || !Number.isFinite(after)) return null;
  return r2(((after - before) / before) * 100);
}

/** ต่างเกินเกณฑ์ทั้งขึ้นและลง */
export function isSignificant(before: number, after: number, threshold = PRICE_ALERT_THRESHOLD_PCT): boolean {
  const p = changePct(before, after);
  return p !== null && Math.abs(p) >= threshold;
}

/**
 * บรรทัดเอกสารเมื่อวัสดุ/สินค้า pid มีต้นทุนใหม่ matCost ต่อหน่วยเล็กสุด (null = บรรทัดนี้ไม่เกี่ยว หรือเทียบหน่วยไม่ได้)
 *  - สินค้าตัวนั้นเอง: ต้นทุน = matCost × ตัวคูณหน่วยของบรรทัด (เมตรละ 9.18 → ขด 305 ม. = 2,800)
 *  - งานบริการที่มีวัสดุนี้ในสูตร: ต้นทุน + จำนวนวัสดุต่อหน่วย × (ทุนใหม่ − ทุนวัสดุตอนเลือกลงเอกสาร)
 * product = สินค้า pid (ใช้สายหน่วย)
 */
export function repriceLine(line: any, pid: string, matCost: number, costKey: "costPrice" | "unitCost", product: Record<string, any> | null | undefined): any | null {
  if (!line || line.itemType === "GROUP_HEADER" || line.kind === "GROUP") return null;
  if (line.productId === pid) {
    const f = unitCostFactor(product, line.uom ?? line.unit);
    return f === null ? null : { ...line, [costKey]: r2(matCost * f) };
  }
  const mats: any[] = Array.isArray(line.recipe?.materials) ? line.recipe.materials : [];
  const m = mats.find((x) => x.productId === pid);
  if (!m || m.cost === undefined || m.cost === null) return null;
  const f = unitCostFactor(product, m.unit);
  if (f === null) return null;
  const next = matCost * f;
  const cost = r2(Math.max(0, (Number(line[costKey]) || 0) + (Number(m.qty) || 0) * (next - (Number(m.cost) || 0))));
  return { ...line, [costKey]: cost, recipe: { ...line.recipe, materials: mats.map((x) => (x.productId === pid ? { ...x, cost: r2(next) } : x)) } };
}

export interface CostLine { productId?: string | null; qty: number; cost: number; revenue: number; skip?: boolean }

/** GP% ของรายการ (revenue = ยอดขายสุทธิของบรรทัด) — ใช้ต้นทุนใหม่ของสินค้าที่ระบุใน override */
export function gpPercent(lines: CostLine[], override?: { productId: string; cost: number }, docDiscount = 0): number | null {
  const use = lines.filter((l) => !l.skip);
  const revenue = use.reduce((s, l) => s + l.revenue, 0) - docDiscount;
  if (!(revenue > 0)) return null;
  const cost = use.reduce((s, l) => s + l.qty * (override && l.productId === override.productId ? override.cost : l.cost), 0);
  return r2(((revenue - cost) / revenue) * 100);
}

/** ราคาขายใหม่ที่คงกำไรต่อหน่วย (markup) เดิม: price × newCost / oldCost ปัดขึ้นทีละ 1 บาท */
export function keepMarginPrice(price: number, oldCost: number, newCost: number): number {
  if (!(oldCost > 0) || !(price > 0)) return price;
  return Math.ceil((price * newCost) / oldCost);
}
