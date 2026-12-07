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
