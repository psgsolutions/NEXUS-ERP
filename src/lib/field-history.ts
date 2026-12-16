/**
 * ข้อมูลเก่าที่เคยบันทึก (ต่อช่องกรอก) — ใช้แสดงให้เลือกแล้วแก้ต่อ
 * ค่าเริ่มต้น (ตัดสินใจ 2026-12-10): แยกจำเฉพาะผู้ใช้แต่ละคนภายใต้บริษัทที่
 * companies/{companyId}/field_history_users/{uid}/fields/{key}
 * values = ล่าสุดก่อน ไม่ซ้ำ สูงสุด MAX_VALUES · ไม่ใช้กับเลขภาษี เบอร์โทร จำนวนเงิน รหัสผ่าน
 */
export const MAX_VALUES = 40;
export const MAX_LEN = 1500;
/** ชื่อช่อง เช่น "quotation.projectName" — ต้องรับตัวพิมพ์ใหญ่ ไม่อย่างนั้น server ทิ้งค่าโดยไม่แจ้ง */
export const KEY_RE = /^[a-z][A-Za-z0-9_.-]{1,60}$/;
const SAFE_SEGMENT_RE = /^[A-Za-z0-9_-]{1,128}$/;

export type FieldHistoryScope = "user" | "company";

export interface HistoryValue { v: string; n: number; at: number }

/** path ของ collection เก็บประวัติต่อช่อง (แยกบริษัท และแยกต่อผู้ใช้เป็นค่าเริ่มต้น) */
export function historyCollectionPath(companyId: string, uid?: string | null, scope: FieldHistoryScope = "user"): string {
  const cid = String(companyId ?? "").trim();
  if (!SAFE_SEGMENT_RE.test(cid)) throw new Error("รหัสบริษัทไม่ถูกต้อง");
  if (scope === "company") return `companies/${cid}/field_history`;
  const u = String(uid ?? "").trim();
  if (!SAFE_SEGMENT_RE.test(u)) throw new Error("ไม่พบรหัสผู้ใช้");
  return `companies/${cid}/field_history_users/${u}/fields`;
}

export const cleanValue = (v: unknown) => String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, MAX_LEN);

/** ใส่ค่าใหม่ไว้หน้าสุด (ซ้ำ = ย้ายขึ้นหน้า นับครั้งเพิ่ม) */
export function pushValue(list: HistoryValue[], value: string, now = Date.now()): HistoryValue[] {
  const v = cleanValue(value);
  if (v.length < 2) return list;
  const old = list.find((x) => x.v === v);
  return [{ v, n: (old?.n || 0) + 1, at: now }, ...list.filter((x) => x.v !== v)].slice(0, MAX_VALUES);
}

/** ค่าที่แสดงให้เลือก: ไม่รวมค่าที่อยู่ในช่องแล้ว · พิมพ์อยู่ = กรองตามคำ (ทุกคำต้องเจอ) */
export function matchHistory(list: string[], typed: string, limit = 8): string[] {
  const cur = cleanValue(typed);
  const words = cur.toLowerCase().split(/\s+/).filter((w) => w.length > 0);
  return list.filter((v) => v !== cur && (!words.length || words.every((w) => v.toLowerCase().includes(w)))).slice(0, limit);
}

/** ประวัติของผู้ใช้น้อยกว่านี้ = เติมจากประวัติกลางของบริษัท (ชุดเดิมก่อนแยกต่อผู้ใช้) */
export const SHARED_FALLBACK_BELOW = 10;

/**
 * ค่าที่ส่งให้หน้าจอ: ของผู้ใช้ก่อน แล้วต่อด้วยประวัติกลางของบริษัทที่ไม่ซ้ำ (ตัดสินใจ 2026-12-10)
 * ผู้ใช้ไม่เสียรายการที่ทั้งบริษัทเคยพิมพ์ไว้ก่อนเปลี่ยนเป็นแยกต่อผู้ใช้
 */
export function mergeHistory(own: string[], shared: string[], max = MAX_VALUES): string[] {
  const seen = new Set(own);
  return [...own, ...shared.filter((v) => !seen.has(v) && (seen.add(v), true))].slice(0, max);
}
