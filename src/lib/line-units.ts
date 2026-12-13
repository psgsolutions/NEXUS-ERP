/**
 * หน่วยในบรรทัดเอกสารขาย (ใบเสนอราคา ใบสั่งขาย): หน่วยที่เลือกได้ และราคา/ต้นทุนของหน่วยที่เลือก
 * หน้าจอเรียกจากที่นี่ ห้ามคูณหารราคาเอง · ตัวแปลงหน่วยที่บันทึกจริง server คิดเองด้วย applyUnitFactors()
 */
import { roundBaht } from "@/lib/money";
import { productBaseUnit, productUnitChain, rateOf, unitPrice, unitsEnabled } from "@/lib/product-units";

type ProductLike = Record<string, any> | null | undefined;

export interface SaleLineUnit {
  unit: string;
  /** ราคาขายก่อน VAT ต่อหน่วยที่เลือก (บาท) · 0 = ยังไม่ได้ตั้งราคา ให้ผู้ใช้กรอก */
  price: number;
  /** ต้นทุนเฉลี่ยจริงต่อหน่วยที่เลือก (บาท) ไม่ใช่ต้นทุนปัดขึ้นในตารางหน่วย */
  cost: number;
  costPrice: number;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** หน่วยที่เลือกได้ เรียงใหญ่ไปเล็ก · [] = สินค้าไม่ได้เปิดหลายหน่วย (ใช้ช่องพิมพ์หน่วยแบบเดิม) */
export function lineUnitOptions(product: ProductLike): string[] {
  return unitsEnabled(product) ? productUnitChain(product).map((l) => l.unit).reverse() : [];
}

/**
 * ราคาและต้นทุนเมื่อเลือกหน่วยในบรรทัดขาย · null = ไม่ได้เปิดหลายหน่วย หรือหน่วยไม่อยู่ในสาย (ห้ามเดา)
 * รับข้อมูลสินค้าตัวเต็มจาก useProducts() (ต้องมี unitPricing, conversions, pricing)
 */
export function saleLineForUnit(product: ProductLike, unit: string): SaleLineUnit | null {
  if (!product || !unitsEnabled(product)) return null;
  const chain = productUnitChain(product), name = String(unit ?? "").trim(), rate = rateOf(name, chain);
  if (!rate) return null;
  const base = productBaseUnit(product);
  // ตารางหน่วยยังไม่มีราคา: หน่วยเล็กสุดใช้ราคาขายปลีกของสินค้า หน่วยอื่นให้ผู้ใช้กรอก
  const price = unitPrice(chain, product.unitPricing, name) ?? (name === base ? num(product.pricing?.pricePOS ?? product.unitPrice) : 0);
  const baseCost = num(product.pricing?.costWAC ?? product.costPrice);
  const cost = rate === 1 ? baseCost : roundBaht(baseCost * rate);
  return { unit: name, price, cost, costPrice: cost };
}
