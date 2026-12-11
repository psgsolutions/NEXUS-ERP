import { getRecords } from "@/lib/master-store.server";
import { lineUnitFields } from "@/lib/product-units";

/**
 * ใส่ตัวแปลงหน่วย (uomConversionFactor, baseUom) ให้บรรทัดเอกสารจากข้อมูลสินค้า — ค่าที่หน้าจอส่งมาถูกทับเสมอ
 * unitKey: ฟิลด์ชื่อหน่วยของบรรทัด (ใบเสนอราคาใช้ uom, ใบสั่งขาย/ใบสั่งซื้อใช้ unit)
 */
export async function applyUnitFactors<T extends Record<string, any>>(companyId: string, lines: T[], unitKey: "uom" | "unit"): Promise<(T & { uomConversionFactor: number; baseUom: string })[]> {
  const ids = Array.from(new Set(lines.map((l) => String(l.productId || "")).filter(Boolean)));
  const products = ids.length ? await getRecords("products", companyId, ids) : new Map<string, Record<string, any>>();
  return lines.map((l) => {
    const p = l.productId ? products.get(String(l.productId)) : null;
    const { uomConversionFactor, baseUom } = lineUnitFields(p, String(l[unitKey] ?? ""));
    return { ...l, uomConversionFactor, baseUom };
  });
}
