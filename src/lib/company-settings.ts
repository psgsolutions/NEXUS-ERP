import { DEFAULT_TIMEZONE, isValidTimeZone } from "./datetime";
import { DEFAULT_VAT_RATE } from "./money";

/**
 * ค่าภูมิภาคและภาษีระดับบริษัท (tenant settings) เก็บที่ `companies/{id}.settings` (ใช้ได้ทั้ง client และ server)
 *
 * ทำไม: เขตเวลา สกุลเงิน อัตรา VAT/WHT และรูปแบบวันที่/ตัวเลขเคยฝังในโค้ด (เวลาไทย, THB, 7%, th-TH)
 * บริษัทไทยไม่ต้องตั้งอะไร: ทุกช่องที่ว่างหรือไม่ถูกต้องจะใช้ค่าไทยใน THAI_DEFAULTS ผลลัพธ์จึงเหมือนเดิม
 *
 * ชื่อช่องใน Firestore (companies/{id}.settings.*)
 *  - timezone  เขตเวลา IANA เช่น "Asia/Bangkok"
 *  - currency  สกุลเงินหลัก ISO 4217 เช่น "THB" (ยังไม่รองรับหลายสกุลเงินในบัญชี — เป็นฐานสำหรับเฟสถัดไป)
 *  - locale    รูปแบบตัวเลข/วันที่ BCP 47 เช่น "th-TH", "en-US"
 *  - calendar  "buddhist" (พ.ศ.) หรือ "gregorian" (ค.ศ.) สำหรับวันที่ที่แสดงบนหน้าจอ/เอกสาร
 *  - vatRate   อัตรา VAT (%) เช่น 7
 *  - whtRates  อัตราหัก ณ ที่จ่ายที่เลือกได้ (%) เช่น [0, 1, 2, 3, 5]
 *
 * ค่าที่ยังไม่อยู่ที่นี่: costMethod (stock-lots.ts), minGpPercentForAutoSend (quotation.server.ts) ซึ่งอยู่ใน settings ก้อนเดียวกัน
 */

export type CalendarSystem = "buddhist" | "gregorian";

export interface CompanyRegionalSettings {
  timezone: string;
  currency: string;
  locale: string;
  calendar: CalendarSystem;
  vatRate: number;
  whtRates: number[];
}

export const THAI_DEFAULTS: Readonly<CompanyRegionalSettings> = Object.freeze({
  timezone: DEFAULT_TIMEZONE,
  currency: "THB",
  locale: "th-TH",
  calendar: "buddhist",
  vatRate: DEFAULT_VAT_RATE,
  whtRates: Object.freeze([0, 1, 2, 3, 5]) as unknown as number[],
});

/** อัตราภาษี (%) ที่ยอมรับ: 0–100 และทศนิยมไม่เกิน 2 ตำแหน่ง (money.ts แปลงเป็น basis point) */
export function isValidRate(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 && Math.abs(Math.round(v * 100) - v * 100) < 1e-9;
}

/** รหัสสกุลเงิน ISO 4217 ที่ Intl รู้จัก */
export function isValidCurrency(v: unknown): v is string {
  if (typeof v !== "string" || !/^[A-Z]{3}$/.test(v)) return false;
  try {
    new Intl.NumberFormat("en", { style: "currency", currency: v });
    return true;
  } catch {
    return false;
  }
}

/** locale BCP 47 ที่ Intl รู้จัก เช่น th-TH, en-US */
export function isValidLocale(v: unknown): v is string {
  if (typeof v !== "string" || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(v)) return false;
  try {
    return Intl.NumberFormat.supportedLocalesOf([v]).length > 0;
  } catch {
    return false;
  }
}

const isCalendar = (v: unknown): v is CalendarSystem => v === "buddhist" || v === "gregorian";

function cleanWhtRates(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 20 || !v.every(isValidRate)) return null;
  return Array.from(new Set(v as number[])).sort((a, b) => a - b);
}

/**
 * ค่าตั้งค่าที่ใช้จริงของบริษัท จากข้อมูล `companies/{id}` ทั้งเอกสาร หรือเฉพาะก้อน `settings`
 * ช่องที่ว่าง/ผิดรูปแบบใช้ค่าไทย — ไม่ throw เพื่อไม่ให้ข้อมูลเก่าที่เคยบันทึกผิดทำให้หน้าจอหรือเอกสารพัง
 */
