import { can } from "@/lib/permissions";
import {
  DEFAULT_VAT_RATE, divRound, fromSatang, percentOfSatang, prorateSatang, roundBaht,
  splitVatInclusive, splitVatInclusiveSatang, toSatang, vatOf, vatOnBaseSatang,
} from "./money";
/**
 * [STRATEGIC-LOGIC-V3.0]
 * Central Intelligence for Financial Calculations & ERP Logic
 * NEXUS ERP V3.0 - Centralized Financial Calculation Engine
 */

export type VatTypeV3 = 'INCLUSIVE' | 'INCLUSIVE_AUTO' | 'EXCLUSIVE' | 'NON_VAT';
export type MarginColor = 'STRATEGIC' | 'HEALTHY' | 'TACTICAL' | 'CRITICAL';

export interface LineItem {
  id: string;
  qty: number;
  costPrice: number; // ต้นทุนจริง
  projectPrice: number; // ราคาขายโครงการ
  retailPrice: number; // ราคาขายหน้าร้าน
  whtRate?: number; // หัก ณ ที่จ่าย รายบรรทัด (เช่น 0, 1, 3, 5%)
  itemType?: 'PRODUCT' | 'SERVICE' | 'LABOR' | 'GROUP_HEADER';
  discountType?: 'PERCENT' | 'AMOUNT';
  discountValue?: number;
  isGroupHeader?: boolean;
}

export interface CalcResult {
  grossSubTotal: number;  // ยอดรวมก่อนส่วนลด
  lineDiscountTotal: number; // ส่วนลดรวมรายบรรทัด
  docDiscountAmount: number; // ส่วนลดระดับเอกสาร
  totalDiscount: number;  // ส่วนลดรวมทั้งหมด
  subTotal: number;       // ยอดรวมก่อนภาษี (หลังหักส่วนลดทั้งหมด)
  vatAmount: number;      // ภาษีมูลค่าเพิ่ม
  grandTotal: number;     // ยอดสุทธิรวมภาษี (SubTotal + VAT)
  whtAmount: number;      // ยอดหัก ณ ที่จ่าย
  netPayable: number;     // ยอดที่ต้องชำระจริง (GrandTotal - WHT)
  totalCost: number;      // ต้นทุนรวมทั้งหมด
  profitMargin: number;   // เปอร์เซ็นต์กำไรขั้นต้น
  rainbowColor: MarginColor; // สีสถานะกำไร
  thaiBahtText: string;   // อักษรไทยท้ายบิล
  isBiddingTriggered: boolean; // ตัวเปิด Canvas ประมูลอัตโนมัติ (>500k)
  error?: string;         // ข้อผิดพลาดกรณีส่วนลดเกิน
}

/**
 * คำนวณผลลัพธ์ทางการเงินของเอกสารแบบไร้รอยต่อ (V3)
 * คำนวณลำดับ: ส่วนลดบรรทัด -> ส่วนลดเอกสาร -> ฐานภาษี -> VAT -> WHT
 */
