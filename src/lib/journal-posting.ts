import { dateKeyIn } from "./datetime";
import { fromSatang, sumBaht, toSatang } from "./money";
/**
 * กติกาการอนุมัติลงบัญชี — ใช้ร่วมกันทั้งหน้าจอ (แสดงปุ่ม/ข้อความ) และ API (บังคับใช้)
 */

/** บทบาทที่อนุมัติลงบัญชีได้ */

/** วันที่ของรายการเป็น YYYY-MM-DD ตามเวลาไทย (รองรับ string / Timestamp / Date) */
export function journalDateStr(value: any): string {
  if (!value) return "";
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
  const secs = value.seconds ?? value._seconds;
  const ms = secs !== undefined ? secs * 1000 : value instanceof Date ? value.getTime() : typeof value.toDate === "function" ? value.toDate().getTime() : NaN;
  return Number.isFinite(ms) ? dateKeyIn(ms) : "";
}

/** ยอดรวมเดบิต/เครดิตของรายการบัญชี · diff = เดบิต − เครดิต (0 = สมดุล) */
export function journalTotals(j: any): { debit: number; credit: number; diff: number; lineCount: number } {
  const lines: any[] = Array.isArray(j?.items) ? j.items : Array.isArray(j?.lines) ? j.lines : [];
  const debit = sumBaht(lines.map((l) => l.debit)), credit = sumBaht(lines.map((l) => l.credit));
  return { debit, credit, diff: sumBaht([debit, -credit]), lineCount: lines.length };
}

/** ยอดที่ต้องใส่ในบรรทัดนี้เพื่อให้ทั้งรายการสมดุล (diff = ผลต่างปัจจุบันของทั้งรายการ) */
export function balancingLine(line: { debit: unknown; credit: unknown }, diff: number): { debit: number; credit: number } {
  const need = toSatang(line.debit) - toSatang(line.credit) - toSatang(diff);
  return need >= 0 ? { debit: fromSatang(need), credit: 0 } : { debit: 0, credit: fromSatang(-need) };
}

/** รายการนี้ผู้ใช้คนนี้เป็นผู้สร้างหรือไม่ (createdBy เก็บได้ทั้ง uid และอีเมล) */
export function isOwnJournal(j: any, uid?: string | null, email?: string | null): boolean {
  const who = [j?.createdBy, j?.createdByUid].filter(Boolean).map((x: any) => String(x).toLowerCase());
  return who.some((w) => (uid && w === uid.toLowerCase()) || (email && w === email.toLowerCase()));
}
