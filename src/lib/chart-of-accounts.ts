/**
 * ผังบัญชีมาตรฐานของระบบ (รูปแบบ XXXX-XX เท่านั้น) — ครอบคลุมทุกรหัสที่ระบบบันทึกอัตโนมัติ
 * รหัสรุ่นเก่า (213100, 115100, 41100 ...) แปลงด้วย normalizeAccountCode() · แผนย้ายข้อมูล: docs/ACCOUNT_CODE_MIGRATION_TH.md
 * หมวด: 1 สินทรัพย์ · 2 หนี้สิน · 3 ส่วนของเจ้าของ · 4 รายได้ · 5 ต้นทุนและค่าใช้จ่าย
 * (รายงานกำไรขาดทุนอ่านหมวด 4/5 จากรหัสขึ้นต้น)
 */

export type AccountType = "asset" | "liability" | "equity" | "revenue" | "expense";

export interface Account {
  code: string;
  name: string;
  type: AccountType;
}

export const CHART_OF_ACCOUNTS: Account[] = [
  // 1 สินทรัพย์
  { code: "1111-00", name: "เงินสด", type: "asset" },
  { code: "1111-01", name: "เงินสดย่อย", type: "asset" },
  { code: "1112-00", name: "เงินฝากธนาคาร", type: "asset" },
  { code: "1113-00", name: "ลูกหนี้บัตรเครดิต", type: "asset" },
  { code: "1114-00", name: "เงินใน e-Wallet", type: "asset" },
  { code: "1131-00", name: "ลูกหนี้การค้า", type: "asset" },
  { code: "1132-00", name: "ลูกหนี้อื่น", type: "asset" },
  { code: "1133-00", name: "ลูกหนี้เงินประกันผลงาน", type: "asset" },
  { code: "1134-00", name: "เงินทดรองจ่าย", type: "asset" },
  { code: "1141-00", name: "สินค้าคงเหลือ", type: "asset" },
  { code: "1151-00", name: "ภาษีซื้อ", type: "asset" },
  { code: "1152-00", name: "ภาษีซื้อยังไม่ถึงกำหนด", type: "asset" },
  { code: "1154-00", name: "ภาษีเงินได้ถูกหัก ณ ที่จ่าย", type: "asset" },
  { code: "1155-00", name: "ค่าใช้จ่ายจ่ายล่วงหน้า", type: "asset" },
  { code: "1161-00", name: "งานระหว่างทำ (WIP)", type: "asset" },
  { code: "1511-00", name: "อาคารและส่วนปรับปรุง", type: "asset" },
  { code: "1521-00", name: "เครื่องมือและอุปกรณ์", type: "asset" },
  { code: "1531-00", name: "เครื่องใช้สำนักงาน", type: "asset" },
  { code: "1541-00", name: "ยานพาหนะ", type: "asset" },
  { code: "1591-00", name: "ค่าเสื่อมราคาสะสม", type: "asset" },
  // 2 หนี้สิน
  { code: "2111-00", name: "เจ้าหนี้การค้า", type: "liability" },
  { code: "2112-00", name: "เจ้าหนี้อื่น", type: "liability" },
  { code: "2121-00", name: "ภาษีขาย", type: "liability" },
  { code: "2122-00", name: "ภาษีมูลค่าเพิ่มค้างชำระ", type: "liability" },
  { code: "2123-00", name: "ภาษีขายยังไม่ถึงกำหนด", type: "liability" },
  { code: "2131-00", name: "ภาษีหัก ณ ที่จ่ายค้างจ่าย (ภ.ง.ด.1)", type: "liability" },
  { code: "2132-00", name: "ภาษีหัก ณ ที่จ่ายค้างจ่าย", type: "liability" },
  { code: "2133-00", name: "เงินประกันสังคมค้างจ่าย", type: "liability" },
  { code: "2141-00", name: "ค่าใช้จ่ายค้างจ่าย", type: "liability" },
  { code: "2142-00", name: "เงินเดือนค้างจ่าย", type: "liability" },
  { code: "2151-00", name: "เงินรับล่วงหน้าจากลูกค้า", type: "liability" },
  { code: "2211-00", name: "เงินกู้ยืมระยะยาว", type: "liability" },
  // 3 ส่วนของเจ้าของ
  { code: "3111-00", name: "ทุนจดทะเบียน", type: "equity" },
  { code: "3211-00", name: "กำไร (ขาดทุน) สะสม", type: "equity" },
  // 4 รายได้
  { code: "4111-00", name: "รายได้จากการขาย", type: "revenue" },
  { code: "4112-00", name: "รายได้จากการให้บริการ", type: "revenue" },
  { code: "4113-00", name: "รับคืนและส่วนลดจ่าย", type: "revenue" },
  { code: "4211-00", name: "รายได้อื่น", type: "revenue" },
  { code: "4212-00", name: "ดอกเบี้ยรับ", type: "revenue" },
  // 5 ต้นทุนและค่าใช้จ่าย
  { code: "5111-00", name: "ต้นทุนขาย", type: "expense" },
  { code: "5121-00", name: "ต้นทุนบริการ", type: "expense" },
  { code: "5211-00", name: "เงินเดือนและค่าจ้าง", type: "expense" },
  { code: "5212-00", name: "ประกันสังคม", type: "expense" },
  { code: "5300-00", name: "ค่าใช้จ่ายเบ็ดเตล็ดทั่วไป", type: "expense" },
  { code: "5301-00", name: "ค่าเดินทางและพาหนะ", type: "expense" },
  { code: "5302-00", name: "ค่ารับรองลูกค้า", type: "expense" },
  { code: "5303-00", name: "ค่าวัสดุสิ้นเปลืองสำนักงาน", type: "expense" },
  { code: "5304-00", name: "ค่าเช่า", type: "expense" },
  { code: "5305-00", name: "ค่าสาธารณูปโภค", type: "expense" },
  { code: "5306-00", name: "ค่าธรรมเนียมธนาคาร", type: "expense" },
  { code: "5310-00", name: "ค่าเสื่อมราคา", type: "expense" },
  // ผลต่างจากการตรวจนับสต็อก: ขาด = เดบิต (ขาดทุน) · เกิน = เครดิต (ลดค่าใช้จ่าย)
  { code: "5311-00", name: "ผลต่างจากการตรวจนับสินค้า", type: "expense" },
  { code: "5411-00", name: "ดอกเบี้ยจ่าย", type: "expense" },
  { code: "5511-00", name: "ภาษีเงินได้นิติบุคคล", type: "expense" },
];

