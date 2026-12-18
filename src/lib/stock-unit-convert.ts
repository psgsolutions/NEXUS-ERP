/**
 * แปลงสินค้าเดิมที่นับสต็อกเป็นหน่วยใหญ่ (กล่อง) → หน่วยเล็กสุด (เมตร) และเปิดใช้หลายหน่วย — ฟังก์ชันล้วน ไม่แตะฐานข้อมูล
 *  - จำนวน × อัตรา · ต้นทุนต่อหน่วย ÷ อัตรา → มูลค่าสต็อกเท่าเดิม จึงไม่ลงบัญชี
 *  - แปลงครั้งเดียวต่อสินค้า (product.unitConversion) · ประวัติเดิมไม่ถูกแก้ ตอนอ่านแปลงด้วย movementInCurrentUnit()
 *  - เอกสารที่ยังเปิดอยู่ใส่ตัวแปลงหน่วยให้ · บรรทัดที่หน่วยไม่ตรงกับหน่วยสต็อกเดิม = ไม่เดา ให้คนแก้ก่อน
 * ฝั่งเขียนอยู่ที่ stock-unit-convert.server.ts (ทรานแซกชันเดียว)
 */
import { fromSatang, toSatang } from "@/lib/money";
import { isStockItem } from "@/lib/product-kind";
import { pieceFields, piecePackSize } from "@/lib/stock-pieces";
import { normalizeConversions, normalizeProductUnits, normalizeUnitPricing, rateOf, resolveUnitChain, unitName, unitPriceTable, unitsEnabled, type UnitPricingInput } from "@/lib/product-units";

type Doc = Record<string, any>;
export interface ConvertInput {
  /** หน่วยเล็กสุดใหม่ (เมตร) */
  baseUnit: string;
  conversions: unknown;
  unitPricing?: UnitPricingInput | null;
  /** หน่วยที่ยอดคงเหลือตอนนี้นับอยู่ (กล่อง) · ว่าง = หน่วยของสินค้า */
  stockUnit?: string;
}
export interface ConvertState {
  product: Doc;
  lots: Doc[];          // ทุก Lot ของสินค้า (มี id)
  balances: Doc[];      // ยอดตามตำแหน่ง (มี id)
  salesOrders: Doc[];   // ใบที่ยังไม่จบ (มี id)
  purchaseOrders: Doc[];
  purchaseRequests: Doc[];
  jobs: Doc[];
  alerts: Doc[];        // แจ้งเตือนราคาทุนที่ยังเปิดอยู่
  hasSerials?: boolean;
  /** ใบเสนอราคาที่ยังเปิดและมีสินค้านี้ (เลขที่) */
  openQuotations?: string[];
  /** ชุดอุปกรณ์ที่มีสินค้านี้ (ชื่อ) */
  kits?: string[];
}
export interface ConvertBlocker { doc: string; reason: string }
export interface ConvertPlan {
  ok: boolean;
  blockers: ConvertBlocker[];
  warnings: string[];
  factor: number;
  fromUnit: string;
  toUnit: string;
  before: { onHand: number; reserved: number; available: number; costWAC: number; value: number };
  after: { onHand: number; reserved: number; available: number; costWAC: number; value: number };
  /** ฟิลด์ของสินค้าที่จะเขียน (คีย์แบบมีจุด ใช้กับ update) */
  product: Doc;
  lots: { id: string; data: Doc }[];
  balances: { id: string; data: Doc }[];
  salesOrders: { id: string; docNo: string; data: Doc }[];
  purchaseOrders: { id: string; docNo: string; data: Doc }[];
  alerts: { id: string; data: Doc }[];
  units: { unit: string; rateToBase: number; cost: number | null; price: number | null }[];
}

const s = (v: unknown) => String(v ?? "").trim();
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v: number) => fromSatang(toSatang(v));
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const has = (v: unknown) => v !== undefined && v !== null && v !== "";