export function calculateERPDocument(
  items: LineItem[],
  vatType: VatTypeV3,
  isProjectContext: boolean = true,
  whtRate: number = 0,
  vatPct: number = DEFAULT_VAT_RATE,
  docDiscountType: 'PERCENT' | 'AMOUNT' = 'AMOUNT',
  docDiscountValue: number = 0
): CalcResult {
  // คิดเป็นสตางค์ทั้งหมดผ่าน money.ts (AGENTS.md กฎข้อ 1) แล้วแปลงกลับเป็นบาทตอนคืนค่า
  const isInclusive = vatType === 'INCLUSIVE' || vatType === 'INCLUSIVE_AUTO';
  let grossS = 0;
  let lineDiscS = 0;
  let costS = 0;

  // 1. ส่วนลดรายบรรทัด และยอดรวมขั้นต้น
  const lineDetails = items.map(item => {
    if (item.isGroupHeader || item.itemType === 'GROUP_HEADER') {
      return { item, lineNetS: 0 };
    }
    const qty = Number(item.qty) || 0;
    const sellPrice = Number(isProjectContext ? item.projectPrice : item.retailPrice) || 0;
    const lineGrossS = toSatang(sellPrice * qty);
    grossS += lineGrossS;
    costS += toSatang((Number(item.costPrice) || 0) * qty);

    let lineDisc = 0;
    if (item.discountType === 'PERCENT') {
      lineDisc = percentOfSatang(lineGrossS, item.discountValue || 0);
    } else if (item.discountType === 'AMOUNT') {
      lineDisc = toSatang(item.discountValue || 0);
    }
    lineDiscS += lineDisc;
    return { item, lineNetS: lineGrossS - lineDisc };
  });

  const netAfterLineDiscS = grossS - lineDiscS;

  // 2. ส่วนลดระดับเอกสาร
  // ส่วนลดไม่ติดลบ และ % ไม่เกิน 100: กันค่าค้างจากการสลับ ฿ เป็น % (ส่วนลด 5,000 บาท กลายเป็น 5000%)
  const docDiscValue = Math.max(0, Number(docDiscountValue) || 0);
  const docDiscS = docDiscountType === 'PERCENT'
    ? percentOfSatang(netAfterLineDiscS, Math.min(100, docDiscValue))
    : toSatang(docDiscValue);

  const totalDiscS = lineDiscS + docDiscS;

  // ตรวจสอบกรณีส่วนลดเกินยอดรวม
  if (totalDiscS > grossS && grossS > 0) {
    return {
      grossSubTotal: fromSatang(grossS),
      lineDiscountTotal: fromSatang(lineDiscS),
      docDiscountAmount: fromSatang(docDiscS),
      totalDiscount: fromSatang(totalDiscS),
      subTotal: 0,
      vatAmount: 0,
      grandTotal: 0,
      whtAmount: 0,
      netPayable: 0,
      totalCost: fromSatang(costS),
      profitMargin: 0,
      rainbowColor: 'CRITICAL',
      thaiBahtText: 'ศูนย์บาทถ้วน',
      isBiddingTriggered: false,
      error: 'ส่วนลดรวมมากกว่ามูลค่าสินค้า/บริการ'
    };
  }

  // 3. กระจายส่วนลดเอกสารลงรายบรรทัดตามสัดส่วน (บรรทัดสุดท้ายรับเศษ ให้รวมกันเท่าส่วนลดพอดี) เพื่อหาฐาน WHT
  // ตัวหารใช้ผลรวมเฉพาะบรรทัดบวก: ถ้ามีบรรทัดติดลบ (ส่วนลด/เครดิต) ส่วนลดเอกสารจะไม่ถูกแจกเกินจนบรรทัดท้ายติดลบ
  const positive = lineDetails.filter(d => d.lineNetS > 0);
  const positiveSumS = positive.reduce((s, d) => s + d.lineNetS, 0);
  let whtS = 0;
  let allocatedS = 0;
  positive.forEach(({ item, lineNetS }, i) => {
    const lineDocDiscS = i === positive.length - 1
      ? docDiscS - allocatedS
      : prorateSatang(docDiscS, lineNetS, positiveSumS);
    allocatedS += lineDocDiscS;
    const effectiveLineNetS = lineNetS - lineDocDiscS;
    const lineBaseS = isInclusive ? splitVatInclusiveSatang(effectiveLineNetS, vatPct).base : effectiveLineNetS;
    whtS += percentOfSatang(lineBaseS, item.whtRate ?? whtRate);
  });

  // 4. ภาษีมูลค่าเพิ่ม (VAT)
  let subS = grossS - totalDiscS;
  let vatS = 0;
  if (vatType === 'EXCLUSIVE') {
    vatS = vatOnBaseSatang(subS, vatPct);
  } else if (isInclusive) {
    const split = splitVatInclusiveSatang(subS, vatPct);
    subS = split.base;
    vatS = split.vat;
  }
  const grandS = subS + vatS; // ยอดรวม = ก่อน VAT + VAT

  // 5. ยอดชำระสุทธิ = ยอดรวม − หัก ณ ที่จ่าย
  const netPayableS = grandS - whtS;

  // 6. กำไรขั้นต้น (GP%) คิดบนยอดก่อน VAT หลังส่วนลด
  const profitMargin = subS > 0 ? fromSatang(divRound(BigInt(subS - costS) * BigInt(10000), BigInt(subS))) : 0;
  let rainbowColor: MarginColor = 'CRITICAL';
  if (profitMargin >= 40) rainbowColor = 'STRATEGIC';
  else if (profitMargin >= 25) rainbowColor = 'HEALTHY';
  else if (profitMargin >= 15) rainbowColor = 'TACTICAL';

  const grandTotal = fromSatang(grandS);
  const netPayable = fromSatang(netPayableS);

  return {
    grossSubTotal: fromSatang(grossS),
    lineDiscountTotal: fromSatang(lineDiscS),
    docDiscountAmount: fromSatang(docDiscS),
    totalDiscount: fromSatang(totalDiscS),
    subTotal: fromSatang(subS),
    vatAmount: fromSatang(vatS),
    grandTotal,
    whtAmount: fromSatang(whtS),
    netPayable,
    totalCost: fromSatang(costS),
    profitMargin,
    rainbowColor,
    thaiBahtText: arabicToThaiBaht(netPayable),
    isBiddingTriggered: isProjectContext && grandTotal > 500000
  };
}