export const ACCOUNT_TYPE_TH: Record<AccountType, string> = {
  asset: "สินทรัพย์",
  liability: "หนี้สิน",
  equity: "ส่วนของเจ้าของ",
  revenue: "รายได้",
  expense: "ค่าใช้จ่าย",
};

const BY_CODE = new Map(CHART_OF_ACCOUNTS.map((a) => [a.code, a]));

export function findAccount(code: string): Account | undefined {
  return BY_CODE.get(String(code || "").trim());
}

// ---------- รูปแบบรหัสบัญชีเดียวทั้งระบบ: XXXX-XX ----------
// ไฟล์นี้ต้องไม่ import อะไร (scripts/migrate-account-codes.mts โหลดตรงด้วย node --experimental-strip-types)

/** รูปแบบมาตรฐาน: เลข 4 หลัก ขีด เลข 2 หลัก เช่น 2121-00 */
export const ACCOUNT_CODE_PATTERN = /^\d{4}-\d{2}$/;

/**
 * รหัสรุ่นเก่าที่ "ความหมายไม่ตรง" กับการใส่ขีดเฉย ๆ — ต้องแมปตามชื่อบัญชี
 * เช่น 213100 = ภาษีขาย (ผังเก่า) แต่ 2131-00 ในผังปัจจุบัน = ภาษีหัก ณ ที่จ่ายค้างจ่าย (ภ.ง.ด.1)
 * รหัส 5 หลักรุ่นแรก (พบในบันทึกบัญชีเก่า) แมปตามชื่อบัญชีในผังบัญชีปัจจุบัน
 */
export const LEGACY_ACCOUNT_CODES: Readonly<Record<string, string>> = {
  "213100": "2121-00", // ภาษีขาย
  "115100": "1151-00", // ภาษีซื้อ
  "114100": "1161-00", // งานระหว่างทำ (WIP) — ผังเก่า; 1141-00 ปัจจุบัน = สินค้าคงเหลือ
  "11300": "1131-00",  // ลูกหนี้การค้า
  "41100": "4111-00",  // รายได้จากการขาย
};