const COST_KEYS = ["latestCost", "quotedCost", "listPrice"];
const LEVEL_KEYS = ["reorderPoint", "minStock", "maxStock"];
/** ราคาปลีก/ราคาตั้งต้นในเอกสาร = ราคาหน่วยเล็กสุดในตารางหน่วย · ราคาอื่นหารตามสัดส่วน ปัดขึ้นบาท */
const RETAIL_KEYS = ["price", "unitPrice", "retailPrice", "sellingPrice"];
const OTHER_PRICE_KEYS = ["projectPrice", "wholesalePrice"];
const PRICING_KEYS = ["priceProject", "priceWholesale", "minimumFloorPrice"];

export const stockUnitOf = (p: Doc | null | undefined) => s(p?.unit || p?.baseUnit) || "ชิ้น";

export function planUnitConversion(st: ConvertState, input: ConvertInput): ConvertPlan {
  const p = st.product || {}, pid = s(p.id);
  // ใบเดิมอาจสะกด "เมตร" · ระบบบันทึกเป็น "ม."
  const bag: Doc = { baseUnit: s(input.baseUnit), conversions: input.conversions, unitPricing: input.unitPricing };
  normalizeProductUnits(bag);
  input = { ...input, baseUnit: bag.baseUnit, conversions: bag.conversions, unitPricing: bag.unitPricing };
  const blockers: ConvertBlocker[] = [], warnings: string[] = [];
  const block = (doc: string, reason: string) => blockers.push({ doc, reason });
  const toUnit = s(input.baseUnit).slice(0, 40), fromUnit = s(input.stockUnit).slice(0, 40) || stockUnitOf(p);
  const conversions = normalizeConversions(toUnit, input.conversions);
  const chain = resolveUnitChain(toUnit, conversions as any[]);
  const factor = rateOf(fromUnit, chain);
  const times = (v: unknown) => Number((n(v) * factor).toPrecision(12));
  const per = (v: unknown) => r6(n(v) / (factor || 1));
  const ceilPer = (v: unknown) => Math.ceil(toSatang(n(v)) / (100 * (factor || 1)) - 1e-9);

  if (!toUnit) block("สินค้า", "ระบุหน่วยเล็กสุด");
  else if (!factor) block("สินค้า", `หน่วย "${fromUnit}" ที่สต็อกนับอยู่ ไม่อยู่ในตารางหน่วย — เพิ่มว่า 1 ${fromUnit} = กี่ ${toUnit}`);
  else if (factor < 1) block("สินค้า", `หน่วยเล็กสุดต้องเล็กกว่าหรือเท่ากับ ${fromUnit}`);
  if (unitsEnabled(p) || p.unitConversion) block("สินค้า", "สินค้านี้เปิดใช้หลายหน่วยแล้ว แปลงซ้ำไม่ได้");
  if (!isStockItem(p)) block("สินค้า", "งานบริการไม่มีสต็อกให้แปลง");
  if (factor > 1 && (p.isSerialized === true || st.hasSerials)) block("สินค้า", `สินค้าคุมหมายเลขเครื่อง แปลง 1 ${fromUnit} เป็น ${factor} ${toUnit} ไม่ได้ เพราะ 1 หมายเลขต้องเท่ากับ 1 หน่วย`);

  const status = p.stockStatus || {};
  const onHand = n(status.onHand), reserved = n(status.reserved), available = has(status.available) ? n(status.available) : onHand - reserved;
  const wac = n(p.pricing?.costWAC ?? p.costPrice);
  if (onHand < 0 || reserved < 0) block("สินค้า", `ยอดคงเหลือติดลบ (คงเหลือ ${onHand} จอง ${reserved}) — ตรวจนับปรับยอดก่อน`);

  // ---- เอกสารที่ยังเปิดอยู่ ----
  const mine = (l: Doc) => s(l?.productId) === pid;
  const foreign = (l: Doc) => { const u = s(l?.unit || l?.uom); return !!u && unitName(u) !== unitName(fromUnit); };
  const stamp = (l: Doc) => ({ ...l, ...(s(l.unit || l.uom) ? {} : { unit: fromUnit }), uomConversionFactor: factor, baseUom: toUnit });
  const badUnit = (l: Doc) => `หน่วย "${s(l.unit || l.uom)}" ไม่ตรงกับหน่วยสต็อกเดิม (${fromUnit}) — แก้หรือปิดเอกสารก่อน`;

  const salesOrders: ConvertPlan["salesOrders"] = [];
  for (const so of st.salesOrders) {
    let hit = false;
    const docNo = s(so.documentNo || so.soId || so.id);
    const items = (so.items || []).map((l: Doc) => {
      const mats: Doc[] = Array.isArray(l.recipe?.materials) ? l.recipe.materials : [];
      const own = mine(l), inRecipe = mats.some(mine);
      if (!own && !inRecipe) return l;
      hit = true;
      [...(own ? [l] : []), ...mats.filter(mine)].filter(foreign).slice(0, 1).forEach((x) => block(docNo, badUnit(x)));
      return { ...(own ? stamp(l) : l), ...(inRecipe ? { recipe: { ...l.recipe, materials: mats.map((m) => (mine(m) ? stamp(m) : m)) } } : {}) };
    });
    if (!hit) continue;
    const picked = so.picked && has(so.picked[pid]) ? { picked: { ...so.picked, [pid]: times(so.picked[pid]) } } : {};
    salesOrders.push({ id: s(so.id), docNo, data: { items, ...picked } });
  }
  const purchaseOrders: ConvertPlan["purchaseOrders"] = [];
  for (const po of st.purchaseOrders) {
    const docNo = s(po.poCode || po.documentNo || po.id), hits = (po.items || []).filter(mine);
    if (!hits.length) continue;
    hits.filter(foreign).slice(0, 1).forEach((x: Doc) => block(docNo, badUnit(x)));
    // จำนวนที่รับแล้วนับเป็นหน่วยในบรรทัด จึงไม่ต้องแปลง
    purchaseOrders.push({ id: s(po.id), docNo, data: { items: po.items.map((l: Doc) => (mine(l) ? stamp(l) : l)) } });
  }
  // ใบขอซื้อ/ใบสั่งงานไม่เก็บตัวแปลง (คิดจากหน่วยตอนแปลงเป็นใบสั่งซื้อ/ตอนรับงาน) จึงต้องมีหน่วยที่อยู่ในสาย
  const needUnit = (docNo: string, l: Doc) => { if (!rateOf(s(l.unit || l.uom), chain)) block(docNo, s(l.unit || l.uom) ? `หน่วย "${s(l.unit || l.uom)}" ไม่อยู่ในตารางหน่วย — แก้หรือปิดเอกสารก่อน` : "ไม่ได้ระบุหน่วย — แก้หรือปิดเอกสารก่อน"); else if (foreign(l)) block(docNo, badUnit(l)); };
  for (const pr of st.purchaseRequests) (pr.items || []).filter(mine).slice(0, 1).forEach((l: Doc) => needUnit(s(pr.prCode || pr.documentNo || pr.id), l));
  for (const j of st.jobs) (j.equipment || []).filter((e: Doc) => mine(e) && e.kind === "MATERIAL" && !(n(e.issuedQty) > 0)).slice(0, 1).forEach((l: Doc) => needUnit(s(j.jobNo || j.id), l));

  const uniq = (list?: string[]) => Array.from(new Set((list || []).filter(Boolean)));
  const qts = uniq(st.openQuotations), kits = uniq(st.kits);
  if (qts.length) warnings.push(`ใบเสนอราคาที่ยังเปิดอยู่ ${qts.length} ใบมีสินค้านี้ (${qts.slice(0, 5).join(", ")}${qts.length > 5 ? " …" : ""}) — ตรวจว่าหน่วยในบรรทัดเป็น "${fromUnit}" ก่อนแปลงเป็นใบสั่งขาย`);
  if (kits.length) warnings.push(`ชุดอุปกรณ์ ${kits.slice(0, 5).join(", ")} มีสินค้านี้โดยไม่ระบุหน่วย — ตั้งจำนวนและราคาในชุดใหม่เป็น${toUnit}`);

  // ---- สต็อกและ Lot ----
  const after = { onHand: times(onHand), reserved: times(reserved), available: times(available), costWAC: per(wac) };
  const f = factor || 1;
  const lots = st.lots.map((l) => ({ id: s(l.id), data: { unit: toUnit, qtyReceived: times(l.qtyReceived), qtyRemaining: times(l.qtyRemaining), unitCost: per(l.unitCost), convertedFrom: { unit: fromUnit, factor: f, qtyReceived: n(l.qtyReceived), qtyRemaining: n(l.qtyRemaining), unitCost: n(l.unitCost) } } }));
  const balances = st.balances.map((b) => ({ id: s(b.id), data: { quantity: times(b.quantity) } }));
  const lotSum = st.lots.reduce((t, l) => t + n(l.qtyRemaining), 0), binSum = st.balances.reduce((t, b) => t + n(b.quantity), 0);
  if (lotSum > onHand + 1e-6) block("สินค้า", `ยอดใน Lot (${r6(lotSum)}) มากกว่ายอดคงเหลือ (${onHand}) — ตรวจนับปรับยอดก่อน`);
  if (binSum > onHand + 1e-6) block("สินค้า", `ยอดตามตำแหน่ง (${r6(binSum)}) มากกว่ายอดคงเหลือ (${onHand}) — ตรวจนับปรับยอดก่อน`);

  // ---- ราคา ---- ไม่ได้กรอก = คิดจากราคา/ต้นทุนเดิมให้เป็นต่อบรรจุภัณฑ์หลัก
  const raw = (input.unitPricing && typeof input.unitPricing === "object" ? input.unitPricing : {}) as UnitPricingInput;
  const pricing = normalizeUnitPricing({ ...raw, mainUnit: s(raw.mainUnit) || fromUnit }, chain);
  const mainRate = rateOf(pricing.mainUnit || "", chain) || f;
  const oldPrice = n(p.pricing?.pricePOS ?? p.unitPrice ?? p.price);
  if (pricing.mainCost == null && wac > 0) pricing.mainCost = r2((wac * mainRate) / f);
  if (pricing.mainPrice == null && oldPrice > 0) pricing.mainPrice = r2((oldPrice * mainRate) / f);
  const table = unitPriceTable(chain, pricing), retail = table[0]?.price ?? null;

  const product: Doc = {
    baseUnit: toUnit, conversions, unitPricing: pricing,
    "stockStatus.onHand": after.onHand, "stockStatus.reserved": after.reserved, "stockStatus.available": after.available,
    "pricing.costWAC": after.costWAC, costPrice: after.costWAC,
  };
  // สายที่แยกเศษทีละชิ้น: 2.5 ขดเดิม = 2 ขดเต็ม + เศษ 1 ชิ้น
  const pack = piecePackSize({ baseUnit: toUnit, conversions, unitPricing: pricing });
  if (pack) {
    for (const l of lots) Object.assign(l.data, pieceFields(l.data.qtyRemaining, pack));
    product["stockStatus.offcuts"] = lots.flatMap((l) => (l.data as Doc).offcuts as number[]).sort((a, b) => b - a);
  }
  if (retail !== null) {
    product["pricing.pricePOS"] = retail;
    for (const k of RETAIL_KEYS) if (has(p[k])) product[k] = retail;
  }
  if (f > 1) {
    for (const k of PRICING_KEYS) if (has(p.pricing?.[k])) product[`pricing.${k}`] = ceilPer(p.pricing[k]);
    for (const k of OTHER_PRICE_KEYS) if (has(p[k])) product[k] = ceilPer(p[k]);
    for (const k of LEVEL_KEYS) {
      if (has(p.inventoryControl?.[k])) product[`inventoryControl.${k}`] = times(p.inventoryControl[k]);
      if (has(p[k])) product[k] = times(p[k]);
    }
    if (Array.isArray(p.supplierConfig) && p.supplierConfig.length) {
      product.supplierConfig = p.supplierConfig.map((c: Doc) => ({
        ...c, ...Object.fromEntries(COST_KEYS.filter((k) => has(c?.[k])).map((k) => [k, per(c[k])])), ...(n(c?.moq) > 0 ? { moq: times(c.moq) } : {}),
      }));
    }
  }
  // ราคากลาง BOM: จำหน่วยเดิมที่ราคาอ้างอยู่ ก่อนหน่วยของสินค้าจะเปลี่ยน
  if (n(p.refCost) > 0 && !s(p.refCostUnit)) product.refCostUnit = fromUnit;

  // แจ้งเตือนราคาทุนที่ค้างอยู่: ต้นทุนวัสดุที่เก็บไว้เป็นต่อหน่วยเดิม
  const alerts = st.alerts.map((a) => ({ id: s(a.id), data: { materialCostExact: per(a.materialCostExact ?? a.materialCost ?? a.newCost) } }));

  return {
    ok: !blockers.length, blockers, warnings, factor, fromUnit, toUnit,
    before: { onHand, reserved, available, costWAC: wac, value: r2(onHand * wac) },
    after: { ...after, value: r2(after.onHand * after.costWAC) },
    product, lots, balances, salesOrders, purchaseOrders, alerts,
    units: table.map((t) => ({ unit: t.unit, rateToBase: t.rateToBase, cost: t.cost, price: t.price })),
  };
}

