/**
 * แคชผลตรวจสุขภาพฐานข้อมูล (/api/health) — ทุกครั้งที่ตรวจต้องอ่าน Firestore 1 เอกสาร และหน้าจอเรียกเช็กเป็นระยะ
 * จึงให้คำขอที่เข้ามาใกล้กันใช้ผลเดียวกัน (และคำขอที่เข้ามาพร้อมกันรอผลเดียว) · ผลที่ล้มเหลวหมดอายุเร็ว เพื่อรู้ทันเมื่อกลับมาปกติ
 */
export const FAIL_TTL_MS = 15_000;

export function createHealthCache<T extends { ok: boolean }>(clock: () => number = Date.now) {
  let at = 0;
  let value: T | undefined;
  let inflight: Promise<T> | null = null;
  return async function get(ttlMs: number, compute: () => Promise<T>): Promise<{ value: T; cached: boolean; checkedAt: number }> {
    if (value !== undefined) {
      const ttl = value.ok ? ttlMs : Math.min(ttlMs, FAIL_TTL_MS);
      if (clock() - at < ttl) return { value, cached: true, checkedAt: at };
    }
    if (!inflight) {
      inflight = compute().then((v) => { value = v; at = clock(); return v; }).finally(() => { inflight = null; });
    }
    const v = await inflight;
    return { value: v, cached: false, checkedAt: at };
  };
}