/** วิธีที่ได้รหัสมาตรฐาน: เดิมถูกแล้ว / ตารางรหัสเก่า / ใส่ขีดตามตำแหน่ง (ต้องตรวจชื่อบัญชี) / แปลงไม่ได้ */
export type AccountCodeSource = "canonical" | "legacy" | "format" | "unknown";

/** แปลงรหัสบัญชีทุกรูปแบบเป็น XXXX-XX พร้อมบอกว่าแปลงด้วยวิธีใด */
export function resolveAccountCode(raw: unknown): { code: string; source: AccountCodeSource } {
  const c = String(raw ?? "").trim();
  if (ACCOUNT_CODE_PATTERN.test(c)) return { code: c, source: "canonical" };
  if (LEGACY_ACCOUNT_CODES[c]) return { code: LEGACY_ACCOUNT_CODES[c], source: "legacy" };
  if (/^\d{6}$/.test(c)) return { code: `${c.slice(0, 4)}-${c.slice(4)}`, source: "format" };
  if (/^\d{4}$/.test(c)) return { code: `${c}-00`, source: "format" };
  return { code: c, source: "unknown" };
}

/** รหัสบัญชีมาตรฐาน XXXX-XX (ใช้ทั้งตอนบันทึกและตอนอ่านข้อมูลเก่า) */
export function normalizeAccountCode(raw: unknown): string {
  return resolveAccountCode(raw).code;
}

export interface AccountCodeFix {
  index: number;
  /** ฟิลด์ของบรรทัดที่เก็บรหัส (accountCode / accountId / code / glAccountId) */
  field: string;
  from: string;
  to: string;
  source: AccountCodeSource;
  /** ต้องให้คนตรวจก่อน: ชื่อบัญชีที่บันทึกไว้ไม่ตรงผังบัญชี หรือรหัสใหม่ไม่มีในผังบัญชี */
  review: string | null;
}

const nameKey = (s: unknown) => String(s ?? "").replace(/\s+/g, "").toLowerCase();

/**
 * แผนแก้รหัสบัญชีในรายการของสมุดรายวัน 1 ใบ (ฟังก์ชันล้วน — ใช้ใน scripts/migrate-account-codes.mts และ unit test)
 * - คืนเฉพาะบรรทัดที่รหัสยังไม่เป็น XXXX-XX
 * - แปลงด้วยตารางรหัสเก่า (legacy) = แก้ได้ทันที
 * - แปลงด้วยการใส่ขีด (format) ต้องมีชื่อบัญชีเดิมตรงกับผังบัญชี มิฉะนั้น "ต้องตรวจ" (กันกรณีแบบ 213100 ≠ 2131-00)
 */
export function planAccountCodeFixes(lines: unknown, fields: string[] = ["accountCode", "accountId", "code"]): AccountCodeFix[] {
  const out: AccountCodeFix[] = [];
  (Array.isArray(lines) ? lines : []).forEach((l: any, index: number) => {
    const field = fields.find((f) => l?.[f] !== undefined && l?.[f] !== null && String(l[f]).trim() !== "");
    if (!field) return;
    const from = String(l[field]).trim();
    if (!from) return;
    const { code, source } = resolveAccountCode(from);
    if (source === "canonical") return;
    const acct = BY_CODE.get(code);
    let review: string | null = null;
    if (source === "unknown") review = "รูปแบบรหัสไม่รู้จัก";
    else if (!acct) review = `ไม่มีรหัส ${code} ในผังบัญชี`;
    else if (source === "format" && !l?.accountName) review = `ไม่มีชื่อบัญชีเดิมให้ยืนยันว่า ${from} = ${code} ${acct.name}`;
    else if (source === "format" && nameKey(l.accountName) !== nameKey(acct.name)) {
      review = `ชื่อบัญชีเดิม "${l.accountName}" ไม่ตรงกับ ${code} ${acct.name}`;
    }
    out.push({ index, field, from, to: code, source, review });
  });
  return out;
}

/** สมุดรายวันที่ใช้บันทึกด้วยมือ */
export const BOOK_TYPES = [
  { code: "JV", name: "สมุดรายวันทั่วไป" },
  { code: "RV", name: "สมุดรายวันรับเงิน" },
  { code: "PV", name: "สมุดรายวันจ่ายเงิน" },
  { code: "SV", name: "สมุดรายวันขาย" },
  { code: "PJ", name: "สมุดรายวันซื้อ" },
];
