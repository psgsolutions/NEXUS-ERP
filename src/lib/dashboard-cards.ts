/**
 * ข้อมูลการ์ดบนแดชบอร์ดผู้บริหาร (ฟังก์ชันล้วน ไม่อ่านฐานข้อมูล คิดเป็นสตางค์)
 *  - cashCalendar: เงินเข้า-ออกที่คาดว่าจะเกิด รายสัปดาห์ จากวันครบกำหนดของลูกหนี้/เจ้าหนี้คงค้าง + เงินคงเหลือคาดการณ์
 *  - taxDue: ภาษีที่ต้องยื่น/ชำระของงวดก่อน (ภ.พ.30, ภ.ง.ด.3, ภ.ง.ด.53) พร้อมกำหนดยื่นและสถานะยื่นแล้ว
 *  - topSales: ยอดขายสูงสุด (ใช้ salesProfit เดิม แล้วตัดเหลือ N อันดับ)
 */
import { addDays, addMonths, dateKeyIn } from "./datetime";
import { fromSatang, toSatang } from "./money";
import type { SalesRow } from "./management-reports";

export interface DueRow { name: string; outstanding: number; dueMs: number }

export interface CashWeek {
  key: string;      // "overdue" | "nodate" | วันเริ่มสัปดาห์ YYYY-MM-DD
  start: string;    // ว่าง = เกินกำหนด/ไม่ระบุวัน
  end: string;
  inflow: number;   // ลูกหนี้ถึงกำหนด
  outflow: number;  // เจ้าหนี้ถึงกำหนด
  net: number;
  projected: number; // เงินคงเหลือคาดการณ์ ณ ท้ายช่วง (นับเฉพาะช่วงที่มีวันที่ เริ่มจากรวมเกินกำหนด)
  inCount: number;
  outCount: number;
}

/**
 * ปฏิทินกระแสเงินสด weeks สัปดาห์นับจาก today (สัปดาห์ละ 7 วัน เริ่มวันนี้)
 * ยอดที่เกินกำหนดแล้วรวมไว้ช่วง "overdue" (ถือว่าเข้า/ออกทันที) · ไม่มีวันครบกำหนดแยกไว้ "nodate" ไม่นับในยอดคาดการณ์
 * ยอดที่ครบกำหนดหลังสัปดาห์สุดท้ายไม่แสดง
 */
export function cashCalendar(opening: number, receivables: DueRow[], payables: DueRow[], today: string, tz: string, weeks = 8): { weeks: CashWeek[]; opening: number; closing: number } {
  const blank = (key: string, start = "", end = ""): CashWeek => ({ key, start, end, inflow: 0, outflow: 0, net: 0, projected: 0, inCount: 0, outCount: 0 });
  const overdue = blank("overdue"), nodate = blank("nodate");
  const ws: CashWeek[] = Array.from({ length: weeks }, (_, i) => { const s = addDays(today, i * 7); return blank(s, s, addDays(s, 6)); });
  const last = ws.length ? ws[ws.length - 1].end : today;
  const sat = new Map<CashWeek, { in: number; out: number }>();
  const put = (w: CashWeek, amount: number, dir: "in" | "out") => {
    const cur = sat.get(w) || { in: 0, out: 0 };
    cur[dir] += amount;
    sat.set(w, cur);
    if (dir === "in") w.inCount++; else w.outCount++;
  };
  const place = (rows: DueRow[], dir: "in" | "out") => {
    for (const r of rows) {
      const amt = toSatang(r.outstanding);
      if (amt <= 0) continue;
      if (!(r.dueMs > 0)) { put(nodate, amt, dir); continue; }
      const due = dateKeyIn(r.dueMs, tz);
      if (due < today) { put(overdue, amt, dir); continue; }
      if (due > last) continue;
      const i = Math.floor((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / (7 * 86400e3));
      put(ws[i], amt, dir);
    }
  };
  place(receivables, "in");
  place(payables, "out");
  let run = toSatang(opening);
  for (const w of [overdue, ...ws, nodate]) {
    const s = sat.get(w) || { in: 0, out: 0 };
    if (w !== nodate) run += s.in - s.out;
    Object.assign(w, { inflow: fromSatang(s.in), outflow: fromSatang(s.out), net: fromSatang(s.in - s.out), projected: w === nodate ? 0 : fromSatang(run) });
  }
  return { weeks: [overdue, ...ws, nodate], opening: fromSatang(toSatang(opening)), closing: fromSatang(run) };
}

export type TaxForm = "VAT30" | "PND3" | "PND53";
export interface TaxDue {
  form: TaxForm;
  label: string;
  period: string;     // YYYY-MM ของภาษี
  amount: number;     // บวก = ต้องชำระ, ลบ = ภาษีซื้อมากกว่า (เครดิตยกไป/ขอคืน)
  count: number;      // จำนวนเอกสาร (ภ.ง.ด.) หรือรายการบัญชี (ภ.พ.30)
  dueDate: string;    // ยื่นแบบกระดาษ
  eDueDate: string;   // ยื่นทางอินเทอร์เน็ต
  filed: boolean;
  daysLeft: number;   // ถึงกำหนดยื่นทางอินเทอร์เน็ต (ติดลบ = เลยกำหนด)
}

/**
 * กำหนดยื่นตามประมวลรัษฎากรไทย (วันที่ของเดือนถัดไป): ภ.พ.30 วันที่ 15, ภ.ง.ด.3/53 วันที่ 7
 * ยื่นทางอินเทอร์เน็ตได้เพิ่มอีก 8 วัน · ถ้ากรมสรรพากรประกาศขยายเวลาเป็นครั้งคราว ระบบไม่ได้คิดให้
 */
export const TAX_DUE_DAY: Record<TaxForm, { label: string; day: number }> = {
  VAT30: { label: "ภ.พ.30", day: 15 },
  PND3: { label: "ภ.ง.ด.3", day: 7 },
  PND53: { label: "ภ.ง.ด.53", day: 7 },
};
const E_FILING_EXTRA_DAYS = 8;

export function taxDue(form: TaxForm, period: string, amount: number, count: number, filed: boolean, today: string): TaxDue {
  const next = addMonths(period, 1);
  const dueDate = `${next}-${String(TAX_DUE_DAY[form].day).padStart(2, "0")}`;
  const eDueDate = addDays(dueDate, E_FILING_EXTRA_DAYS);
  const daysLeft = Math.round((Date.parse(`${eDueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400e3);
  return { form, label: TAX_DUE_DAY[form].label, period, amount: fromSatang(toSatang(amount)), count, dueDate, eDueDate, filed, daysLeft };
}

/** N อันดับแรกตามยอดขาย + รวมที่เหลือเป็น "อื่น ๆ" (ยอดรวมการ์ดตรงกับรายงานยอดขาย) */
export function topSales(rows: SalesRow[], n = 5): { top: Pick<SalesRow, "key" | "name" | "revenue" | "profit" | "margin">[]; others: number; total: number } {
  const sorted = [...rows].sort((a, b) => b.revenue - a.revenue);
  const top = sorted.slice(0, n).map(({ key, name, revenue, profit, margin }) => ({ key, name, revenue, profit, margin }));
  const total = sorted.reduce((s, r) => s + toSatang(r.revenue), 0);
  const topSum = top.reduce((s, r) => s + toSatang(r.revenue), 0);
  return { top, others: fromSatang(total - topSum), total: fromSatang(total) };
}
