/**
 * หน่วยของสินค้า Able Link (ตรรกะล้วน ไม่แตะฐานข้อมูล · เทสต์ tests/unit/ablelink-units.test.ts)
 *
 * นโยบายผู้ใช้ 2026-12-18: นับสต็อกเป็นหน่วยหลัก (กล่อง/ขด) ส่วนที่แบ่งใช้หรือขายแล้วนับเป็นหน่วยย่อย เช่น "50 กล่อง 72 เมตร"
 * จึงสร้างสายแลนแบบกล่องเป็นสินค้าหลายหน่วยตั้งแต่แรก (หน่วยหลัก กล่อง · หน่วยย่อย เมตร)
 */
import { priceToBase, mainUnitFromChain } from "@/lib/main-unit-price";
import { productBaseUnit, resolveUnitChain, toBaseMovement, unitPrice, unitsEnabled } from "@/lib/product-units";

type Doc = Record<string, any>;

/** เว็บระบุ 100 ม. ในชื่อสินค้า */
const BOX_100M = new Set(["FUL-001", "FUL-005", "FUL-010"]);
/** เว็บไม่ระบุความยาว: ใช้กล่องมาตรฐาน 1,000 ฟุต = 305 ม. (ค่าสมมติ รอผู้ใช้ยืนยัน) */
export const ASSUMED_BOX_M = 305;

/** สะกดหน่วยให้ตรงกับที่ระบบใช้ */
export const normalizeUnit = (u: unknown) => {
  const s = String(u ?? "").trim();
  return /^(ม\.?|เมตร|m|meter)$/i.test(s) ? "เมตร" : s;
};

/** ความยาวต่อกล่องของสายแลน · ไม่ใช่สายแบบกล่อง = null */
export function boxMeters(v: Doc): { meters: number; assumed: boolean } | null {
  if (normalizeUnit(v.unit) !== "กล่อง" || !/cable/i.test(String(v.name || ""))) return null;
  return BOX_100M.has(v.supplierSku) ? { meters: 100, assumed: false } : { meters: ASSUMED_BOX_M, assumed: true };
}

/** ข้อมูลสร้างสินค้าสายแบบกล่อง: ราคาในไฟล์เป็นต่อกล่อง ฐานข้อมูลเก็บต่อเมตร (รูปแบบเดียวกับหน้าเพิ่มสินค้า) */
export function boxedCableData(v: Doc, meters: number): Doc {
  const conversions = [{ toUnit: "กล่อง", relativeRate: meters, relativeToUnit: "เมตร" }];
  const chain = resolveUnitChain("เมตร", conversions), main = mainUnitFromChain(chain, "กล่อง");
  const mainCost = v.cost > 0 ? v.cost : null, mainPrice = v.price > 0 ? v.price : null;
  const unitPricing = { mainUnit: "กล่อง", mainCost, mainPrice };
  const tier = mainPrice ? priceToBase(mainPrice, main) : 0;
  const retail = mainPrice ? unitPrice(chain, unitPricing, "เมตร") ?? 0 : 0;
  return {
    unit: "เมตร", baseUnit: "เมตร", packageUnit: "กล่อง", purchaseUnit: "กล่อง", conversionRate: meters, conversionFactor: meters,
    conversions, unitPricing,
    costPrice: mainCost ? toBaseMovement(1, mainCost, meters).unitCost : 0,
    unitPrice: retail, wholesalePrice: tier,
    pricing: { pricePOS: retail, priceProject: tier, priceWholesale: tier },
    inventoryControl: { reorderPoint: 0, minStock: 0, maxStock: 0, orderUnit: "เมตร" },
  };
}

/** เติมต้นทุน/ราคาให้สินค้าเดิมได้เฉพาะเมื่อหน่วยตรงกับไฟล์ · หลายหน่วยหรือหน่วยต่าง = ราคาคนละหน่วย ห้ามเติม */
export function canFillPrice(local: Doc, group: Doc, fileUnit: unknown): boolean {
  if (unitsEnabled(local)) return false;
  return normalizeUnit(local.unit || local.baseUnit || group.unit || productBaseUnit(group)) === normalizeUnit(fileUnit);
}
