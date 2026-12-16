/**
 * ยอดรับ/จ่ายชำระต่อเอกสาร (ฟังก์ชันล้วน ใช้ทั้งหน้าจอและ server)
 * จ่ายหรือรับบางส่วน: แยกยอดก่อน VAT ตามสัดส่วน แล้วคิดหัก ณ ที่จ่ายจากยอดก่อน VAT
 */
import { fromSatang, prorateSatang, toSatang, whtOf } from "./money";

export interface SettlementInput {
  /** ยอดเต็มของเอกสาร (รวม VAT) */
  total: number;
  /** ยอดก่อน VAT ของเอกสาร */
  subTotal: number;
  /** ยอดที่รับ/จ่ายครั้งนี้ */
  amount: number;
  whtRate: number;
  /** ออก 50 ทวิ ไว้แล้ว: ใช้ยอดภาษีตามหนังสือ เฉลี่ยตามสัดส่วนที่จ่าย (null = ยังไม่ออก) */
  certWhtAmount?: number | null;
}

export function settlementLine({ total, subTotal, amount, whtRate, certWhtAmount = null }: SettlementInput): { preVat: number; vat: number; whtAmount: number; net: number } {
  const amountS = toSatang(amount), totalS = toSatang(total);
  const share = (baht: number) => (totalS > 0 ? fromSatang(prorateSatang(toSatang(baht), amountS, totalS)) : null);
  const preVat = share(subTotal) ?? fromSatang(amountS);
  const whtAmount = certWhtAmount !== null ? share(certWhtAmount) ?? fromSatang(toSatang(certWhtAmount)) : whtOf(preVat, whtRate);
  return { preVat, vat: fromSatang(amountS - toSatang(preVat)), whtAmount, net: fromSatang(amountS - toSatang(whtAmount)) };
}

/**
 * อัตราหัก ณ ที่จ่ายเริ่มต้นของรายการค้างจ่าย (ผู้ใช้แก้ได้)
 * defaultWhtRate (ค่าแรงช่าง) → อัตราที่ตรงกับยอดหักในใบสั่งซื้อ → 0
 */
export function defaultExpenseWhtRate(e: { defaultWhtRate?: unknown; whtAmount?: unknown; subTotal?: unknown } | null | undefined, whtRates: readonly number[]): number {
  const preset = Number(e?.defaultWhtRate) || 0;
  if (preset > 0 && whtRates.includes(preset)) return preset;
  const wht = toSatang(e?.whtAmount);
  if (wht <= 0) return 0;
  return whtRates.find((r) => r > 0 && Math.abs(toSatang(whtOf(e?.subTotal, r)) - wht) <= 1) ?? 0;
}
