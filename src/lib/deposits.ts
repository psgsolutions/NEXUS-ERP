import { fromSatang, roundBaht, splitVatInclusiveSatang, toSatang, vatOnBaseSatang, percentOfSatang } from "./money";

/**
 * เงินมัดจำจากลูกค้า (ใบรับเงินมัดจำ/ใบกำกับภาษี) และการหักมัดจำตอนออกใบกำกับภาษีใบสุดท้าย
 *
 * หลักภาษี: ได้รับเงินก่อนส่งมอบ = ความรับผิดในการเสียภาษีเกิดเมื่อได้รับเงิน (ม.78)
 *  - ตอนรับมัดจำ: Dr เงินสด/ธนาคาร, Dr ภาษีถูกหัก 1154-00 / Cr เงินรับล่วงหน้า 2151-00 (ก่อน VAT), Cr ภาษีขาย 2121-00
 *  - ตอนออกใบกำกับภาษีเต็มจำนวน: หักมัดจำ → ภาษีขายของใบนี้ = VAT ทั้งใบ − VAT ที่ออกไปกับมัดจำแล้ว
 *      Dr ลูกหนี้ (ยอดรวม − มัดจำรวม VAT), Dr 2151-00 (มัดจำก่อน VAT) / Cr รายได้ (ทั้งใบ), Cr 2121-00 (VAT ส่วนที่เหลือ)
 *
 * ไฟล์นี้ไม่แตะฐานข้อมูล คิดเป็นสตางค์ทั้งหมด
 */

export type SoVatType = "Exclude VAT" | "Include VAT" | "Non-VAT";

export interface DocAmounts {
  vatType: SoVatType;
  subTotal: number;
  vatAmount: number;
  grandTotal: number;
}

/** ยอดใบสั่งขายสำหรับออกใบกำกับภาษี (ใช้ยอดที่บันทึกไว้ก่อน กันคิด VAT ซ้ำ) */
export function salesOrderTotals(so: any, vatRate: number): DocAmounts {
  const raw = String(so?.vatType || so?.taxMode || "Exclude VAT");
  const vatType: SoVatType = raw === "Inclusive" || raw === "Include VAT" ? "Include VAT" : raw === "Non-VAT" ? "Non-VAT" : "Exclude VAT";
  // ฐาน: แยกภาษี = ยอดก่อน VAT, รวมภาษี/ไม่มีภาษี = ยอดสุทธิ
  const base = vatType === "Exclude VAT"
    ? Number(so?.subTotal ?? so?.netTotal ?? so?.totalAmount ?? so?.totalRevenue ?? 0)
    : Number(so?.grandTotal ?? so?.totalAmount ?? so?.netTotal ?? so?.totalRevenue ?? 0);
  const s = toSatang(roundBaht(base));
  if (vatType === "Include VAT") {
    const { base: b, vat } = splitVatInclusiveSatang(s, vatRate);
    return { vatType, subTotal: fromSatang(b), vatAmount: fromSatang(vat), grandTotal: fromSatang(s) };
  }
  if (vatType === "Exclude VAT") {
    const vat = vatOnBaseSatang(s, vatRate);
    return { vatType, subTotal: fromSatang(s), vatAmount: fromSatang(vat), grandTotal: fromSatang(s + vat) };
  }
  return { vatType, subTotal: fromSatang(s), vatAmount: 0, grandTotal: fromSatang(s) };
}

export interface DepositAmounts {
  gross: number; // ยอดรับรวม VAT (ก่อนหัก ณ ที่จ่าย)
  base: number;  // ก่อน VAT → 2151-00
  vat: number;   // ภาษีขาย
  wht: number;   // ลูกค้าหัก ณ ที่จ่าย (จากฐานก่อน VAT)
  cash: number;  // เงินที่ได้รับจริง = gross − wht
}

/**
 * แยกยอดมัดจำที่ลูกค้าจ่าย (รวม VAT) เป็นฐาน + VAT ตามประเภทภาษีของใบสั่งขาย
 * ใบสั่งขายไม่มี VAT → ไม่มีภาษีขาย
 */
export function depositAmounts(grossBaht: unknown, vatType: SoVatType, vatRate: number, whtRate = 0): DepositAmounts {
  const g = toSatang(grossBaht);
  const { base, vat } = vatType === "Non-VAT" ? { base: g, vat: 0 } : splitVatInclusiveSatang(g, vatRate);
  const wht = whtRate > 0 ? percentOfSatang(base, whtRate) : 0;
  return { gross: fromSatang(g), base: fromSatang(base), vat: fromSatang(vat), wht: fromSatang(wht), cash: fromSatang(g - wht) };
}

export interface DepositUse {
  receiptNo: string;
  gross: number;
  base: number;
  vat: number;
  wht: number;
}

