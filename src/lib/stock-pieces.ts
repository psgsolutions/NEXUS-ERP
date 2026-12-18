/**
 * เศษสายแยกทีละชิ้นในแต่ละ Lot (ผู้ใช้ตัดสิน 2026-12-18): "50 ขด + เศษ 72, 40 ม." ไม่รวมเศษเป็นยอดเดียว
 * เพื่อหยิบเศษที่ยาวพอดีกับงานไปใช้ได้ (ใช้ได้ทั้ง server และหน้าจอ ไม่แตะฐานข้อมูล)
 *
 * ยอดใน Lot ยังเป็นหน่วยเล็กสุดยอดเดียว (qtyRemaining) ต้นทุนและ FIFO จึงเหมือนเดิม เก็บเพิ่มแค่
 *   packSize = 1 บรรจุภัณฑ์หลักของ Lot นี้ยาวกี่ ม. (ค่าตอนรับเข้า)  offcuts = ความยาวเศษแต่ละชิ้น
 *   บรรจุภัณฑ์เต็ม = (qtyRemaining − ผลรวม offcuts) ÷ packSize
 * ใช้เฉพาะสินค้าหลายหน่วยที่หน่วยเล็กสุดเป็นความยาว (หัว RJ45 นับเป็นหัวต่อไปได้ ไม่ต้องแยกชิ้น)
 */
import { productMainUnit } from "@/lib/main-unit-price";
import { productUnitChain, unitName, unitsEnabled } from "@/lib/product-units";
import { packsText, stockText, type StockText } from "@/lib/stock-packs";
import { fifoOrder, type LotAllocation, type LotPick, type OpenLot } from "@/lib/stock-lots";

type Doc = Record<string, any>;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const EPS = 1e-6;
const same = (a: number, b: number) => Math.abs(a - b) < EPS;
const sum = (a: number[]) => r4(a.reduce((t, x) => t + x, 0));
const LENGTH_UNITS = new Set(["ม.", "ซม.", "ฟุต", "ft", "หลา"]);

/** ความยาวต่อบรรจุภัณฑ์หลัก เมื่อสินค้าต้องแยกเศษทีละชิ้น · ไม่ต้องแยก = 0 */
export function piecePackSize(product: Doc | null | undefined): number {
  if (!unitsEnabled(product)) return 0;
  const main = productMainUnit(product);
  return main.rate > 1 && LENGTH_UNITS.has(unitName(main.baseUnit)) ? main.rate : 0;
}

export interface LotPieces { packSize: number; full: number; offcuts: number[] }

/**
 * แยกยอดคงเหลือของ Lot เป็นบรรจุภัณฑ์เต็ม + เศษ
 * Lot เก่าที่ยังไม่มีข้อมูลเศษ หรือข้อมูลเศษไม่ตรงกับยอด = คิดจากยอด (เศษชิ้นเดียว) ยอดรวมไม่มีวันเพี้ยน
 */
export function lotPieces(remaining: number, packSize: number, offcuts?: unknown): LotPieces {
  const left = Math.max(0, r4(Number(remaining) || 0));
  const cuts = (Array.isArray(offcuts) ? offcuts : []).map((x) => r4(Number(x) || 0)).filter((x) => x > 0);
  const rest = r4(left - sum(cuts));
  const full = Math.floor((rest + EPS) / packSize), tail = r4(rest - full * packSize);
  if (rest >= 0) return { packSize, full, offcuts: [...cuts, ...(tail > 0 ? [tail] : [])].sort((a, b) => b - a) };
  return lotPieces(left, packSize);
}

/** ข้อมูลที่เขียนลง Lot */
export const pieceFields = (remaining: number, packSize: number, offcuts?: unknown) => {
  const p = lotPieces(remaining, packSize, offcuts);
  return { packSize, offcuts: p.offcuts };
};

export interface PieceLot extends OpenLot { packSize?: number; offcuts?: number[] }
/** piece = ตัดจากเศษที่ยาวเท่านี้ หรือเท่า packSize = แกะบรรจุภัณฑ์ใหม่ · ไม่ระบุ = ระบบเลือกชิ้นให้ใน Lot นั้น */
export interface PiecePick extends LotPick { piece?: number }
/** from = ความยาวของชิ้นก่อนตัด · qty = ตัดไปเท่าไร */
export interface PieceCut { from: number; qty: number }
export interface PieceAllocation extends LotAllocation { cuts: PieceCut[] }
export interface PieceResult {
  allocations: PieceAllocation[];
  short: number;
  /** เศษที่เหลือของ Lot ที่ถูกตัด */
  after: Map<string, number[]>;
  /** ไม่มีชิ้นไหนยาวพอ จึงต้องใช้หลายเศษรวมกัน (สายต้องต่อ) — หน้าจอควรเตือน */
  joined: boolean;
}

