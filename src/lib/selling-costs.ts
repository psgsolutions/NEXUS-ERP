/**
 * ค่าใช้จ่ายการขาย (ภายใน) ของใบเสนอราคา: ค่าคอมพนักงานขาย ค่านายหน้า ส่วนแบ่งพาร์ตเนอร์ เงินคืนลูกค้า
 * หน้าจอและ server ใช้ชุดเดียวกัน ไฟล์นี้ไม่แตะฐานข้อมูล · ไม่พิมพ์ในเอกสารลูกค้า เห็นเฉพาะผู้มีสิทธิ์ดูต้นทุน
 * นโยบาย: ผู้รับทุกรายต้องระบุตัวตนและมีเอกสารรองรับ ไม่มีประเภท "อื่น ๆ" และไม่รับเงินที่ให้พนักงานของลูกค้าหรือเจ้าหน้าที่รัฐ
 */
import { fromSatang, percentOfSatang, roundBaht, toSatang, whtOf } from "@/lib/money";
import { taxIdProblem } from "@/lib/party-identity";
import { quotationSummary, type QuotationLineInput } from "@/lib/quotation-calc";

export const SELLING_COST_TYPES = [
  { value: "STAFF_COMMISSION", label: "ค่าคอมพนักงานขาย", hint: "ผู้รับเป็นพนักงานในระบบ จ่ายรวมกับเงินเดือน" },
  { value: "BROKER_FEE", label: "ค่านายหน้า / ค่าแนะนำงาน", hint: "บุคคลหรือบริษัทภายนอก ต้องมีข้อตกลง และหัก ณ ที่จ่าย" },
  { value: "PARTNER_SHARE", label: "ส่วนแบ่งพาร์ตเนอร์", hint: "บริษัทที่ร่วมทำงาน ต้องมีข้อตกลงและใบแจ้งหนี้" },
  { value: "CUSTOMER_REBATE", label: "เงินคืนลูกค้า", hint: "คืนให้บริษัทลูกค้าในใบนี้เท่านั้น ออกเป็นใบลดหนี้" },
] as const;
export type SellingCostType = (typeof SELLING_COST_TYPES)[number]["value"];

export const SELLING_COST_BASES = [
  { value: "PCT_PROFIT", label: "% ของกำไรขั้นต้น" },
  { value: "PCT_REVENUE", label: "% ของยอดก่อน VAT" },
  { value: "AMOUNT", label: "จำนวนเงิน (บาท)" },
] as const;
export type SellingCostBasis = (typeof SELLING_COST_BASES)[number]["value"];

export type SellingCostStatus = "NONE" | "PENDING" | "APPROVED";
export const SELLING_COST_STATUS_LABEL: Record<SellingCostStatus, string> = { NONE: "ไม่มีรายการ", PENDING: "รอผู้บริหารอนุมัติ", APPROVED: "อนุมัติแล้ว" };

/** คำรับรองที่ผู้กรอกต้องติ๊กเมื่อจ่ายให้บุคคลภายนอก */
export const SELLING_COST_DECLARATION = "ยืนยันว่าผู้รับไม่ใช่พนักงานหรือผู้มีอำนาจของลูกค้า และไม่ใช่เจ้าหน้าที่รัฐหรือผู้รับแทน";

export interface SellingCostLine {
  id: string;
  type: SellingCostType | "";
  /** พนักงาน = uid · เงินคืนลูกค้า = รหัสลูกค้า (server ใส่เอง) · ภายนอก = ว่าง */
  payeeId: string;
  payeeName: string;
  payeeTaxId: string;
  basis: SellingCostBasis;
  value: number;
  whtRate: number;
  /** เลขที่สัญญา/ข้อตกลงที่รองรับ */
  agreementRef: string;
  note: string;
  /** ติ๊กคำรับรอง SELLING_COST_DECLARATION แล้ว */
  declared: boolean;
}

type Doc = Record<string, any>;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const nameKey = (v: unknown) => str(v).toLowerCase().replace(/^(นางสาว|นาง|นาย|คุณ|บริษัท)/, "").replace(/\s+/g, "");

export const isExternalPayee = (type: unknown) => type === "BROKER_FEE" || type === "PARTNER_SHARE";

