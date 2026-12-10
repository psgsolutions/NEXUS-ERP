/**
 * รายการที่ผู้ใช้เลือกบ่อยขึ้นบนสุดของช่องเลือก (ฟังก์ชันล้วน · ใช้ร่วมกับ src/hooks/useChoiceUsage.ts)
 *  - นับแยกตามผู้ใช้ บริษัท และช่อง (หน้า + ชื่อช่อง) เก็บในเบราว์เซอร์ ไม่ใช้โควตาฐานข้อมูล
 *  - เลือกค่าเดิมตั้งแต่ FREQUENT_MIN_USES ครั้ง จึงขึ้นไปอยู่บนสุด ไม่เกิน FREQUENT_MAX รายการ ที่เหลือคงลำดับเดิม
 *  - ตัวเลือกค่าว่างที่อยู่บนสุด (เช่น "ไม่ระบุ") คงอยู่บนสุดเหมือนเดิม
 */
export interface UsageEntry { n: number; t: number }
export type FieldUsage = Record<string, UsageEntry>;
export type UsageStore = Record<string, FieldUsage>;

export const FREQUENT_MIN_USES = 2;
export const FREQUENT_MAX = 5;
const MAX_VALUES_PER_FIELD = 40;
const MAX_FIELDS = 300;

/** ชื่อช่อง: หน้า (แทนรหัสเอกสารใน URL ด้วย :id) + ชื่อที่หน้าส่งมาหรือข้อความในช่อง */
export function usageFieldKey(pathname: string | null | undefined, hint: string | null | undefined): string {
  const path = String(pathname || "")
    .split("/")
    .map((s) => (/\d/.test(s) || s.length >= 16 ? ":id" : s))
    .join("/");
  return `${path}|${String(hint || "").trim()}`;
}

/** บันทึกการเลือก 1 ครั้ง (คืน store ใหม่ ตัดค่าที่เก่าและใช้น้อยออกเมื่อเกินขนาด) */
export function recordUse(store: UsageStore, field: string, value: string, now: number): UsageStore {
  if (!field || value === "") return store;
  const cur = { ...(store[field] || {}) };
  const prev = cur[value];
  cur[value] = { n: (prev?.n || 0) + 1, t: now };
  const values = Object.entries(cur);
  const kept = values.length > MAX_VALUES_PER_FIELD
    ? Object.fromEntries(values.sort((a, b) => b[1].n - a[1].n || b[1].t - a[1].t).slice(0, MAX_VALUES_PER_FIELD))
    : cur;
  const next: UsageStore = { ...store, [field]: kept };
  const fields = Object.entries(next);
  if (fields.length <= MAX_FIELDS) return next;
  const lastUsed = (u: FieldUsage) => Math.max(0, ...Object.values(u).map((e) => e.t));
  return Object.fromEntries(fields.sort((a, b) => lastUsed(b[1]) - lastUsed(a[1])).slice(0, MAX_FIELDS));
}

/** ค่าที่เลือกบ่อย เรียงจากใช้บ่อยสุด (เท่ากันเอาที่เลือกล่าสุดก่อน) */
export function frequentValues(usage: FieldUsage | undefined): string[] {
  if (!usage) return [];
  return Object.entries(usage)
    .filter(([, e]) => e.n >= FREQUENT_MIN_USES)
    .sort((a, b) => b[1].n - a[1].n || b[1].t - a[1].t)
    .slice(0, FREQUENT_MAX)
    .map(([v]) => v);
}

/** เรียงตัวเลือก: ค่าว่างบนสุด (ถ้าเดิมอยู่บนสุด) → ที่เลือกบ่อย → ที่เหลือตามลำดับเดิม · frequentCount = จำนวนที่ยกขึ้น */
export function rankByUsage<T>(items: T[], valueOf: (item: T) => string, usage: FieldUsage | undefined): { items: T[]; frequentCount: number; frequentEnd: number } {
  const freq = frequentValues(usage);
  if (!freq.length || items.length < 2) return { items, frequentCount: 0, frequentEnd: -1 };
  const head = items.length && valueOf(items[0]) === "" ? [items[0]] : [];
  const rest = items.slice(head.length);
  const byValue = new Map<string, T>();
  for (const it of rest) { const v = valueOf(it); if (!byValue.has(v)) byValue.set(v, it); }
  const top = freq.map((v) => byValue.get(v)).filter((x): x is T => x !== undefined);
  if (!top.length) return { items, frequentCount: 0, frequentEnd: -1 };
  const topSet = new Set(top);
  const ordered = [...head, ...top, ...rest.filter((it) => !topSet.has(it))];
  return { items: ordered, frequentCount: top.length, frequentEnd: head.length + top.length - 1 };
}