interface Piece { len: number; orig: number }
interface State { lot: PieceLot; pack: number; full: number; cuts: Piece[]; used: PieceCut[] }

/**
 * จัดสรรของที่ตัดออก qty (หน่วยเล็กสุด): ที่เลือกเองก่อน ที่เหลือระบบเลือก
 *  1) ครบบรรจุภัณฑ์ = หยิบขดเต็มตามลำดับเข้าก่อนออกก่อน
 *  2) ส่วนที่ไม่เต็มขด = เศษที่สั้นที่สุดที่ยังยาวพอ (พอดีที่สุด) จาก Lot ใดก็ได้
 *  3) ไม่มีเศษที่ยาวพอ = แกะขดใหม่ · ไม่มีขดเต็มแล้ว = รวมหลายเศษ (joined)
 * ต้นทุนเป็นของ Lot ที่ตัดจริงเสมอ · short = ส่วนที่ไม่มี Lot รองรับ (เหมือน allocateLots)
 */
export function allocatePieces(lots: PieceLot[], qty: number, manual: PiecePick[] = [], defaultPack = 0): PieceResult {
  const states: State[] = fifoOrder(lots).map((lot) => {
    const p = lotPieces(lot.remaining, Number(lot.packSize) > 0 ? Number(lot.packSize) : defaultPack, lot.offcuts);
    return { lot, pack: p.packSize, full: p.full, cuts: p.offcuts.map((len) => ({ len, orig: len })), used: [] };
  });
  let joined = false;
  const cut = (s: State, p: Piece, q: number) => { s.used.push({ from: p.len, qty: q }); p.len = r4(p.len - q); };
  const open = (s: State, q: number) => { s.full -= 1; s.used.push({ from: s.pack, qty: q }); if (s.pack - q > EPS) s.cuts.push({ len: r4(s.pack - q), orig: -1 }); };

  const take = (pool: State[], want: number): number => {
    let need = r4(want);
    for (const s of pool) for (; s.full > 0 && need + EPS >= s.pack; need = r4(need - s.pack)) open(s, s.pack);
    while (need > EPS) {
      const pieces = pool.flatMap((s) => s.cuts.filter((p) => p.len > EPS).map((p) => ({ s, p })));
      const fit = pieces.filter((x) => x.p.len + EPS >= need).sort((a, b) => a.p.len - b.p.len)[0];
      if (fit) { cut(fit.s, fit.p, Math.min(need, fit.p.len)); return 0; }
      const fresh = pool.find((s) => s.full > 0);
      if (fresh) { const q = Math.min(need, fresh.pack); open(fresh, q); need = r4(need - q); continue; }
      const longest = pieces.sort((a, b) => b.p.len - a.p.len)[0];
      if (!longest) break;
      joined = true;
      need = r4(need - longest.p.len);
      cut(longest.s, longest.p, longest.p.len);
    }
    return need;
  };

  let need = r4(qty);
  for (const m of manual) {
    const q = r4(Number(m?.qty) || 0), piece = r4(Number(m?.piece) || 0);
    if (!m?.lotNo || q <= 0) continue;
    const s = states.find((x) => x.lot.lotNo === m.lotNo);
    if (!s) throw new Error(`ไม่พบ Lot ${m.lotNo} ที่ยังมีของสำหรับสินค้านี้`);
    if (q > need + EPS) throw new Error("จำนวนที่เลือกจาก Lot เกินจำนวนที่ตัดออก");
    if (!piece) {
      const left = r4(s.full * s.pack + sum(s.cuts.map((p) => p.len)));
      if (q > left + EPS) throw new Error(`Lot ${m.lotNo} คงเหลือ ${left} ไม่พอ (เลือก ${q})`);
      take([s], q);
    } else if (same(piece, s.pack)) {
      if (Math.ceil(q / s.pack - EPS) > s.full) throw new Error(`Lot ${m.lotNo} เหลือบรรจุภัณฑ์เต็ม ${s.full} ไม่พอ`);
      for (let left = q; left > EPS; left = r4(left - s.pack)) open(s, Math.min(left, s.pack));
    } else {
      // ชิ้นที่ยังไม่ถูกตัดในรายการนี้เท่านั้น: เลือกเศษยาวเท่ากันสองครั้ง = คนละชิ้น
      const p = s.cuts.find((x) => same(x.orig, piece) && same(x.len, x.orig));
      if (!p) throw new Error(`ไม่พบเศษ ${piece} ใน Lot ${m.lotNo} (อาจถูกใช้ไปแล้ว)`);
      if (q > p.len + EPS) throw new Error(`เศษ ${piece} ใน Lot ${m.lotNo} สั้นกว่าที่ต้องการ (${q})`);
      cut(s, p, Math.min(q, p.len));
    }
    need = r4(need - q);
  }
  need = take(states, Math.max(0, need));

  const hit = states.filter((s) => s.used.length);
  return {
    allocations: hit.map((s) => ({ lotNo: s.lot.lotNo, qty: sum(s.used.map((u) => u.qty)), unitCost: s.lot.unitCost, cuts: s.used })),
    short: need > EPS ? need : 0,
    after: new Map(hit.map((s) => [s.lot.lotNo, s.cuts.map((p) => p.len).filter((x) => x > EPS).sort((a, b) => b - a)])),
    joined,
  };
}

