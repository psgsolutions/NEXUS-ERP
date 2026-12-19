/**
 * ช่องกรอกจำนวนเงิน/ตัวเลข: ใส่ , คั่นหลักพันระหว่างพิมพ์ (ผู้ใช้สั่ง 2026-12-19)
 * ค่าที่ส่งออกจากช่อง (value) ไม่มี , เสมอ จึงใช้กับสูตรและการบันทึกเดิมได้โดยไม่ต้องแก้
 */
export interface NumberTypingOptions {
  /** ทศนิยมสูงสุด (เงิน = 2, 0 = จำนวนเต็ม) */
  decimals?: number;
  /** ติดลบได้ (เช่น ปรับปรุงยอด) */
  negative?: boolean;
}
const isValueChar = (c: string) => /[\d.-]/.test(c);
/** เลขไทยเป็นเลขอารบิก */
const arabic = (s: string) => s.replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0e50));

/** ตัดให้เหลือตัวเลขที่พิมพ์ค้างไว้ได้ เช่น "1,234." → "1234." · ว่างหรือยังพิมพ์ไม่ครบก็คืนตามนั้น */
export function cleanNumberText(text: unknown, { decimals = 2, negative = false }: NumberTypingOptions = {}): string {
  const s = arabic(String(text ?? ""));
  const minus = negative && /^[^\d.]*-/.test(s) ? "-" : "";
  const digits = s.replace(/[^\d.]/g, "");
  const dot = digits.indexOf(".");
  const rawInt = dot < 0 ? digits : digits.slice(0, dot);
  const int = rawInt.replace(/^0+(?=\d)/, "");
  if (dot < 0 || decimals <= 0) return minus + int;
  return `${minus}${int || "0"}.${digits.slice(dot + 1).replace(/\./g, "").slice(0, decimals)}`;
}

/** ใส่ , คั่นหลักพัน คงจุดและทศนิยมที่พิมพ์ค้างไว้: "1234.5" → "1,234.5" */
export function groupDigits(value: unknown): string {
  const s = String(value ?? "");
  const m = s.match(/^(-?)(\d*)(\..*)?$/);
  return m ? `${m[1]}${m[2].replace(/\B(?=(\d{3})+$)/g, ",")}${m[3] || ""}` : s;
}

/**
 * หลังผู้ใช้พิมพ์ ลบ หรือวางในช่อง: คืนข้อความที่แสดง ค่าที่เก็บ และตำแหน่งเคอร์เซอร์ใหม่
 * text/caret = ค่าและ selectionStart ของช่องหลังพิมพ์ · ตั้งเคอร์เซอร์ตามที่คืนหลังวาดใหม่ จะได้ไม่กระโดดไปท้ายช่อง
 */
export function typeNumber(text: string, caret: number | null, opts: NumberTypingOptions = {}): { text: string; value: string; caret: number } {
  const value = cleanNumberText(text, opts);
  const shown = groupDigits(value);
  if (caret === null || caret >= text.length) return { text: shown, value, caret: shown.length };
  // เคอร์เซอร์อยู่หลังตัวเลขตัวเดิม: นับตัวเลขที่อยู่ด้านขวา (เลข 0 นำหน้าที่ถูกตัดอยู่ด้านซ้าย จึงไม่กระทบ)
  const right = cleanRight(text.slice(caret), shown);
  let at = shown.length;
  for (let left = right; at > 0 && left > 0; at--) if (isValueChar(shown[at - 1])) left--;
  if (shown[at - 1] === ",") at--; // อยู่หน้า , เสมอ: กดลบครั้งต่อไปจะลบตัวเลข ไม่ใช่ลบ ,
  return { text: shown, value, caret: at };
}
const cleanRight = (tail: string, shown: string) => Math.min([...arabic(tail)].filter(isValueChar).length, [...shown].filter(isValueChar).length);
