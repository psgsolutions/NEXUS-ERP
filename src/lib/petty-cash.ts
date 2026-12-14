/**
 * เงินสดย่อยแบบกำหนดวงเงิน (imprest) — ฟังก์ชันล้วน คิดเป็นสตางค์
 *
 *  ตั้งวงเงิน:   Dr เงินสดย่อย 1111-01 / Cr เงินฝาก 1112-00 (หรือเงินสด 1111-00)
 *  จ่ายเงินสดย่อย: ผู้ถือเงินบันทึกใบสำคัญจ่ายเงินสดย่อย ยังไม่ลงบัญชี (เงินในมือลดลง)
 *  เบิกชดเชย:   รวมใบสำคัญที่ค้าง → Dr ค่าใช้จ่ายตามรายการ, Dr ภาษีซื้อ 1151-00 / Cr เงินฝาก (เงินในมือกลับมาเต็มวงเงิน)
 *  ปรับวงเงิน:   เพิ่ม Dr 1111-01 / Cr เงินฝาก · ลด กลับด้าน
 *  ปิดกองทุน:   ต้องเบิกชดเชยให้หมดก่อน แล้วนำเงินคงเหลือคืน Dr เงินฝาก / Cr 1111-01
 *
 * ยอดบัญชี 1111-01 คงที่เท่าวงเงินเสมอ (ยกเว้นตอนปรับ/ปิด) ตามหลักเงินสดย่อยแบบกำหนดวงเงิน
 */
import { findAccount } from "./chart-of-accounts";
import { fromSatang, toSatang } from "./money";
import { can } from "./permissions";

export const PETTY_CASH_ACCOUNT = { code: "1111-01", name: "เงินสดย่อย" };
export const INPUT_VAT_ACCOUNT = { code: "1151-00", name: "ภาษีซื้อ" };
export const WIP_ACCOUNT = { code: "1161-00", name: "งานระหว่างทำ (WIP)" };
export const FUND_SOURCES = { CASH: { code: "1111-00", name: "เงินสด" }, TRANSFER: { code: "1112-00", name: "เงินฝากธนาคาร" } } as const;
export type FundSource = keyof typeof FUND_SOURCES;

/** ดูใบสำคัญจ่ายของกองทุนได้: ฝ่ายบัญชี/การเงิน (finance:view) หรือผู้ถือเงินของกองทุนนั้น — ใช้เกณฑ์เดียวกับ /api/finance/petty-cash action list */
export function canViewFundVouchers(roles: string[], uid: string, custodianUid: unknown): boolean {
  if (can(roles, "finance:view")) return true;
  return !!uid && !!custodianUid && String(custodianUid) === uid;
}

export type VoucherStatus = "PENDING" | "REIMBURSED" | "CANCELLED";
export const VOUCHER_STATUS_TH: Record<VoucherStatus, string> = { PENDING: "รอเบิกชดเชย", REIMBURSED: "เบิกชดเชยแล้ว", CANCELLED: "ยกเลิก" };

export interface VoucherItem { accountCode: string; accountName: string; description: string; amount: number; vat: number; taxInvoiceNo?: string }
export interface JournalLine { accountCode: string; accountName: string; debit: number; credit: number; description?: string }

/** บัญชีที่จ่ายจากเงินสดย่อยได้: หมวดค่าใช้จ่ายในผังบัญชี หรือ งานระหว่างทำของโครงการ */
export function voucherAccount(code: unknown): { code: string; name: string } | null {
  const c = String(code ?? "").trim();
  if (c === WIP_ACCOUNT.code) return WIP_ACCOUNT;
  const a = findAccount(c);
  return a && a.type === "expense" ? { code: a.code, name: a.name } : null;
}

/**
 * ตรวจและจัดรูปรายการในใบสำคัญจ่าย (สูงสุด 30 บรรทัด)
 * amount = ยอดจ่ายรวม VAT, vat = ภาษีซื้อในยอดนั้น (ต้องมีเลขที่ใบกำกับภาษี และน้อยกว่ายอดจ่าย)
 * คืน { items } หรือ { error } (ข้อความภาษาไทย)
 */
