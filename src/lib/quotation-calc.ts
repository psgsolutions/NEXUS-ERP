/**
 * สูตรยอดใบเสนอราคาชุดเดียว ใช้ร่วมกันทุกที่: หน้าสร้าง หน้าแก้ ตารางรายการ และ server (quotation.server.ts)
 * หน้าจอห้ามคิดส่วนลด ยอดบรรทัด VAT หรือหัก ณ ที่จ่ายเอง ให้เรียกฟังก์ชันในไฟล์นี้ (AGENTS.md ข้อ A14)
 * ไฟล์นี้ไม่แตะฐานข้อมูล ใช้ได้ทั้งฝั่งหน้าจอและ server
 */
import { calculateERPDocument, type CalcResult, type LineItem, type VatTypeV3 } from "@/lib/erp-logic";
import { DEFAULT_VAT_RATE, fromSatang, percentOfSatang, toSatang } from "@/lib/money";

export type DiscountType = "PERCENT" | "AMOUNT";

/** ค่าเริ่มต้นของส่วนลดท้ายบิล: ใช้ค่าเดียวกันทั้งหน้าสร้าง หน้าแก้ และ server (เอกสารเก่าที่ไม่มีค่า = จำนวนเงิน) */
export const QUOTATION_DOC_DISCOUNT_DEFAULT: DiscountType = "AMOUNT";
/** ค่าเริ่มต้นของส่วนลดรายบรรทัดเมื่อเพิ่มบรรทัดใหม่ */
export const QUOTATION_LINE_DISCOUNT_DEFAULT: DiscountType = "PERCENT";

/** อ่านประเภทส่วนลดท้ายบิลจากเอกสาร ค่าอื่นหรือว่าง = ค่าเริ่มต้น */
export function docDiscountTypeOf(v: unknown): DiscountType {
  return v === "PERCENT" || v === "AMOUNT" ? v : QUOTATION_DOC_DISCOUNT_DEFAULT;
}

/** อ่านประเภทภาษีของเอกสาร (ค่าเก่า NONE/EXEMPT = ไม่มี VAT ค่าอื่น = แยก VAT) */
export function quotationVatType(taxType: unknown): VatTypeV3 {
  const tax = String(taxType || "EXCLUSIVE").toUpperCase();
  const known = (["INCLUSIVE", "INCLUSIVE_AUTO", "EXCLUSIVE", "NON_VAT"] as const).find((v) => v === tax);
  return known || (tax === "NONE" || tax === "EXEMPT" ? "NON_VAT" : "EXCLUSIVE");
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** บรรทัดจากหน้าจอ (price/cost) หรือจากฐานข้อมูล (unitPrice/costPrice) */
export interface QuotationLineInput {
  qty?: unknown;
  price?: unknown;
  unitPrice?: unknown;
  cost?: unknown;
  costPrice?: unknown;
  whtRate?: unknown;
  itemType?: string;
  isGroupHeader?: boolean;
  discountType?: unknown;
  discountValue?: unknown;
}

const isHeaderLine = (l: QuotationLineInput) => !!l.isGroupHeader || l.itemType === "GROUP_HEADER";
const priceOf = (l: QuotationLineInput) => n(l.price ?? l.unitPrice);
const lineDiscountTypeOf = (v: unknown): DiscountType | undefined => (v === "PERCENT" || v === "AMOUNT" ? v : undefined);

/**
 * ยอดของบรรทัดเดียว (บาท) สำหรับแสดงในตาราง: ก่อนส่วนลด ส่วนลด และยอดสุทธิ
 * คิดเป็นสตางค์แบบเดียวกับ calculateERPDocument · ส่วนลดไม่เกินยอดบรรทัด · หัวข้อกลุ่ม = 0
 */
export function quotationLineAmounts(l: QuotationLineInput): { gross: number; discount: number; net: number } {
  if (isHeaderLine(l)) return { gross: 0, discount: 0, net: 0 };
  const grossS = toSatang(priceOf(l) * n(l.qty));
  const type = lineDiscountTypeOf(l.discountType);
  const value = Math.max(0, n(l.discountValue));
  const discS = type === "PERCENT" ? percentOfSatang(grossS, value) : type === "AMOUNT" ? toSatang(value) : 0;
  const capped = Math.max(0, Math.min(grossS, discS));
  return { gross: fromSatang(grossS), discount: fromSatang(capped), net: fromSatang(grossS - capped) };
}

/** แปลงบรรทัดจากหน้าจอหรือฐานข้อมูลเป็นบรรทัดของเครื่องคิดเงิน (ใช้ discountType/discountValue เท่านั้น ไม่อ่าน discountString เก่า) */
export function toQuotationCalcLines(lines: QuotationLineInput[], opts: { ignoreLineWht?: boolean } = {}): LineItem[] {
  return lines.map((l, i) => {
    const price = priceOf(l);
    return {
      id: String(i),
      qty: n(l.qty),
      costPrice: n(l.cost ?? l.costPrice),
      projectPrice: price,
      retailPrice: price,
      // ไม่ระบุ (undefined) = ใช้อัตราของทั้งใบ
      whtRate: opts.ignoreLineWht ? 0 : l.whtRate === undefined ? undefined : n(l.whtRate),
      itemType: l.itemType as LineItem["itemType"],
      discountType: lineDiscountTypeOf(l.discountType),
      discountValue: n(l.discountValue),
      isGroupHeader: isHeaderLine(l),
    };
  });
}

export interface QuotationSummaryInput {
  lines: QuotationLineInput[];
  taxType: unknown;
  vatRate?: number;
  /** อัตราหัก ณ ที่จ่ายของบรรทัดที่ไม่ได้ระบุเอง */
  whtRate?: number;
  docDiscountType?: unknown;
  docDiscountValue?: unknown;
  ignoreLineWht?: boolean;
}

/** ยอดรวมทั้งใบ: ส่วนลดบรรทัด → ส่วนลดท้ายบิล → VAT → หัก ณ ที่จ่าย → ยอดชำระสุทธิ และ GP% */
export function quotationSummary(input: QuotationSummaryInput): CalcResult {
  return calculateERPDocument(
    toQuotationCalcLines(input.lines, { ignoreLineWht: input.ignoreLineWht }),
    quotationVatType(input.taxType),
    true,
    n(input.whtRate),
    input.vatRate ?? DEFAULT_VAT_RATE,
    docDiscountTypeOf(input.docDiscountType),
    Math.max(0, n(input.docDiscountValue)),
  );
}