/** บรรทัดใหม่พร้อมค่าเริ่มต้น: ค่าคอม = % ของกำไร · คนภายนอกหัก ณ ที่จ่าย 3% ถ้าบริษัทใช้อัตรานี้ */
export function newSellingCostLine(id: string, type: SellingCostType = "STAFF_COMMISSION", whtRates: readonly number[] = []): SellingCostLine {
  return {
    id, type, payeeId: "", payeeName: "", payeeTaxId: "", value: 0, agreementRef: "", note: "", declared: false,
    basis: type === "STAFF_COMMISSION" ? "PCT_PROFIT" : "AMOUNT",
    whtRate: isExternalPayee(type) && whtRates.includes(3) ? 3 : 0,
  };
}

export function normalizeSellingCosts(raw: unknown): SellingCostLine[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 30).map((l: Doc, i) => {
    const type = (SELLING_COST_TYPES.find((t) => t.value === l?.type)?.value ?? "") as SellingCostLine["type"];
    const external = isExternalPayee(type);
    return {
      id: str(l?.id, 60) || `sc-${i + 1}`,
      type,
      payeeId: external ? "" : str(l?.payeeId, 120),
      payeeName: str(l?.payeeName),
      payeeTaxId: type === "STAFF_COMMISSION" ? "" : digits(l?.payeeTaxId),
      basis: SELLING_COST_BASES.find((b) => b.value === l?.basis)?.value ?? "AMOUNT",
      value: num(l?.value),
      whtRate: external ? num(l?.whtRate) : 0,
      agreementRef: type === "STAFF_COMMISSION" ? "" : str(l?.agreementRef),
      note: str(l?.note, 500),
      declared: external && l?.declared === true,
    };
  });
}

/** ลูกค้าของใบเสนอราคา: ใช้เป็นผู้รับเงินคืน และกันใส่คนของลูกค้าเป็นนายหน้า */
export interface SellingCostCustomer { id?: string; name?: string; taxId?: string; contactNames?: string[] }

export function sellingCostCustomerOf(header: Doc | null | undefined): SellingCostCustomer {
  const s = header?.customerSnapshot && typeof header.customerSnapshot === "object" ? header.customerSnapshot : {};
  return {
    id: str(header?.customerId || s.customerId, 120),
    name: str(header?.customerName || s.name || s.customerName),
    taxId: digits(s.taxId || header?.customerTaxId),
    contactNames: [header?.contactPerson, header?.contactName, header?.attention, s.contactPerson, s.contactName].map((v) => str(v)).filter(Boolean),
  };
}

/** ข้อผิดพลาดต่อบรรทัด (key = id) · ว่าง = บันทึกได้ */
export function sellingCostErrors(lines: SellingCostLine[], customer: SellingCostCustomer = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of lines) {
    const error = lineError(l, customer);
    if (error) out[l.id] = error;
  }
  return out;
}

function lineError(l: SellingCostLine, customer: SellingCostCustomer): string | null {
  if (!l.type) return "กรุณาเลือกประเภท";
  if (!(l.value > 0)) return "กรุณากรอกจำนวนมากกว่า 0";
  if (l.basis !== "AMOUNT" && l.value > 100) return "เปอร์เซ็นต์ต้องไม่เกิน 100";
  if (l.whtRate < 0 || l.whtRate > 15) return "อัตราหัก ณ ที่จ่ายไม่ถูกต้อง";
  if (l.type === "STAFF_COMMISSION") return l.payeeId ? null : "กรุณาเลือกพนักงาน";
  if (!l.agreementRef) return "กรุณาระบุเลขที่สัญญาหรือข้อตกลง";
  if (l.type === "CUSTOMER_REBATE") return customer.id || customer.name ? null : "กรุณาเลือกลูกค้าในใบเสนอราคาก่อน";
  if (!l.payeeName) return "กรุณาระบุชื่อผู้รับ";
  if (!l.payeeTaxId) return "กรุณาระบุเลขผู้เสียภาษีของผู้รับ";
  const taxProblem = taxIdProblem(l.payeeTaxId);
  if (taxProblem) return taxProblem;
  if (customer.taxId && customer.taxId === l.payeeTaxId) return "ผู้รับเป็นบริษัทลูกค้า ให้ใช้ประเภทเงินคืนลูกค้า";
  const key = nameKey(l.payeeName);
  if ([customer.name, ...(customer.contactNames || [])].some((n) => n && nameKey(n) === key)) return "ผู้รับเป็นลูกค้าหรือผู้ติดต่อของลูกค้า บันทึกไม่ได้";
  if (!l.declared) return "กรุณายืนยันคำรับรองเรื่องผู้รับเงิน";
  return null;
}

