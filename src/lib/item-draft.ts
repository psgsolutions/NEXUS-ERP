/**
 * ตรรกะของตารางรายการสินค้า: แถวร่าง (ยังไม่อยู่ในเอกสาร) และช่องตัวเลขขณะพิมพ์
 */

/** แถวร่างจะเข้าเอกสารเมื่อมีสินค้า ชื่อ หรือรหัสแล้วเท่านั้น (จำนวน/ราคาอย่างเดียวไม่นับ) */
export function hasLineContent(item: { productId?: unknown; name?: unknown; sku?: unknown }): boolean {
  return !!item.productId || !!String(item.name ?? "").trim() || !!String(item.sku ?? "").trim();
}

/** ตัดอักขระที่ไม่ใช่ตัวเลขออก เหลือจุดทศนิยมได้จุดเดียว (ไม่รับค่าติดลบ) */
export function cleanNumberText(text: string): string {
  const [head, ...rest] = text.replace(/[^\d.]/g, "").split(".");
  return rest.length ? `${head}.${rest.join("")}` : head;
}

/** ค่าที่ใช้ได้จากข้อความที่พิมพ์ — null = ว่างหรือต่ำกว่าค่าต่ำสุด (ยังไม่ส่งค่า) */
export function parseNumberText(text: string, min = 0): number | null {
  if (!/\d/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= min ? n : null;
}

export type NumberBlurResult =
  | { action: "keep" }
  | { action: "set"; value: number | null }
  | { action: "revert"; value: number };

/**
 * ผลตอนออกจากช่องตัวเลข
 * - ค่าใช้ได้: เก็บไว้ (เกินค่าสูงสุด = ตัดลงเป็นค่าสูงสุด)
 * - ว่าง: ช่องที่ว่างได้ (nullable) = ว่าง (null) · ช่องอื่น = คืนค่าเดิมตอนเข้าโฟกัส
 * - ต่ำกว่าค่าต่ำสุด: คืนค่าเดิม (ถ้าค่าเดิมว่างและช่องว่างได้ = ว่างเหมือนเดิม)
 */
export function resolveNumberBlur(
  text: string,
  opts: { original: number | null; min?: number; max?: number; nullable?: boolean },
): NumberBlurResult {
  const { original, min = 0, max, nullable = false } = opts;
  const parsed = parseNumberText(text, min);
  if (parsed === null) {
    if (nullable && (!/\d/.test(text) || original === null)) return { action: "set", value: null };
    return { action: "revert", value: original ?? 0 };
  }
  if (max !== undefined && parsed > max) return { action: "set", value: max };
  return { action: "keep" };
}