export function normalizeVoucherItems(raw: unknown): { items: VoucherItem[]; error?: undefined } | { items?: undefined; error: string } {
  const rows = Array.isArray(raw) ? raw : [];
  if (!rows.length) return { error: "เพิ่มรายการจ่ายอย่างน้อย 1 รายการ" };
  if (rows.length > 30) return { error: "รายการในใบสำคัญจ่ายเกิน 30 รายการ" };
  const items: VoucherItem[] = [];
  for (const [i, x] of rows.entries()) {
    const n = i + 1;
    const acc = voucherAccount((x as any)?.accountCode);
    if (!acc) return { error: `รายการที่ ${n}: เลือกบัญชีค่าใช้จ่าย` };
    const description = String((x as any)?.description ?? "").trim().slice(0, 200);
    if (!description) return { error: `รายการที่ ${n}: ระบุรายละเอียด` };
    const amount = toSatang((x as any)?.amount);
    const vat = toSatang((x as any)?.vat);
    if (!(amount > 0)) return { error: `รายการที่ ${n}: ระบุจำนวนเงิน` };
    if (vat < 0 || vat >= amount) return { error: `รายการที่ ${n}: ภาษีซื้อต้องน้อยกว่ายอดจ่าย` };
    const taxInvoiceNo = String((x as any)?.taxInvoiceNo ?? "").trim().slice(0, 60);
    if (vat > 0 && !taxInvoiceNo) return { error: `รายการที่ ${n}: มีภาษีซื้อต้องระบุเลขที่ใบกำกับภาษี` };
    items.push({ accountCode: acc.code, accountName: acc.name, description, amount: fromSatang(amount), vat: fromSatang(vat), ...(taxInvoiceNo ? { taxInvoiceNo } : {}) });
  }
  return { items };
}

export function voucherTotals(items: Pick<VoucherItem, "amount" | "vat">[]): { total: number; vat: number; net: number } {
  const total = items.reduce((s, i) => s + toSatang(i.amount), 0);
  const vat = items.reduce((s, i) => s + toSatang(i.vat), 0);
  return { total: fromSatang(total), vat: fromSatang(vat), net: fromSatang(total - vat) };
}

const lineSum = (lines: JournalLine[], k: "debit" | "credit") => fromSatang(lines.reduce((s, l) => s + toSatang(l[k]), 0));
const finish = (lines: JournalLine[]) => {
  const kept = lines.filter((l) => l.debit > 0 || l.credit > 0);
  const totalDebit = lineSum(kept, "debit"), totalCredit = lineSum(kept, "credit");
  return { lines: kept, totalDebit, totalCredit, balanced: toSatang(totalDebit) === toSatang(totalCredit) };
};

/**
 * เบิกชดเชย: รวมรายการตามบัญชีค่าใช้จ่าย (ยอดก่อน VAT) + ภาษีซื้อ / Cr แหล่งเงิน
 */
export function replenishmentJournal(vouchers: { items: VoucherItem[] }[], source: FundSource) {
  const byAccount = new Map<string, { name: string; net: number }>();
  let vat = 0, total = 0;
  for (const v of vouchers) {
    for (const it of v.items) {
      const a = toSatang(it.amount), t = toSatang(it.vat);
      const cur = byAccount.get(it.accountCode) || { name: it.accountName, net: 0 };
      cur.net += a - t;
      byAccount.set(it.accountCode, cur);
      vat += t; total += a;
    }
  }
  const src = FUND_SOURCES[source];
  const lines: JournalLine[] = [
    ...[...byAccount.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([code, x]) => ({ accountCode: code, accountName: x.name, debit: fromSatang(x.net), credit: 0 })),
    { accountCode: INPUT_VAT_ACCOUNT.code, accountName: INPUT_VAT_ACCOUNT.name, debit: fromSatang(vat), credit: 0 },
    { accountCode: src.code, accountName: src.name, debit: 0, credit: fromSatang(total) },
  ];
  return { ...finish(lines), total: fromSatang(total), vat: fromSatang(vat) };
}

/**
 * เงินเข้า/ออกกองทุน: delta > 0 เพิ่มเงินสดย่อย (ตั้ง/เพิ่มวงเงิน), delta < 0 คืนเงินจากกองทุน (ลดวงเงิน/ปิด)
 */
export function fundJournal(delta: number, source: FundSource) {
  const d = toSatang(delta), src = FUND_SOURCES[source], amt = fromSatang(Math.abs(d));
  const pc = { accountCode: PETTY_CASH_ACCOUNT.code, accountName: PETTY_CASH_ACCOUNT.name };
  const sc = { accountCode: src.code, accountName: src.name };
  return finish(d >= 0
    ? [{ ...pc, debit: amt, credit: 0 }, { ...sc, debit: 0, credit: amt }]
    : [{ ...sc, debit: amt, credit: 0 }, { ...pc, debit: 0, credit: amt }]);
}

/**
 * ปรับวงเงินใหม่: เงินในมือเปลี่ยนตามส่วนต่าง ต้องไม่ติดลบ (ลดวงเงินได้ไม่เกินเงินในมือ)
 */
export function adjustLimit(fund: { limit: number; balance: number }, newLimit: number): { delta: number; balance: number } | { error: string } {
  const lim = toSatang(newLimit);
  if (!(lim > 0)) return { error: "วงเงินต้องมากกว่าศูนย์" };
  const delta = lim - toSatang(fund.limit);
  if (delta === 0) return { error: "วงเงินใหม่เท่ากับวงเงินเดิม" };
  const balance = toSatang(fund.balance) + delta;
  if (balance < 0) return { error: "ลดวงเงินได้ไม่เกินเงินสดในมือ ให้เบิกชดเชยก่อน" };
  return { delta: fromSatang(delta), balance: fromSatang(balance) };
}