export interface SellingCostQuote {
  lines: (QuotationLineInput & { isOptional?: unknown })[];
  taxType: unknown;
  vatRate: number;
  docDiscountType?: unknown;
  docDiscountValue?: unknown;
}

export interface SellingCostSummary {
  /** ยอดก่อน VAT หลังส่วนลด ไม่นับรายการทางเลือก */
  revenue: number;
  cost: number;
  grossProfit: number;
  grossProfitPercent: number;
  total: number;
  netProfit: number;
  netProfitPercent: number;
  lines: (SellingCostLine & { amount: number; whtAmount: number; netPay: number })[];
  byPayee: { key: string; payeeName: string; amount: number; whtAmount: number; netPay: number }[];
  /** คำเตือนที่ยังบันทึกได้ · null = ไม่มี */
  warning: string | null;
}

const pct = (part: number, whole: number) => (whole > 0 ? roundBaht((part / whole) * 100) : 0);

/** ยอดแต่ละบรรทัด ยอดรวมต่อผู้รับ และกำไรก่อน/หลังหักค่าใช้จ่ายการขาย */
export function sellingCostSummary(costs: SellingCostLine[], quote: SellingCostQuote): SellingCostSummary {
  const head = { taxType: quote.taxType, vatRate: quote.vatRate, ignoreLineWht: true };
  // ส่วนลดท้ายบิลคิดจากทุกบรรทัดเหมือนหัวเอกสาร แล้วหักจากยอดที่ไม่รวมรายการทางเลือก (วิธีเดียวกับ GP ที่ใช้อนุมัติ)
  const discount = quotationSummary({ ...head, lines: quote.lines, docDiscountType: quote.docDiscountType, docDiscountValue: quote.docDiscountValue }).docDiscountAmount;
  const base = quotationSummary({ ...head, lines: quote.lines.filter((l) => !l.isOptional), docDiscountType: "AMOUNT", docDiscountValue: discount });
  const revenueS = toSatang(base.subTotal), costS = toSatang(base.totalCost), profitS = revenueS - costS;
  let totalS = 0;
  const lines = costs.map((l) => {
    const amountS = l.basis === "AMOUNT" ? toSatang(l.value) : percentOfSatang(Math.max(0, l.basis === "PCT_PROFIT" ? profitS : revenueS), l.value);
    totalS += amountS;
    const amount = fromSatang(amountS), whtAmount = whtOf(amount, l.whtRate);
    return { ...l, amount, whtAmount, netPay: fromSatang(amountS - toSatang(whtAmount)) };
  });
  const groups = new Map<string, { key: string; payeeName: string; a: number; w: number }>();
  for (const l of lines) {
    const key = l.payeeId || l.payeeTaxId || nameKey(l.payeeName);
    const g = groups.get(key) || { key, payeeName: l.payeeName, a: 0, w: 0 };
    g.a += toSatang(l.amount);
    g.w += toSatang(l.whtAmount);
    groups.set(key, g);
  }
  const netS = profitS - totalS;
  return {
    revenue: fromSatang(revenueS), cost: fromSatang(costS), grossProfit: fromSatang(profitS), grossProfitPercent: pct(profitS, revenueS),
    total: fromSatang(totalS), netProfit: fromSatang(netS), netProfitPercent: pct(netS, revenueS), lines,
    byPayee: Array.from(groups.values()).map((g) => ({ key: g.key, payeeName: g.payeeName, amount: fromSatang(g.a), whtAmount: fromSatang(g.w), netPay: fromSatang(g.a - g.w) })),
    warning: totalS > 0 && netS < 0 ? "ค่าใช้จ่ายการขายมากกว่ากำไรขั้นต้น ใบนี้จะขาดทุน" : null,
  };
}

/** บรรทัดเหมือนเดิมหรือไม่ ใช้ตัดสินว่าต้องอนุมัติใหม่ */
export const sameSellingCosts = (a: unknown, b: unknown) =>
  JSON.stringify(normalizeSellingCosts(a)) === JSON.stringify(normalizeSellingCosts(b));

/** อนุมัติแล้วคงเดิมเมื่อรายการไม่เปลี่ยนและยอดไม่เกินที่อนุมัติ นอกนั้นต้องอนุมัติใหม่ */
export function nextSellingCostStatus(prev: Doc | null | undefined, lines: SellingCostLine[], total: number): SellingCostStatus {
  if (!lines.length) return "NONE";
  return prev?.status === "APPROVED" && sameSellingCosts(prev.lines, lines) && toSatang(total) <= toSatang(prev.approvedTotal) ? "APPROVED" : "PENDING";
}
