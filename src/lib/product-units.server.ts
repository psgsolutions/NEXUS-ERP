import { getRecords } from "@/lib/master-store.server";
import { lineUnitFields } from "@/lib/product-units";

const materialsOf = (l: Record<string, any>): any[] => (Array.isArray(l.recipe?.materials) ? l.recipe.materials : []);

/**
 * ใส่ตัวแปลงหน่วย (uomConversionFactor, baseUom) ให้บรรทัดเอกสารจากข้อมูลสินค้า — ค่าที่หน้าจอส่งมาถูกทับเสมอ
 * unitKey: ฟิลด์ชื่อหน่วยของบรรทัด (ใบเสนอราคาใช้ uom, ใบสั่งขาย/ใบสั่งซื้อใช้ unit)
 * วัสดุในสูตรงานบริการ (recipe.materials) ใส่ตัวแปลงด้วย — จอง/เบิกวัสดุเป็นหน่วยเล็กสุดเหมือนบรรทัดสินค้า
 */
export async function applyUnitFactors<T extends Record<string, any>>(companyId: string, lines: T[], unitKey: "uom" | "unit"): Promise<(T & { uomConversionFactor: number; baseUom: string })[]> {
  const ids = Array.from(new Set(lines.flatMap((l) => [l.productId, ...materialsOf(l).map((m) => m.productId)]).map((x) => String(x || "")).filter(Boolean)));
  const products = ids.length ? await getRecords("products", companyId, ids) : new Map<string, Record<string, any>>();
  return lines.map((l) => {
    const p = l.productId ? products.get(String(l.productId)) : null;
    const { uomConversionFactor, baseUom } = lineUnitFields(p, String(l[unitKey] ?? ""));
    const mats = materialsOf(l);
    const recipe = mats.length ? { recipe: { ...l.recipe, materials: mats.map((m) => {
      const { uomConversionFactor: _f, baseUom: _b, ...rest } = m; void _f; void _b;
      const f = lineUnitFields(products.get(String(m.productId || "")), String(m.unit || ""));
      return f.uomConversionFactor === 1 ? rest : { ...rest, ...f };
    }) } } : {};
    return { ...l, ...recipe, uomConversionFactor, baseUom };
  });
}