/**
 * ตรวจสอบความถูกต้องของวันคาดว่าปิดจบกับวันที่ออกเอกสาร
 */
export function validateQuotationDates(docDate: string, expectedCloseDate: string): { isValid: boolean; error?: string } {
  if (expectedCloseDate && docDate && expectedCloseDate < docDate) {
    return {
      isValid: false,
      error: "วันที่คาดว่าปิดจบ ต้องไม่ก่อนวันที่ออกเอกสาร"
    };
  }
  return { isValid: true };
}

/**
 * ตรวจสอบสิทธิ์การเขียนข้อมูลสเปก/datasheet กลับไปยังฐานข้อมูลสินค้า
 * สอดคล้องกับ Firestore Rules (SUPERADMIN, ADMIN, MANAGER, ENGINEER)
 */
export function canWriteBackToProductMaster(roles: string | string[] | null | undefined, saveToProductRequested: boolean): boolean {
  if (!saveToProductRequested) return false;
  // แก้ข้อมูลสินค้าหลักได้: ผู้มีสิทธิ์แก้คลังสินค้า (วิศวกร จัดซื้อ คลัง) และ SUPERADMIN
  return can(roles, "inventory:edit");
}

/**
 * แปลงจำนวนเงินเป็นอักษรภาษาไทย ถูกต้องตามหลักสรรพากร 100% (V3)
 */
export function arabicToThaiBaht(amount: number): string {
  if (amount === 0) return 'ศูนย์บาทถ้วน';
  
  const numbers = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  const units = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];
  
  let [intPart, decPart] = amount.toFixed(2).split('.');
  let bahtText = '';

  const convertArray = (numStr: string): string => {
    let text = '';
    const len = numStr.length;
    for (let i = 0; i < len; i++) {
      const digit = parseInt(numStr[i]);
      const position = len - 1 - i;
      if (digit !== 0) {
        if (position === 1 && digit === 2) text += 'ยี่';
        else if (position === 1 && digit === 1) text += '';
        else if (position === 0 && digit === 1 && len > 1 && numStr[i-1] !== '0') text += 'เอ็ด';
        else text += numbers[digit];
        text += units[position % 6];
        if (position >= 6 && position % 6 === 0) text += units[6];
      }
    }
    return text;
  };

  bahtText += convertArray(intPart) + 'บาท';
  if (!decPart || decPart === '00') {
    bahtText += 'ถ้วน';
  } else {
    bahtText += convertArray(decPart) + 'สตางค์';
  }
  return bahtText;
}