/** มัดจำที่ยังไม่ถูกหัก (ไม่ยกเลิก ไม่ลบ ยังไม่ผูกกับใบกำกับภาษี) ของใบสั่งขาย จากเอกสารใน receipts */
export function openDeposits(receipts: { id: string; data: any }[]): DepositUse[] {
  return receipts
    .filter(({ data: r }) => r && r.docKind === "deposit" && r.isDeleted !== true && r.isSample !== true
      && String(r.status || "").toLowerCase() !== "cancelled" && !r.appliedInvoiceNo)
    .map(({ id, data: r }) => ({
      receiptNo: String(r.receiptNo || id),
      gross: roundBaht(r.depositGross ?? r.amount),
      base: roundBaht(r.taxBase ?? r.depositBase ?? r.amount),
      vat: roundBaht(r.vatAmount),
      wht: roundBaht(r.totalWht),
    }))
    .sort((a, b) => a.receiptNo.localeCompare(b.receiptNo));
}

export interface DepositDeduction {
  receiptNos: string[];
  gross: number;
  base: number;
  vat: number;
  wht: number;
}

export function sumDeposits(list: DepositUse[]): DepositDeduction {
  const sum = (k: "gross" | "base" | "vat" | "wht") => fromSatang(list.reduce((s, d) => s + toSatang(d[k]), 0));
  return { receiptNos: list.map((d) => d.receiptNo), gross: sum("gross"), base: sum("base"), vat: sum("vat"), wht: sum("wht") };
}

/** ยอดมัดจำที่ยังรับเพิ่มได้ = ยอดรวมใบสั่งขาย − มัดจำที่รับแล้ว (ไม่ติดลบ) */
export function depositRoom(grandTotal: number, received: DepositUse[]): number {
  return fromSatang(Math.max(0, toSatang(grandTotal) - received.reduce((s, d) => s + toSatang(d.gross), 0)));
}

/**
 * ตรวจว่าหักมัดจำในใบกำกับภาษีได้: มัดจำต้องไม่เกินยอดของใบในแต่ละส่วน
 * คืนข้อความผิดพลาด (ภาษาไทย) หรือ null
 */
export function deductionProblem(doc: DocAmounts, d: DepositDeduction): string | null {
  if (toSatang(d.gross) > toSatang(doc.grandTotal)) return "เงินมัดจำมากกว่ายอดรวมของใบกำกับภาษี";
  if (toSatang(d.base) > toSatang(doc.subTotal)) return "เงินมัดจำก่อน VAT มากกว่ายอดก่อน VAT ของใบกำกับภาษี";
  if (toSatang(d.vat) > toSatang(doc.vatAmount)) return "ภาษีขายของเงินมัดจำมากกว่าภาษีขายของใบกำกับภาษี (ประเภทภาษีของใบสั่งขายเปลี่ยนหลังรับมัดจำ)";
  return null;
}

export interface InvoiceAfterDeposit {
  paidAmount: number;   // มัดจำรวม VAT ที่หักแล้ว
  balance: number;      // ยอดค้าง = ยอดรวม − มัดจำ
  whtAmount: number;    // หัก ณ ที่จ่ายที่ยังเหลือ (ส่วนที่หักไปตอนรับมัดจำแล้วไม่หักซ้ำ)
  netPayable: number;   // ยอดที่ลูกค้าต้องจ่าย = ยอดค้าง − หัก ณ ที่จ่ายที่เหลือ
  arDebit: number;      // Dr ลูกหนี้ 1131-00
  depositDebit: number; // Dr เงินรับล่วงหน้า 2151-00
  vatCredit: number;    // Cr ภาษีขาย 2121-00 (เฉพาะส่วนที่ยังไม่ได้ออกกับมัดจำ)
  total: number;        // ยอดรวมเดบิต = เครดิต
  paymentStatus: "unpaid" | "partial" | "paid";
}

/**
 * ยอดใบกำกับภาษีหลังหักมัดจำ และยอดลงบัญชี (เดบิต = เครดิต)
 *  Dr 1131-00 (ยอดรวม − มัดจำรวม VAT) + Dr 2151-00 (มัดจำก่อน VAT)
 *  = Cr รายได้ (ฐานทั้งใบ) + Cr 2121-00 (VAT ทั้งใบ − VAT ของมัดจำ)
 */
export function invoiceAfterDeposit(doc: DocAmounts, d: DepositDeduction, whtFull: number): InvoiceAfterDeposit {
  const grand = toSatang(doc.grandTotal), dg = toSatang(d.gross), db = toSatang(d.base), dv = toSatang(d.vat);
  const balance = grand - dg;
  const wht = Math.max(0, Math.min(toSatang(whtFull) - toSatang(d.wht), balance));
  const vatCredit = toSatang(doc.vatAmount) - dv;
  return {
    paidAmount: fromSatang(dg),
    balance: fromSatang(balance),
    whtAmount: fromSatang(wht),
    netPayable: fromSatang(balance - wht),
    arDebit: fromSatang(balance),
    depositDebit: fromSatang(db),
    vatCredit: fromSatang(vatCredit),
    total: fromSatang(toSatang(doc.subTotal) + vatCredit),
    paymentStatus: dg <= 0 ? "unpaid" : balance <= 0 ? "paid" : "partial",
  };
}
