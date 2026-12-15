import { findAccount } from "./chart-of-accounts";
import { lineDiscount } from "./doc-totals";
import { fromSatang, prorateSatang, toSatang } from "./money";

/**
 * บัญชีรายได้ตามชนิดรายการขาย
 * - สินค้า (PRODUCT และชนิดอื่นที่นับสต็อก) → 4111-00 รายได้จากการขาย
 * - งานบริการและค่าแรง (SERVICE, LABOR) → 4112-00 รายได้จากการให้บริการ
 *
 * ใบสั่งขายเก็บเฉพาะ itemType ของบรรทัด (sanitizeLines ตัดฟิลด์อื่นทิ้ง) จึงเลือกบัญชีจาก itemType อย่างเดียว
 */
export const SALES_REVENUE_ACCOUNT = "4111-00";
export const SERVICE_REVENUE_ACCOUNT = "4112-00";

const SERVICE_KINDS = new Set(["SERVICE", "LABOR"]);

export function revenueAccountOf(line: { itemType?: unknown } | null | undefined): string {
  return SERVICE_KINDS.has(String(line?.itemType || "").toUpperCase()) ? SERVICE_REVENUE_ACCOUNT : SALES_REVENUE_ACCOUNT;
}

export interface RevenueLine {
  accountCode: string;
  accountName: string;
  amount: number; // บาท (2 ตำแหน่ง)
}

const num = (v: any) => {
  const n = Number(typeof v === "string" ? v.replace(/,/g, "") : v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * แบ่งยอดก่อน VAT ของเอกสาร (หลังส่วนลดท้ายบิล) ไปตามบัญชีรายได้ของแต่ละบรรทัด
 * - น้ำหนัก = ยอดบรรทัดหลังส่วนลดรายบรรทัด (นับเฉพาะบรรทัดที่ computeDocTotals นับ: ไม่ใช่ตัวเลือก ไม่ใช่หัวข้อกลุ่ม จำนวน > 0)
 * - คิดเป็นสตางค์ทั้งหมด และผลรวมเท่ายอดก่อน VAT พอดีเสมอ (เศษปัดไปอยู่กับบัญชีที่ยอดมากที่สุด)
 * - ไม่มีรายการหรือยอดรายการเป็นศูนย์ → ลงรายได้จากการขายทั้งหมด (พฤติกรรมเดิม)
 */
export function splitRevenueByAccount(lines: unknown, subTotalBaht: unknown): RevenueLine[] {
  const total = toSatang(subTotalBaht);
  const weights = new Map<string, number>();
  for (const l of Array.isArray(lines) ? lines : []) {
    if (!l || l.isOptional || l.itemType === "GROUP_HEADER" || !(num(l.qty) > 0)) continue;
    const w = toSatang(Math.max(0, num(l.qty) * num(l.price ?? l.unitPrice) - lineDiscount(l)));
    if (w <= 0) continue;
    const code = revenueAccountOf(l);
    weights.set(code, (weights.get(code) || 0) + w);
  }
  const named = (accountCode: string, satang: number): RevenueLine => ({
    accountCode, accountName: findAccount(accountCode)?.name || accountCode, amount: fromSatang(satang),
  });
  const groups = Array.from(weights.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (groups.length === 0) return [named(SALES_REVENUE_ACCOUNT, total)];
  if (groups.length === 1) return [named(groups[0][0], total)];

  const whole = groups.reduce((s, [, w]) => s + w, 0);
  const shares = groups.map(([code, w]) => ({ code, w, satang: prorateSatang(total, w, whole) }));
  const largest = shares.reduce((a, b) => (b.w > a.w ? b : a));
  largest.satang += total - shares.reduce((s, x) => s + x.satang, 0);
  return shares.filter((x) => x.satang !== 0).map((x) => named(x.code, x.satang));
}

/**
 * บัญชีรายได้ของใบเพิ่มหนี้ (ยอดก่อน VAT)
 * - ระบุรายการ → แยกตามชนิดของรายการที่เพิ่ม (line.amount = มูลค่าก่อน VAT ของรายการ)
 * - ระบุยอดรวมอย่างเดียว → แบ่งตามสัดส่วนรายการในใบกำกับเดิม
 */
export function debitNoteRevenue(lines: { itemType?: unknown; amount: number }[] | null | undefined, invoiceItems: unknown, amountBaht: unknown): RevenueLine[] {
  return splitRevenueByAccount(lines?.length ? lines.map((l) => ({ itemType: l.itemType, qty: 1, price: l.amount })) : invoiceItems, amountBaht);
}
