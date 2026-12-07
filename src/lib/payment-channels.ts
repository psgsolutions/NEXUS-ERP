/**
 * ช่องทางรับ/จ่ายเงินที่ผูกกับทะเบียนบัญชีธนาคาร (ฟังก์ชันล้วน)
 *  - บัญชีธนาคาร (ออมทรัพย์/กระแสรายวัน/ฝากประจำ) ลงบัญชี 1112-00 เงินฝากธนาคาร
 *  - กระเป๋าเงินอิเล็กทรอนิกส์ (e-Wallet เช่น บัญชีร้านค้าของผู้ให้บริการรับชำระ) ลงบัญชี 1114-00 เงินใน e-Wallet
 *    รับ/จ่ายด้วยวิธี "EWALLET" เท่านั้น ส่วนโอนเงิน/เช็คต้องเป็นบัญชีธนาคาร
 *    ย้ายเงินจาก e-Wallet เข้าธนาคาร (ถอนเงิน) บันทึกเป็นรายการโอนระหว่างบัญชีในสมุดรายวัน Dr 1112-00 / Cr 1114-00
 */
export const BANK_ACCOUNT_TYPES = ["SAVINGS", "CURRENT", "FIXED", "EWALLET"] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export const BANK_GL = { code: "1112-00", name: "เงินฝากธนาคาร" } as const;
export const EWALLET_GL = { code: "1114-00", name: "เงินใน e-Wallet" } as const;
export const EWALLET_METHOD = { label: "e-Wallet", account: EWALLET_GL } as const;

export function normalizeAccountType(v: unknown): BankAccountType {
  const t = String(v ?? "").toUpperCase();
  return (BANK_ACCOUNT_TYPES as readonly string[]).includes(t) ? (t as BankAccountType) : "SAVINGS";
}

/** รหัสบัญชีแยกประเภทของบัญชีในทะเบียน */
export function glOfAccountType(type: unknown): { code: string; name: string } {
  return normalizeAccountType(type) === "EWALLET" ? EWALLET_GL : BANK_GL;
}

/**
 * ตรวจว่าวิธีรับ/จ่ายตรงกับชนิดบัญชีที่เลือก คืนข้อความผิดพลาด (ไทย) หรือ null
 * accountType = null คือไม่ได้เลือกจากทะเบียน (พิมพ์ชื่อบัญชีเอง แบบข้อมูลรุ่นเก่า)
 */
export function channelProblem(method: string, accountType: string | null): string | null {
  if (method === "CASH") return null;
  const isWallet = accountType !== null && normalizeAccountType(accountType) === "EWALLET";
  if (method === "EWALLET") {
    if (accountType === null) return "กรุณาเลือกบัญชี e-Wallet จากทะเบียนบัญชี";
    return isWallet ? null : "บัญชีที่เลือกไม่ใช่บัญชี e-Wallet";
  }
  return isWallet ? "บัญชี e-Wallet ใช้กับวิธี e-Wallet เท่านั้น" : null;
}