/**
 * แก้รายการเศษให้ตรงกับของจริงโดยยอดรวมเท่าเดิม (เช่น ระบบจดว่าเศษ 112 ม. แต่ของจริงเป็น 72 กับ 40)
 * คืนข้อความเมื่อไม่ถูกต้อง · ยอดรวมต่าง = ต้องตรวจนับสต็อก ไม่ใช่แก้เศษ
 */
export function offcutsError(remaining: number, packSize: number, offcuts: unknown): string {
  if (!Array.isArray(offcuts) || offcuts.length > 200) return "รายการเศษไม่ถูกต้อง";
  const cuts = offcuts.map((x) => Number(x));
  if (cuts.some((x) => !Number.isFinite(x) || x <= 0)) return "ความยาวเศษต้องมากกว่า 0";
  if (cuts.some((x) => x >= packSize - EPS)) return `เศษต้องสั้นกว่าบรรจุภัณฑ์เต็ม (${packSize})`;
  const rest = r4(Number(remaining) - sum(cuts.map(r4))), packs = rest / packSize;
  if (rest < 0 || !same(packs, Math.round(packs))) return `ผลรวมเศษกับบรรจุภัณฑ์เต็มไม่เท่ากับยอดคงเหลือ ${r4(Number(remaining))} — ยอดจริงต่างจากระบบให้ใช้การตรวจนับสต็อก`;
  return "";
}

/** เศษของสินค้าหลังรับเข้า: ต่อท้ายรายการเดิม · ยังไม่เคยเก็บและมีสต็อกเดิมอยู่ = ไม่รู้เศษเดิม จึงยังไม่เก็บ */
export const addProductOffcuts = (current: unknown, onHandBefore: number, added: number[]): number[] | undefined =>
  Array.isArray(current) ? [...current, ...added].sort((a, b) => b - a) : onHandBefore > EPS ? undefined : [...added].sort((a, b) => b - a);

/** ข้อความยอดคงเหลือของสินค้า: "50 ขด + เศษ 72, 40 ม." · ไม่แยกเศษหรือยังไม่มีข้อมูลเศษ = stockText() เดิม */
export function onHandText(product: Doc | null | undefined, locale = "th-TH"): StockText & { offcuts: number[] } {
  const onHand = Number(product?.stockStatus?.onHand) || 0, plain = stockText(product, onHand, locale);
  const list: unknown = product?.stockStatus?.offcuts;
  if (!piecePackSize(product) || !Array.isArray(list) || !list.length) return { ...plain, offcuts: [] };
  const offcuts = list.map((x) => r4(Number(x) || 0)).filter((x) => x > 0), rest = r4(onHand - sum(offcuts));
  if (!offcuts.length || rest < 0) return { ...plain, offcuts: [] };
  const main = productMainUnit(product), fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 4 });
  const cutText = `เศษ ${offcuts.map(fmt).join(", ")} ${main.baseUnit}`;
  return {
    ...plain, offcuts, baseText: `${fmt(onHand)} ${main.baseUnit}`,
    text: rest > 0 ? `${packsText(rest, productUnitChain(product), main.unit, locale)} + ${cutText}` : cutText,
  };
}
