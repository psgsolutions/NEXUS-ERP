/**
 * เงินบาทแบบไม่มีทศนิยมลอยตัว — คำนวณเป็น "สตางค์" (จำนวนเต็ม) แล้วค่อยแปลงกลับเป็นบาทตอนบันทึก/แสดงผล
 *
 * ทำไม: 1.005 * 100 ใน JavaScript = 100.49999999999999 → Math.round ปัดเป็น 1.00 แทนที่จะเป็น 1.01
 * และ 0.1 + 0.2 ≠ 0.3 ทำให้ VAT / ภาษีหัก ณ ที่จ่าย คลาดไป 1 สตางค์ในบางยอด
 *
 * กติกา
 *  - toSatang(): แปลงบาท → สตางค์ ปัดครึ่งขึ้นออกจากศูนย์ (ROUND_HALF_UP แบบที่ใช้ในเอกสารภาษี)
 *  - การคูณ/หารด้วยอัตราภาษีทำเป็นจำนวนเต็ม (BigInt) แล้วปัดครั้งเดียวที่ท้ายสุด
 *  - อัตราภาษีรับเป็น % (7, 3, 1.5) และแปลงเป็น basis point (700, 300, 150) ภายใน
 *  - ฟังก์ชันที่ลงท้าย "Satang" รับ/คืนสตางค์, ที่เหลือรับ/คืนบาท (number 2 ตำแหน่ง) เพื่อแทนที่โค้ดเดิมได้ทันที
 */

export const DEFAULT_VAT_RATE = 7;

const toNum = (v: unknown): number => {
  const n = Number(typeof v === "string" ? v.replace(/,/g, "") : v);
  return Number.isFinite(n) ? n : 0;
};

/** ปัดครึ่งออกจากศูนย์ (2.5 → 3, -2.5 → -3) */
function roundHalfAway(x: number): number {
  const r = Math.sign(x) * Math.floor(Math.abs(x) + 0.5);
  return r === 0 ? 0 : r; // ไม่คืน -0
}

/** บาท → สตางค์ (จำนวนเต็ม) · ตัดเศษลอยตัวด้วย toPrecision(15) ก่อนปัด เช่น 1.005 → 101 */
export function toSatang(baht: unknown): number {
  const x = toNum(baht) * 100;
  return roundHalfAway(Number(x.toPrecision(15)));
}

/** สตางค์ → บาท */
export function fromSatang(satang: number): number {
  const b = satang / 100;
  return b === 0 ? 0 : b;
}

/** ปัดเป็นบาท 2 ตำแหน่งแบบไม่เพี้ยน (ใช้แทน Math.round(n * 100) / 100) */
export function roundBaht(baht: unknown): number {
  return fromSatang(toSatang(baht));
}

/** รวมเงินหลายยอด (ปัดสตางค์ทีละยอดแล้วรวม จึงเท่ากับผลบวกของตัวเลขที่พิมพ์) */
export function sumBaht(amounts: Iterable<unknown>): number {
  let s = 0;
  for (const a of amounts) s += toSatang(a);
  return fromSatang(s);
}

/** รวมยอดตามชื่อ เรียงมากไปน้อย ตัดที่ไม่เกิน 0 ออก (เช่น ผู้ขายที่ซื้อมากสุด) */
export function topSums(pairs: Iterable<[string, unknown]>, limit = 5): [string, number][] {
  const m = new Map<string, number>();
  for (const [k, v] of pairs) m.set(k, (m.get(k) || 0) + toSatang(v));
  return [...m].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k, s]) => [k, fromSatang(s)]);
}