export function resolveCompanySettings(raw: unknown): CompanyRegionalSettings {
  const doc = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const s: Record<string, any> = doc.settings && typeof doc.settings === "object" ? doc.settings : doc;
  return {
    timezone: isValidTimeZone(s.timezone) ? s.timezone : THAI_DEFAULTS.timezone,
    currency: isValidCurrency(s.currency) ? s.currency : THAI_DEFAULTS.currency,
    locale: isValidLocale(s.locale) ? s.locale : THAI_DEFAULTS.locale,
    calendar: isCalendar(s.calendar) ? s.calendar : THAI_DEFAULTS.calendar,
    vatRate: isValidRate(s.vatRate) ? s.vatRate : THAI_DEFAULTS.vatRate,
    whtRates: cleanWhtRates(s.whtRates) ?? [...THAI_DEFAULTS.whtRates],
  };
}

/**
 * ตรวจค่าที่ผู้ใช้ส่งมาแก้ (เฉพาะช่องที่ส่งมา) สำหรับ API ตั้งค่า — คืนข้อความผิดพลาดภาษาไทยรายช่อง
 * ช่องที่ไม่รู้จักถูกตัดทิ้ง
 */
export function validateCompanySettingsPatch(patch: unknown): { value: Partial<CompanyRegionalSettings>; errors: Record<string, string> } {
  const p = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  const value: Partial<CompanyRegionalSettings> = {};
  const errors: Record<string, string> = {};
  if ("timezone" in p) {
    if (isValidTimeZone(p.timezone)) value.timezone = p.timezone;
    else errors.timezone = "เขตเวลาไม่ถูกต้อง (ใช้ชื่อแบบ IANA เช่น Asia/Bangkok)";
  }
  if ("currency" in p) {
    if (isValidCurrency(p.currency)) value.currency = p.currency;
    else errors.currency = "รหัสสกุลเงินไม่ถูกต้อง (ใช้รหัส ISO 3 ตัว เช่น THB)";
  }
  if ("locale" in p) {
    if (isValidLocale(p.locale)) value.locale = p.locale;
    else errors.locale = "รูปแบบภาษา/ภูมิภาคไม่ถูกต้อง (เช่น th-TH, en-US)";
  }
  if ("calendar" in p) {
    if (isCalendar(p.calendar)) value.calendar = p.calendar;
    else errors.calendar = "ปฏิทินต้องเป็น buddhist (พ.ศ.) หรือ gregorian (ค.ศ.)";
  }
  if ("vatRate" in p) {
    if (isValidRate(p.vatRate)) value.vatRate = p.vatRate;
    else errors.vatRate = "อัตรา VAT ต้องอยู่ระหว่าง 0–100 และทศนิยมไม่เกิน 2 ตำแหน่ง";
  }
  if ("whtRates" in p) {
    const w = cleanWhtRates(p.whtRates);
    if (w) value.whtRates = w;
    else errors.whtRates = "อัตราหัก ณ ที่จ่ายต้องเป็นรายการตัวเลข 0–100 อย่างน้อย 1 ค่า";
  }
  return { value, errors };
}

/** จำนวนเงินตาม locale ของบริษัท 2 ตำแหน่ง เช่น th-TH → "1,234.50" (ไม่มีสัญลักษณ์สกุลเงิน) */
export function formatAmount(n: unknown, locale: string = THAI_DEFAULTS.locale): string {
  return (Number(n) || 0).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** จำนวนเงินพร้อมสกุลเงิน เช่น th-TH/THB → "฿1,234.50" */
export function formatCurrency(n: unknown, settings: Pick<CompanyRegionalSettings, "locale" | "currency"> = THAI_DEFAULTS): string {
  return (Number(n) || 0).toLocaleString(settings.locale, { style: "currency", currency: settings.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** ปีที่แสดงตามปฏิทินของบริษัท (ค.ศ. → พ.ศ. ถ้าเป็น buddhist) */
export const displayYear = (gregorianYear: number, calendar: CalendarSystem = THAI_DEFAULTS.calendar): number =>
  calendar === "buddhist" ? gregorianYear + 543 : gregorianYear;
