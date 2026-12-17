/**
 * ที่เก็บ listener แบบใช้ร่วมกัน (ลดการอ่าน Firestore):
 * - หลายคอมโพเนนต์ที่ขอข้อมูลชุดเดียวกัน (key เดียวกัน) ใช้ listener ตัวเดียว
 * - เมื่อคอมโพเนนต์สุดท้ายออก (เช่น ผู้ใช้เปลี่ยนหน้า) listener ยังคงอยู่ต่ออีก ttlMs ถ้ากลับมาทันได้ข้อมูลเดิมโดยไม่อ่านใหม่
 *   (Firestore คิดการอ่านตามเอกสารที่โหลด/เปลี่ยน — โหลดสินค้าทั้งหมดใหม่ทุกครั้งที่เปลี่ยนหน้าเคยกินโควตาประมาณ 4,500 ครั้ง)
 * - listener ที่ล้มเหลว (เช่น สิทธิ์ไม่พอ) ไม่ถูกเก็บไว้ — ครั้งต่อไปเริ่มใหม่
 * ไม่ผูกกับ Firebase/React เพื่อทดสอบได้
 */

export interface RealtimeSnap<T = any> { data: T[]; loading: boolean; error: Error | null; /** จำนวนเอกสารที่อ่านจริง ก่อนกรองรายการที่ลบ */ size?: number }
export type RealtimeListener<T = any> = (s: RealtimeSnap<T>) => void;
/** เริ่ม listener: เรียก emit เมื่อมีข้อมูล/ข้อผิดพลาด คืนฟังก์ชันหยุด */
export type RealtimeStart<T = any> = (emit: (s: Partial<RealtimeSnap<T>>) => void) => () => void;

interface Entry {
  state: RealtimeSnap;
  listeners: Set<RealtimeListener>;
  stop: (() => void) | null;
  timer: ReturnType<typeof setTimeout> | null;
  failed: boolean;
}

export const LOADING_SNAP: RealtimeSnap = { data: [], loading: true, error: null };
/** ไม่ได้ขอข้อมูล (ไม่ระบุ collection) = ไม่ต้องรอโหลด */
export const EMPTY_SNAP: RealtimeSnap = { data: [], loading: false, error: null };

/** สถานะที่คอมโพเนนต์ถืออยู่ พร้อม key ของข้อมูลชุดนั้น */
export interface HeldSnap { key: string; snap: RealtimeSnap }

/**
 * สถานะที่ต้องแสดงในรอบ render นี้: ใช้ค่าที่ถืออยู่เฉพาะเมื่อเป็นของ key ปัจจุบัน
 * key เพิ่งเปลี่ยน (เช่น รู้เครือของบริษัทแล้ว หรือสลับบริษัท) = กำลังโหลดทันที ไม่ปล่อยให้ "โหลดเสร็จ" หรือข้อมูลของชุดเดิมหลุดออกไปหนึ่งรอบ
 */
export function currentSnap(held: HeldSnap, key: string, requested: boolean, peek: (key: string) => RealtimeSnap | undefined): RealtimeSnap {
  if (!requested) return EMPTY_SNAP;
  if (!key) return LOADING_SNAP;
  return held.key === key ? held.snap : peek(key) || LOADING_SNAP;
}

/** เหมือน HeldSnap แต่รู้ด้วยว่าเป็นของข้อมูลกลุ่มไหน (path เดียวกัน ต่างแค่เงื่อนไข เช่น จำนวนที่โหลด) */
export interface HeldGroupSnap extends HeldSnap { group: string }

/** แบบเดียวกับ currentSnap แต่เมื่อเปลี่ยนเงื่อนไขในกลุ่มเดิม ให้แสดงชุดเดิมไว้ก่อน ไม่ว่างเปล่าระหว่างโหลด */
export function sharedView(held: HeldGroupSnap, key: string, group: string, peek: (key: string) => RealtimeSnap | undefined): RealtimeSnap {
  if (!key) return LOADING_SNAP;
  if (held.key === key) return held.snap;
  const stored = peek(key);
  if (stored && !stored.loading) return stored;
  return held.group === group ? held.snap : LOADING_SNAP;
}

export function createRealtimeStore(ttlMs: number) {
  const entries = new Map<string, Entry>();

  const drop = (key: string, e: Entry) => {
    if (e.timer) clearTimeout(e.timer);
    e.timer = null;
    try { e.stop?.(); } catch { /* ปิดไม่สำเร็จ ไม่กระทบ */ }
    e.stop = null;
    if (entries.get(key) === e) entries.delete(key);
  };

  return {
    /** ขอใช้ข้อมูล key นี้ — คืนสถานะปัจจุบัน และฟังก์ชันปล่อย (เรียกตอนเลิกใช้) */
    acquire<T = any>(key: string, start: RealtimeStart<T>, listener: RealtimeListener<T>): { state: RealtimeSnap<T>; release: () => void } {
      let e = entries.get(key);
      if (!e) {
        const created: Entry = { state: LOADING_SNAP, listeners: new Set(), stop: null, timer: null, failed: false };
        entries.set(key, created);
        e = created;
        // emit อาจถูกเรียกทันที (ก่อน start คืนค่า) จึงตั้ง stop หลังเรียก
        try {
          created.stop = start((patch) => {
            created.state = { ...created.state, ...patch };
            if (patch.error) created.failed = true;
            created.listeners.forEach((l) => l(created.state));
          });
        } catch (err) { entries.delete(key); throw err; }
      }
      const entry = e;
      if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
      entry.listeners.add(listener as RealtimeListener);
      let released = false;
      return {
        state: entry.state as RealtimeSnap<T>,
        release: () => {
          if (released) return;
          released = true;
          entry.listeners.delete(listener as RealtimeListener);
          if (entry.listeners.size > 0) return;
          if (entry.failed || ttlMs <= 0) { drop(key, entry); return; }
          entry.timer = setTimeout(() => drop(key, entry), ttlMs);
        },
      };
    },
    /** ปิดทุก listener ทันที (ออกจากระบบ/เปลี่ยนผู้ใช้) — ไม่ให้ข้อมูลของผู้ใช้เดิมค้างในหน่วยความจำ */
    reset() {
      for (const [key, e] of [...entries]) { e.listeners.clear(); drop(key, e); }
    },
    /** สถานะที่เก็บไว้ (ยังไม่ขอใช้) — ใช้เป็นค่าเริ่มต้นของคอมโพเนนต์ที่กลับมา จะได้ไม่กะพริบเป็น "กำลังโหลด" */
    peek: (key: string): RealtimeSnap | undefined => entries.get(key)?.state,
    size: () => entries.size,
    has: (key: string) => entries.has(key),
  };
}
