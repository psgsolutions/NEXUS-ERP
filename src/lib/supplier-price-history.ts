/**
 * ราคาเปรียบเทียบจากผู้จำหน่ายของสินค้า 1 ตัว: ราคาล่าสุดต่อผู้ขาย แปลงเป็นหน่วย สกุลเงิน และโหมด VAT ของบรรทัดที่ถาม
 * แหล่ง: ใบสั่งซื้อ (ราคาหลังส่วนลดบรรทัด) และราคาที่รับจริงล่าสุดของผู้ขาย (supplierConfig.latestCost) ใช้อันที่ใหม่กว่า
 * ห้ามใช้ listPrice เพราะเป็นราคาก่อนส่วนลด
 */
import { lineDiscount, normalizeVatMode } from "@/lib/doc-totals";
import { roundBaht, vatOf } from "@/lib/money";
import { productBaseUnit, productUnitChain, rateOf, unitsEnabled } from "@/lib/product-units";
import type { PurchaseLineOptions } from "@/lib/line-units";

type Doc = Record<string, any>;

export interface SupplierPriceRecord {
  supplierId: string;
  supplierName: string;
  /** ราคาต่อ 1 หน่วยที่ถาม (ตามสกุลเงินและโหมด VAT ที่ส่งมา) */
  price: number;
  unit: string;
  /** เลขใบสั่งซื้อหรือใบรับสินค้าที่มาของราคา */
  docNo: string;
  /** YYYY-MM-DD */
  date: string;
  isPrimary: boolean;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const VOID_STATUSES = ["CANCELLED", "REJECTED", "DRAFT"];
export const MAX_SUPPLIER_PRICES = 3;

/** ราคาก่อน VAT เป็นบาทต่อหน่วยเล็กสุดของบรรทัดใบสั่งซื้อ (ไม่ปัด) · null = หน่วยเทียบไม่ได้ ห้ามเดา */
export function poLineBaseCost(line: Doc, po: Doc, product: Doc, vatRate: number): number | null {
  const qty = num(line.qty);
  const net = qty > 0 ? num(line.price) - lineDiscount(line) / qty : 0;
  if (!(net > 0)) return null;
  let rate = 1;
  if (unitsEnabled(product)) {
    // ใบที่ออกก่อนเปิดหลายหน่วยเก็บตัวแปลงเป็น 1 ทั้งที่หน่วยเป็นขด จึงเชื่อตัวแปลงเฉพาะเมื่อหน่วยเล็กสุดตรงกัน
    rate = line.baseUom === productBaseUnit(product) && num(line.uomConversionFactor) > 0
      ? num(line.uomConversionFactor)
      : rateOf(String(line.unit ?? "").trim(), productUnitChain(product));
    if (!rate) return null;
  }
  const fx = num(po.exchangeRate) > 0 ? num(po.exchangeRate) : 1;
  const beforeVat = normalizeVatMode(po.vatType) === "inclusive" ? (net * 100) / (100 + vatRate) : net;
  return (beforeVat * fx) / rate;
}

export interface SupplierPriceQuery extends Omit<PurchaseLineOptions, "supplierId"> {
  /** หน่วยของบรรทัด · ใช้เฉพาะสินค้าหลายหน่วย */
  unit?: string;
  /** อัตรา VAT ของบริษัท ใช้ถอด VAT จากใบสั่งซื้อที่ราคารวม VAT */
  vatRate: number;
}

/** null = หน่วยที่ถามไม่อยู่ในสายหน่วยของสินค้า */
export function supplierPriceRecords(productId: string, product: Doc, purchaseOrders: Doc[], q: SupplierPriceQuery): SupplierPriceRecord[] | null {
  const multi = unitsEnabled(product);
  const unit = multi ? String(q.unit ?? "").trim() || productBaseUnit(product) : String(q.unit ?? "").trim() || productBaseUnit(product);
  const rate = multi ? rateOf(unit, productUnitChain(product)) : 1;
  if (!rate) return null;
  const fx = num(q.exchangeRate) > 0 ? num(q.exchangeRate) : 1;
  const toLine = (base: number) => {
    const net = roundBaht((base * rate) / fx);
    return q.vatInclusiveRate === undefined ? net : roundBaht(net + vatOf(net, q.vatInclusiveRate));
  };

  const best = new Map<string, SupplierPriceRecord>();
  const offer = (r: SupplierPriceRecord) => {
    const old = best.get(r.supplierId);
    if (!old) best.set(r.supplierId, r);
    else {
      const newer = r.date > old.date ? r : old;
      best.set(r.supplierId, { ...newer, supplierName: newer.supplierName || old.supplierName || r.supplierName, isPrimary: old.isPrimary || r.isPrimary });
    }
  };
  for (const po of purchaseOrders) {
    if (po.isDeleted || !po.supplierId || VOID_STATUSES.includes(String(po.status || "").toUpperCase())) continue;
    const line = (Array.isArray(po.items) ? po.items : []).find((l: Doc) => l?.productId === productId && num(l.price) > 0);
    const base = line ? poLineBaseCost(line, po, product, q.vatRate) : null;
    if (base === null) continue;
    offer({ supplierId: String(po.supplierId), supplierName: String(po.supplierName || ""), price: toLine(base), unit, docNo: String(po.poCode || ""), date: String(po.date || "").slice(0, 10), isPrimary: false });
  }
  for (const c of Array.isArray(product.supplierConfig) ? product.supplierConfig : []) {
    if (!c?.supplierId || !(num(c.latestCost) > 0)) continue;
    offer({ supplierId: String(c.supplierId), supplierName: String(c.supplierName || ""), price: toLine(num(c.latestCost)), unit, docNo: String(c.lastGrNo || c.quoteRef || ""), date: String(c.lastReceivedAt || c.quotedAt || "").slice(0, 10), isPrimary: !!c.isPrimary });
  }
  return [...best.values()].sort((a, b) => b.date.localeCompare(a.date) || Number(b.isPrimary) - Number(a.isPrimary)).slice(0, MAX_SUPPLIER_PRICES);
}
