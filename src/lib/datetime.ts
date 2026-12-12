/**
 * วันที่/เวลาตามเขตเวลาของบริษัท (ใช้ได้ทั้ง client และ server — ไม่มีโค้ดฐานข้อมูล)
 *
 * ทำไม: เดิมโค้ดบวก 7 ชั่วโมงเอง (`new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)`) กระจายอยู่หลายสิบไฟล์
 * ทำให้รองรับบริษัทนอกประเทศไทยไม่ได้ ไฟล์นี้รวมสูตรไว้ที่เดียวและรับเขตเวลา IANA (เช่น "Asia/Bangkok", "Asia/Singapore")
 * จาก `companies/{id}.settings.timezone` (ดู company-settings.ts) ถ้าไม่ระบุใช้เวลาไทย
 *
 * กติกา
 *  - ทุกฟังก์ชันหา "ส่วนต่างเวลา" (offset) ของเขตเวลา ณ ขณะนั้น แล้วใช้สูตรเดิม `new Date(ms + offset).toISOString()`
 *    ผลลัพธ์ของเวลาไทยจึงตรงกับโค้ดเดิมทุกตัวอักษร (Asia/Bangkok คงที่ +07:00 ไม่มีเวลาออมแสง)
 *  - เขตเวลาที่มีเวลาออมแสง (เช่น Europe/London) คิด offset ตามวันนั้น ๆ ผ่าน Intl
 *  - ห้ามบวก/ลบชั่วโมงเองในโค้ดอื่น ให้เรียกฟังก์ชันในไฟล์นี้ (กฎข้อ 6 ใน AGENTS.md)
 */

export const DEFAULT_TIMEZONE = "Asia/Bangkok";

const MINUTE = 60_000;
const DAY = 86_400_000;

