/** ตรวจช่องติดต่อระหว่างกรอก · คืน "" = ใช้ได้หรือว่าง (ช่องบังคับให้ฟอร์มตรวจเอง) */

export function emailProblem(raw: unknown): string {
  const v = String(raw ?? "").trim();
  return !v || /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/.test(v) ? "" : "รูปแบบอีเมลไม่ถูกต้อง เช่น name@company.co.th";
}

const EXT = /\s*(?:ต่อ|ext\.?|#)\s*\d{1,6}(?:\s*-\s*\d{1,6})?$/i;
const THAI_PHONE = [/^0[689]\d{8}$/, /^0[2-57]\d{7}$/, /^1800\d{6}$/, /^1\d{3}$/];

function phoneOk(text: string): boolean {
  const digits = text.replace(/\D/g, "");
  const thai = /^\+\s*66/.test(text);
  if (/^\+/.test(text) && !thai) return digits.length >= 8 && digits.length <= 15;
  const local = thai ? `0${digits.slice(2).replace(/^0/, "")}` : digits;
  return THAI_PHONE.some((r) => r.test(local));
}

/** มือถือ 10 หลัก เบอร์บ้าน 9 หลัก 1800 สายด่วน 4 หลัก +66 และต่างประเทศ · หลายเบอร์คั่นด้วย , หรือ / · มีเบอร์ต่อ และช่วงเบอร์ เช่น 02-123-4567-9 ได้ */
export function phoneProblem(raw: unknown): string {
  const v = String(raw ?? "").replace(/[๐-๙]/g, (d) => String("๐๑๒๓๔๕๖๗๘๙".indexOf(d)));
  for (const part of v.split(/[,/]/).map((x) => x.trim().replace(EXT, "")).filter(Boolean)) {
    if (/[^\d\s().+-]/.test(part)) return "เบอร์โทรมีตัวอักษรที่ไม่ใช่ตัวเลข";
    if (!phoneOk(part) && !phoneOk(part.replace(/\s*-\s*\d{1,2}$/, ""))) return "เบอร์โทรไม่ครบหรือเกิน (มือถือ 10 หลัก เบอร์บ้าน 9 หลัก)";
  }
  return "";
}
