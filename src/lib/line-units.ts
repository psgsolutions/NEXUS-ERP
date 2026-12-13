/**
 * หน่วยในบรรทัดเอกสารขายและเอกสารซื้อ: หน่วยที่เลือกได้ และราคา/ต้นทุนของหน่วยที่เลือก
 * หน้าจอเรียกจากที่นี่ ห้ามคูณหารราคาเอง · ตัวแปลงหน่วยที่บันทึกจริง server คิดเองด้วย applyUnitFactors()
 */
import { productMainUnit } from "@/lib/main-unit-price";
import { roundBaht, vatOf } from "@/lib/money";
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

export interface PurchaseLineOptions {
  /** ผู้ขายที่เลือกในเอกสาร · ว่าง = ใช้ต้นทุนเฉลี่ย */
  supplierId?: string;
  /** อัตราแลกเปลี่ยนของเอกสาร (บาทต่อ 1 หน่วยเงิน) · เงินบาท = 1 */
  exchangeRate?: number;
  /** ส่งอัตรา VAT (settings.vatRate) เฉพาะเอกสารที่ราคารวม VAT · ไม่ส่ง = ราคาก่อน VAT */
  vatInclusiveRate?: number;
}

export interface PurchaseLineUnit {
  unit: string;
  /** ราคาซื้อต่อหน่วยที่เลือก ตามสกุลเงินและโหมด VAT ของเอกสาร · 0 = ยังไม่มีราคา ให้ผู้ใช้กรอก */
  price: number;
  /** ราคาที่ระบบเติม: ต่างจาก price ในบรรทัด = ผู้ใช้แก้เอง */
  autoPrice: number;
  /** SUPPLIER = ราคาล่าสุดของผู้ขายที่เลือก · AVERAGE = ต้นทุนเฉลี่ย · NONE = ไม่มีราคา */
  priceSource: "SUPPLIER" | "AVERAGE" | "NONE";
}

/**
 * ราคาซื้อเริ่มต้นของบรรทัดใบขอซื้อ/ใบสั่งซื้อ: ราคาล่าสุดของผู้ขายที่เลือก ไม่มีใช้ต้นทุนเฉลี่ย (ผู้ใช้ตัดสิน 2026-12-13)
 * ไม่ระบุหน่วย = หน่วยหลักที่ซื้อกับดีลเลอร์ · หน่วยไม่อยู่ในสาย = null (ห้ามเดา) · ห้ามใช้ listPrice เพราะเป็นราคาก่อนส่วนลด
 */
export function purchaseLineForUnit(product: ProductLike, unit?: string, opts: PurchaseLineOptions = {}): PurchaseLineUnit | null {
  if (!product) return null;
  const multi = unitsEnabled(product);
  const name = multi ? String(unit ?? "").trim() || productMainUnit(product).unit : String(product.unit || product.baseUnit || "").trim() || "ชิ้น";
  const rate = multi ? rateOf(name, productUnitChain(product)) : 1;
  if (!rate) return null;
  const list: any[] = Array.isArray(product.supplierConfig) ? product.supplierConfig : [];
  const fromSupplier = opts.supplierId ? num(list.find((c) => c?.supplierId === opts.supplierId)?.latestCost) : 0;
  const average = num(product.pricing?.costWAC ?? product.costPrice);
  const baseCost = fromSupplier > 0 ? fromSupplier : Math.max(0, average);
  const fx = num(opts.exchangeRate) > 0 ? num(opts.exchangeRate) : 1;
  const net = roundBaht((baseCost * rate) / fx);
  const price = opts.vatInclusiveRate === undefined ? net : roundBaht(net + vatOf(net, opts.vatInclusiveRate));
  return { unit: name, price, autoPrice: price, priceSource: !baseCost ? "NONE" : fromSupplier > 0 ? "SUPPLIER" : "AVERAGE" };
}

/**
 * คิดราคาบรรทัดเดิมใหม่เมื่อเปลี่ยนผู้ขาย สกุลเงิน หรือโหมด VAT โดยคงหน่วยเดิม
 * ไม่แตะบรรทัดที่ผู้ใช้แก้ราคาเอง (price ≠ autoPrice) หรือที่ระบบไม่ได้เติมราคา เช่น มาจากใบขอซื้อ
 */
export function repricePurchaseLine<T extends Record<string, any>>(line: T, product: ProductLike, opts: PurchaseLineOptions = {}): T {
  if (line.autoPrice === undefined || line.autoPrice === null || num(line.price) !== num(line.autoPrice)) return line;
  const next = purchaseLineForUnit(product, line.unit, opts);
  return next ? { ...line, price: next.price, autoPrice: next.autoPrice, priceSource: next.priceSource } : line;
}
