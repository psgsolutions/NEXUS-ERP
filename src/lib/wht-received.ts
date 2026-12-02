import { fromSatang, toSatang } from "./money";

/**
 * ทะเบียนภาษีเงินได้ถูกหัก ณ ที่จ่าย (ลูกค้าหักเราไว้ตอนจ่ายเงิน)
 *
 * ที่มา: ใบเสร็จรับเงิน companies/{c}/receipts ที่มี totalWht > 0 (บัญชี Dr 1154-00 ตอนรับชำระ)
 * ติดตามว่าลูกค้าส่งหนังสือรับรอง 50 ทวิ มาให้แล้วหรือยัง เพื่อใช้เครดิตภาษีตอนยื่น ภ.ง.ด.50/51
 * สถานะหนังสือเก็บในฟิลด์ whtCert ของใบเสร็จ (เขียนผ่าน /api/finance/wht-received เท่านั้น)
 *
 * ไฟล์นี้ไม่แตะฐานข้อมูล เพื่อให้เทสต์ได้
 */

export interface WhtCert {
  certNo: string;
  receivedDate: string; // YYYY-MM-DD
  note: string;
}

export interface WhtReceivedRow {
  receiptNo: string;
  paymentDate: string;
  customerId: string;
  customerName: string;
  customerTaxId: string;
  invoiceNos: string;
  rates: number[];
  whtBase: number;
  whtAmount: number;
  cert: WhtCert | null;
}

const str = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** แถวทะเบียนจากใบเสร็จ 1 ใบ · ไม่มีภาษีถูกหัก ยกเลิกแล้ว ถูกลบ หรือเป็นตัวอย่าง → null */
export function whtReceivedRow(docId: string, r: any): WhtReceivedRow | null {
  if (!r || r.isDeleted === true || r.isSample === true) return null;
  if (String(r.status || "").toLowerCase() === "cancelled") return null;
  const lines: any[] = Array.isArray(r.lines) ? r.lines : [];
  const withWht = lines.filter((l) => toSatang(l?.whtAmount) > 0);
  const amountSatang = withWht.length
    ? withWht.reduce((s, l) => s + toSatang(l.whtAmount), 0)
    : toSatang(r.totalWht);
  if (amountSatang <= 0) return null;
  const baseSatang = withWht.reduce((s, l) => s + toSatang(l.whtBase), 0);
  const c = r.whtCert;
  return {
    receiptNo: str(r.receiptNo || docId, 60),
    paymentDate: str(r.paymentDate, 10),
    customerId: str(r.customerId, 120),
    customerName: str(r.customerName || r.customerSnapshot?.name),
    customerTaxId: str(r.customerSnapshot?.taxId, 20),
    invoiceNos: str(r.invoiceNo || withWht.map((l) => l.invoiceNo).join(", "), 500),
    rates: Array.from(new Set(withWht.map((l) => Number(l.whtRate) || 0).filter((x) => x > 0))).sort((a, b) => a - b),
    whtBase: fromSatang(baseSatang),
    whtAmount: fromSatang(amountSatang),
    cert: c && str(c.certNo) ? { certNo: str(c.certNo, 60), receivedDate: str(c.receivedDate, 10), note: str(c.note, 300) } : null,
  };
}

export interface WhtReceivedCustomer {
  customerId: string;
  customerName: string;
  customerTaxId: string;
  count: number;
  whtAmount: number;
  pendingCount: number;
  pendingAmount: number;
}

export interface WhtReceivedSummary {
  count: number;
  whtBase: number;
  whtAmount: number;
  receivedCount: number;
  receivedAmount: number;
  pendingCount: number;
  pendingAmount: number;
  byCustomer: WhtReceivedCustomer[]; // ยอดค้างรับหนังสือมากสุดก่อน
}

/** สรุปยอดทั้งช่วงและแยกตามลูกค้า (รวมเป็นสตางค์ ไม่เพี้ยน) */
export function summarizeWhtReceived(rows: WhtReceivedRow[]): WhtReceivedSummary {
  let base = 0, amount = 0, recAmt = 0, recCnt = 0;
  const by = new Map<string, { c: WhtReceivedCustomer; amt: number; pend: number }>();
  for (const row of rows) {
    const a = toSatang(row.whtAmount);
    base += toSatang(row.whtBase);
    amount += a;
    if (row.cert) { recAmt += a; recCnt++; }
    const key = row.customerId || row.customerName;
    const g = by.get(key) || {
      c: { customerId: row.customerId, customerName: row.customerName, customerTaxId: row.customerTaxId, count: 0, whtAmount: 0, pendingCount: 0, pendingAmount: 0 },
      amt: 0, pend: 0,
    };
    g.c.count++;
    g.amt += a;
    if (!row.cert) { g.c.pendingCount++; g.pend += a; }
    by.set(key, g);
  }
  const byCustomer = Array.from(by.values())
    .map((g) => ({ ...g.c, whtAmount: fromSatang(g.amt), pendingAmount: fromSatang(g.pend) }))
    .sort((a, b) => toSatang(b.pendingAmount) - toSatang(a.pendingAmount) || toSatang(b.whtAmount) - toSatang(a.whtAmount) || a.customerName.localeCompare(b.customerName, "th"));
  return {
    count: rows.length,
    whtBase: fromSatang(base),
    whtAmount: fromSatang(amount),
    receivedCount: recCnt,
    receivedAmount: fromSatang(recAmt),
    pendingCount: rows.length - recCnt,
    pendingAmount: fromSatang(amount - recAmt),
    byCustomer,
  };
}

/** ตรวจข้อมูลหนังสือรับรองที่ได้รับ · คืนข้อความผิดพลาด (ภาษาไทย) หรือ null ถ้าถูกต้อง */
export function validateWhtCert(input: { certNo?: unknown; receivedDate?: unknown }, paymentDate: string, today: string): string | null {
  const certNo = str(input.certNo, 100);
  if (!certNo) return "กรุณาระบุเลขที่หนังสือรับรอง";
  if (certNo.length > 60) return "เลขที่หนังสือรับรองยาวเกิน 60 ตัวอักษร";
  const d = str(input.receivedDate, 20);
  if (!isValidDate(d)) return "วันที่ได้รับหนังสือไม่ถูกต้อง";
  if (paymentDate && d < paymentDate) return "วันที่ได้รับหนังสือต้องไม่ก่อนวันที่รับชำระ";
  if (today && d > today) return "วันที่ได้รับหนังสือต้องไม่เป็นวันในอนาคต";
  return null;
}

/** ช่วงวันที่ค้นหา (ตามวันที่รับชำระ) ต้องถูกต้องและไม่เกิน 366 วัน เพื่อไม่ให้อ่านข้อมูลมากเกินโควตา */
export function validateRange(from: unknown, to: unknown): string | null {
  const f = str(from, 20), t = str(to, 20);
  if (!isValidDate(f) || !isValidDate(t)) return "ช่วงวันที่ไม่ถูกต้อง";
  if (f > t) return "วันที่เริ่มต้องไม่หลังวันที่สิ้นสุด";
  const days = (Date.parse(`${t}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) / 86400e3;
  if (days > 366) return "ช่วงวันที่ต้องไม่เกิน 1 ปี";
  return null;
}