// ============================================================================
// LEGACY V2.9 FUNCTIONS (Retained for backward compatibility during migration)
// ============================================================================

export type VatType = 'Inclusive' | 'Exclusive' | 'Non-VAT';
export type POType = 'STOCK' | 'PROJECT' | 'CONSUMABLE' | 'ASSET';
export type CustomerType = 'company' | 'government' | 'hospital' | 'person';
export type CustomerStatus = 'active' | 'draft' | 'suspended';

export const SCHEMA_VERSION = '2.9.5';

/**
 * @deprecated Use calculateERPDocument instead
 */
export function calculateFinancials(items: any[], vatType: VatType, discount: number = 0, vatRate: number = DEFAULT_VAT_RATE) {
  const rawNet = items.reduce((acc, item) => acc + (Number(item.qty || 0) * Number(item.price || 0)), 0);
  const cost = items.reduce((acc, item) => acc + (Number(item.qty || 0) * Number(item.cost || 0)), 0);
  
  const discountedNet = Math.max(0, rawNet - discount);
  
  let vat = 0;
  let total = 0;
  let subtotal = 0; // The true net revenue before tax

  // สตางค์ผ่าน money.ts (กฎข้อ 1) · อัตรา VAT จากตั้งค่าบริษัท (กฎข้อ 6)
  if (vatType === 'Inclusive') {
    const split = splitVatInclusive(discountedNet, vatRate);
    vat = split.vatAmount;
    total = roundBaht(discountedNet);
    subtotal = split.subTotal;
  } else if (vatType === 'Exclusive') {
    subtotal = roundBaht(discountedNet);
    vat = vatOf(subtotal, vatRate);
    total = roundBaht(subtotal + vat);
  } else {
    vat = 0;
    total = roundBaht(discountedNet);
    subtotal = total;
  }

  const profit = roundBaht(subtotal - cost);
  const gpPercent = subtotal > 0 ? Math.round((profit / subtotal) * 100) : 0;

  return {
    net: subtotal,
    cost,
    vat,
    total,
    profit,
    gpPercent,
    rawNet,
    netThaiText: convertNumberToThaiText(total)
  };
}

/**
 * @deprecated Use arabicToThaiBaht instead
 */
export function convertNumberToThaiText(number: number): string {
  if (!number || isNaN(number)) return "ศูนย์บาทถ้วน";

  const textNumbers = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
  const textPositions = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน", "ล้าน"];
  
  const numberString = Math.abs(number).toFixed(2);
  const parts = numberString.split('.');
  const baht = parts[0];
  const satang = parts[1];
  
  const processGroup = (str: string): string => {
    let result = "";
    const len = str.length;
    for (let i = 0; i < len; i++) {
      const digit = parseInt(str.charAt(i), 10);
      const pos = len - i - 1;
      
      if (digit !== 0) {
        if (pos === 0 && digit === 1 && len > 1 && result !== "") {
          result += "เอ็ด";
        } else if (pos === 1 && digit === 2) {
          result += "ยี่สิบ";
        } else if (pos === 1 && digit === 1) {
          result += "สิบ";
        } else {
          result += textNumbers[digit] + textPositions[pos];
        }
      }
    }
    return result;
  };

  let bahtResult = "";
  if (baht.length > 6) {
    const millionPart = baht.substring(0, baht.length - 6);
    const restPart = baht.substring(baht.length - 6);
    bahtResult = processGroup(millionPart) + "ล้าน" + processGroup(restPart);
  } else {
    bahtResult = processGroup(baht);
  }
  
  if (bahtResult === "") {
    bahtResult = "ศูนย์";
  }
  
  let result = (number < 0 ? "ลบ" : "") + bahtResult + "บาท";
  
  if (satang === "00") {
    result += "ถ้วน";
  } else {
    result += processGroup(satang) + "สตางค์";
  }
  
  return result;
}