/** หารจำนวนเต็มแล้วปัดครึ่งออกจากศูนย์ (ใช้ BigInt กันล้นเมื่อคูณหลายตัว) */
export function divRound(numerator: bigint | number, denominator: bigint | number): number {
  // ทุกจุดที่เรียกส่งจำนวนเต็ม (สตางค์ / basis point) — กันพลาดด้วยการปัดก่อนแปลงเป็น BigInt
  const n = typeof numerator === "bigint" ? numerator : BigInt(Math.round(numerator));
  const d = typeof denominator === "bigint" ? denominator : BigInt(Math.round(denominator));
  if (d === BigInt(0)) return 0;
  let q = n / d;
  const r = n % d;
  const twiceR = (r < BigInt(0) ? -r : r) * BigInt(2);
  const absD = d < BigInt(0) ? -d : d;
  if (twiceR >= absD) q += (n < BigInt(0)) !== (d < BigInt(0)) ? -BigInt(1) : BigInt(1);
  return Number(q);
}

/** อัตรา % → basis point (7 → 700, 1.5 → 150) */
export function rateBp(ratePct: unknown): number {
  return Math.max(0, roundHalfAway(Number((toNum(ratePct) * 100).toPrecision(15))));
}

/** ยอด (สตางค์) × อัตรา % ปัดเป็นสตางค์ */
export function percentOfSatang(satang: number, ratePct: unknown): number {
  return divRound(BigInt(satang) * BigInt(rateBp(ratePct)), BigInt(10000));
}

/** VAT ของยอดก่อน VAT (สตางค์) */
export function vatOnBaseSatang(baseSatang: number, ratePct: unknown = DEFAULT_VAT_RATE): number {
  return percentOfSatang(baseSatang, ratePct);
}

/** แยกยอดรวม VAT (สตางค์) เป็นยอดก่อน VAT + VAT — สองส่วนรวมกันเท่ายอดเดิมพอดีเสมอ */
export function splitVatInclusiveSatang(totalSatang: number, ratePct: unknown = DEFAULT_VAT_RATE): { base: number; vat: number } {
  const base = divRound(BigInt(totalSatang) * BigInt(10000), BigInt(10000 + rateBp(ratePct)));
  return { base, vat: totalSatang - base };
}

/** ฐานภาษีจากยอด VAT (สตางค์) เช่น VAT 70.00 → ฐาน 1,000.00 (ใช้ประมาณฐานใน ภ.พ.30 จากรายการบัญชีภาษี) */
export function baseFromVatSatang(vatSatang: number, ratePct: unknown = DEFAULT_VAT_RATE): number {
  const bp = rateBp(ratePct);
  return bp > 0 ? divRound(BigInt(vatSatang) * BigInt(10000), BigInt(bp)) : 0;
}

/** ยอด (สตางค์) × a / b ปัดครั้งเดียว — ใช้แบ่งตามสัดส่วน เช่น ส่วนก่อน VAT ของยอดที่ชำระ */
export function prorateSatang(satang: number, part: number, whole: number): number {
  return whole === 0 ? 0 : divRound(BigInt(satang) * BigInt(part), BigInt(whole));
}

// ---------- เวอร์ชันรับ/คืนบาท (แทนที่สูตรเดิมทีละจุด) ----------

/** VAT ของยอดก่อน VAT (บาท) */
export function vatOf(baseBaht: unknown, ratePct: unknown = DEFAULT_VAT_RATE): number {
  return fromSatang(vatOnBaseSatang(toSatang(baseBaht), ratePct));
}

/** ภาษีหัก ณ ที่จ่ายของฐาน (บาท) */
export function whtOf(baseBaht: unknown, ratePct: unknown): number {
  return fromSatang(percentOfSatang(toSatang(baseBaht), ratePct));
}

/** แยกยอดรวม VAT (บาท) → { subTotal, vatAmount } */
export function splitVatInclusive(totalBaht: unknown, ratePct: unknown = DEFAULT_VAT_RATE): { subTotal: number; vatAmount: number } {
  const { base, vat } = splitVatInclusiveSatang(toSatang(totalBaht), ratePct);
  return { subTotal: fromSatang(base), vatAmount: fromSatang(vat) };
}