// ---------------------------------------------------------------------------
// อ่านประวัติก่อนแปลง
// ---------------------------------------------------------------------------
const ms = (t: any): number => {
  if (!t) return 0;
  if (typeof t.toMillis === "function") return t.toMillis();
  const sec = t.seconds ?? t._seconds;
  if (sec !== undefined) return Number(sec) * 1000 + Math.floor(Number(t.nanoseconds ?? t._nanoseconds ?? 0) / 1e6);
  return t instanceof Date ? t.getTime() : Date.parse(String(t)) || 0;
};

/** ตัวคูณจำนวนของเอกสาร/ความเคลื่อนไหวที่เกิดก่อนแปลงหน่วย (หลังแปลง หรือไม่เคยแปลง = 1) */
export function oldUnitFactor(product: Doc | null | undefined, at: unknown): number {
  const c = product?.unitConversion, when = ms(at);
  return c && n(c.factor) > 0 && when > 0 && when < ms(c.at) ? n(c.factor) : 1;
}

/** ความเคลื่อนไหวก่อนแปลงหน่วย → จำนวนและต้นทุนเป็นหน่วยเล็กสุดปัจจุบัน (มูลค่าเท่าเดิม) */
export function movementInCurrentUnit<T extends Doc>(m: T, product: Doc | null | undefined): T {
  if (m?.type === "CONVERT") return m;
  const f = oldUnitFactor(product, m?.timestamp || m?.createdAt);
  if (f === 1) return m;
  const up = (v: unknown) => Number((n(v) * f).toPrecision(12)), down = (v: unknown) => r6(n(v) / f);
  const out: Doc = { ...m };
  for (const k of ["quantity", "previousOnHand", "newOnHand"]) if (has(m[k])) out[k] = up(m[k]);
  for (const k of ["unitCost", "oldWAC", "newWAC"]) if (has(m[k])) out[k] = down(m[k]);
  if (Array.isArray(m.lots)) out.lots = m.lots.map((a: Doc) => ({ ...a, qty: up(a.qty), unitCost: down(a.unitCost) }));
  return out as T;
}