/** เขตเวลาที่ offset คงที่ (ไม่ต้องเรียก Intl): นาทีจาก UTC */
const FIXED_OFFSET_MIN: Record<string, number> = { "Asia/Bangkok": 420, UTC: 0, "Etc/UTC": 0 };

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterOf(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

/** เป็นชื่อเขตเวลา IANA ที่ระบบรู้จักหรือไม่ */
export function isValidTimeZone(tz: unknown): tz is string {
  // ชื่อ IANA เท่านั้น (เช่น Asia/Bangkok) — ไม่รับ "+07:00" แม้ Intl รุ่นใหม่จะรับ เพื่อให้ค่าที่บันทึกเป็นรูปแบบเดียว
  if (typeof tz !== "string" || !/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(tz)) return false;
  if (tz in FIXED_OFFSET_MIN) return true;
  try {
    formatterOf(tz);
    return true;
  } catch {
    return false;
  }
}

/** เขตเวลาที่ใช้ได้จริง: ค่าว่าง/ไม่รู้จัก → เวลาไทย */
export function safeTimeZone(tz: unknown): string {
  return isValidTimeZone(tz) ? tz : DEFAULT_TIMEZONE;
}

/** ส่วนต่างเวลา (ms) ของเขตเวลา ณ เวลา ms (UTC) เช่น เวลาไทย = 25,200,000 */
export function timeZoneOffsetMs(ms: number, tz: string = DEFAULT_TIMEZONE): number {
  const zone = safeTimeZone(tz);
  const fixed = FIXED_OFFSET_MIN[zone];
  if (fixed !== undefined) return fixed * MINUTE;
  const p: Record<string, number> = {};
  for (const part of formatterOf(zone).formatToParts(new Date(ms))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * ms (UTC) จากค่าใด ๆ: Date, ตัวเลข ms, Firestore Timestamp ({seconds} / {_seconds} / toMillis / toDate) หรือข้อความ ISO
 * แปลงไม่ได้ → NaN
 */
export function toMillis(value: any): number {
  if (value == null || value === "") return NaN;
  if (typeof value === "number") return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") return Date.parse(value);
  if (typeof value.toMillis === "function") return value.toMillis();
  const secs = value.seconds ?? value._seconds;
  if (typeof secs === "number") return secs * 1000;
  if (typeof value.toDate === "function") return value.toDate().getTime();
  return NaN;
}

/** "YYYY-MM-DDTHH:mm:ss.sssZ" ที่เลื่อนเป็นเวลาท้องถิ่นแล้ว (ตัวอักษร Z ไม่ได้แปลว่า UTC) — ใช้ตัดเอาวันที่/เวลา */
export function zonedIso(value: any, tz: string = DEFAULT_TIMEZONE): string {
  const ms = toMillis(value);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + timeZoneOffsetMs(ms, tz)).toISOString();
}

/** วันที่ "YYYY-MM-DD" ตามเขตเวลา (แปลงไม่ได้ → "") */
export const dateKeyIn = (value: any, tz: string = DEFAULT_TIMEZONE): string => zonedIso(value, tz).slice(0, 10);

/**
 * วันที่ของเอกสาร "YYYY-MM-DD" จากค่าที่เก็บได้หลายแบบ (แปลงไม่ได้ → "")
 *  - ข้อความวันที่ล้วน หรือไม่ระบุเขตเวลา = วันที่ที่ผู้ใช้กรอก คืนตามเดิม ไม่เลื่อนวัน
 *  - Timestamp, Date หรือข้อความ ISO ที่ระบุเขตเวลา (Z, +07:00) = ขณะเวลา แปลงตามเขตเวลาบริษัท
 */
export function docDateKey(value: any, tz: string = DEFAULT_TIMEZONE): string {
  if (typeof value === "string" && !/T.*(Z|[+-]\d{2}:?\d{2})$/.test(value)) return value.split("T")[0];
  return dateKeyIn(value, tz);
}

/** เดือน "YYYY-MM" ตามเขตเวลา */
export const monthKeyIn = (value: any, tz: string = DEFAULT_TIMEZONE): string => zonedIso(value, tz).slice(0, 7);

/** เวลา "HH:mm" ตามเขตเวลา */
export const timeIn = (value: any, tz: string = DEFAULT_TIMEZONE): string => zonedIso(value, tz).slice(11, 16);

/** วันนี้ "YYYY-MM-DD" ตามเขตเวลา */
export const todayIn = (tz: string = DEFAULT_TIMEZONE, now: number = Date.now()): string => dateKeyIn(now, tz);

/** เดือนนี้ "YYYY-MM" ตามเขตเวลา */
export const thisMonthIn = (tz: string = DEFAULT_TIMEZONE, now: number = Date.now()): string => monthKeyIn(now, tz);

/** ปี/เดือน/วัน (ค.ศ., เดือน 1-12) ตามเขตเวลา */
export function zonedParts(value: any, tz: string = DEFAULT_TIMEZONE): { year: number; month: number; day: number; hour: number; minute: number } | null {
  const iso = zonedIso(value, tz);
  if (!iso) return null;
  const d = new Date(iso);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

/** บวก/ลบวันจากวันที่ "YYYY-MM-DD" ตามปฏิทิน (ไม่ขึ้นกับเขตเวลา) */
export function addDays(dateKey: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey);
  if (!m) return "";
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * DAY).toISOString().slice(0, 10);
}

/** บวก/ลบเดือนจาก "YYYY-MM" */
export function addMonths(monthKey: string, months: number): string {
  const m = /^(\d{4})-(\d{2})/.exec(monthKey);
  if (!m) return "";
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + months, 1)).toISOString().slice(0, 7);
}

/** ms (UTC) ของเวลา 00:00 ของวันที่ "YYYY-MM-DD" ตามเขตเวลา (แทน `new Date(d + "T00:00:00+07:00")`) */
export function startOfDayMs(dateKey: string, tz: string = DEFAULT_TIMEZONE): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey);
  if (!m) return NaN;
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // offset ณ เที่ยงคืนท้องถิ่น: เดาจาก offset ของเวลา UTC เดียวกันแล้วปรับอีกรอบ (ถูกต้องรอบวันเปลี่ยนเวลาออมแสง)
  const guess = wall - timeZoneOffsetMs(wall, tz);
  return wall - timeZoneOffsetMs(guess, tz);
}