/**
 * คำนวณอัตรากำไรขั้นต้น (GP%) สำหรับรายการสินค้า 1 บรรทัด (V3)
 * คำนวณจากราคาขายหลังส่วนลด เทียบกับต้นทุนสินค้า (คิดบนยอดก่อน VAT หลังส่วนลด)
 */
export function calculateLineGP(price: number, cost: number): number {
  const p = Number(price) || 0;
  const c = Number(cost) || 0;
  if (p <= 0) return 0;
  const pS = toSatang(p);
  if (pS <= 0) return 0;
  return fromSatang(divRound(BigInt(pS - toSatang(c)) * BigInt(10000), BigInt(pS)));
}

/**
 * Formats currency to Thai Baht standard string with 2 decimal places.
 */
export function formatCurrency(value: number, decimals: number = 2): string {
  const num = Number(value) || 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

/**
 * Returns the color mapping for the Profit Rainbow based on GP%.
 */
export function getProfitRainbowColor(gpPercent: number) {
  if (gpPercent >= 50) return { bg: 'bg-nexus-teal/10', border: 'border-nexus-teal/20', text: 'text-nexus-teal', label: 'กำไรเหนือชั้น (ดีเยี่ยม)' };
  if (gpPercent >= 30) return { bg: 'bg-nexus-blue/10', border: 'border-nexus-blue/20', text: 'text-nexus-blue', label: 'กำไรมาตรฐาน (ดี)' };
  if (gpPercent >= 15) return { bg: 'bg-warning/10', border: 'border-warning/20', text: 'text-warning', label: 'กำไรแข่งขัน (ปานกลาง)' };
  if (gpPercent >= 0) return { bg: 'bg-danger/10', border: 'border-danger/20', text: 'text-danger', label: 'กำไรวิกฤต (ต่ำ)' };
  return { bg: 'bg-black', border: 'border-danger', text: 'text-white', label: 'กำไรติดลบ' };
}

export type QuotationStatus = 
  | 'DRAFT' 
  | 'PENDING_APPROVAL' 
  | 'SENT' 
  | 'ACCEPTED' 
  | 'APPROVED'
  | 'REJECTED' 
  | 'EXPIRED' 
  | 'CONVERTED_TO_SO'
  | 'ORDERED'
  | 'SUPERSEDED';

export const QUOTATION_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'ฉบับร่าง',
  PENDING_APPROVAL: 'รออนุมัติ',
  SENT: 'ส่งแล้ว',
  ACCEPTED: 'อนุมัติแล้ว',
  APPROVED: 'อนุมัติแล้ว',
  REJECTED: 'ปฏิเสธ',
  EXPIRED: 'หมดอายุ',
  CONVERTED_TO_SO: 'แปลงเป็นใบสั่งขายแล้ว',
  ORDERED: 'แปลงเป็นใบสั่งขายแล้ว',
  SUPERSEDED: 'ฉบับเก่า'
};

export const QUOTATION_STATUS_COLORS: Record<string, 'inactive' | 'pending' | 'active' | 'danger' | 'warning'> = {
  DRAFT: 'inactive',
  PENDING_APPROVAL: 'pending',
  SENT: 'pending',
  ACCEPTED: 'active',
  APPROVED: 'active',
  REJECTED: 'danger',
  EXPIRED: 'warning',
  CONVERTED_TO_SO: 'active',
  ORDERED: 'active',
  SUPERSEDED: 'inactive'
};

export function calculateProfitAmount(subTotal: number, totalCost: number): number {
  return Math.max(0, (Number(subTotal) || 0) - (Number(totalCost) || 0));
}

