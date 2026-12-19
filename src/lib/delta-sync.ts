/**
 * โหลดเฉพาะส่วนที่เปลี่ยน (ลดการอ่าน Firestore) สำหรับชุดข้อมูลใหญ่ที่เปลี่ยนน้อย เช่น สินค้า:
 * ครั้งแรกอ่านทั้งชุดแล้วเก็บไว้ในเครื่อง ครั้งต่อไปฟังเฉพาะเอกสารที่ updatedAt ใหม่กว่าที่เก็บไว้
 * เงื่อนไข: ทุกจุดที่เขียนชุดข้อมูลนี้ต้องตั้ง updatedAt เป็น serverTimestamp และลบด้วย isDeleted: true (ไม่ลบเอกสารจริง)
 * ไม่ผูกกับ Firebase/เบราว์เซอร์เพื่อทดสอบได้ — ส่วนที่ต่อกับ Firestore และที่เก็บในเครื่องอยู่ใน delta-sync.client.ts
 */

/** เอกสารดิบหนึ่งฉบับ */
export interface DeltaDoc { id: string; data: Record<string, any> }
/** ข้อมูลที่เก็บไว้ในเครื่อง · cursor = updatedAt ล่าสุดที่เห็น (ms) · fullAt = เวลาที่อ่านทั้งชุดครั้งล่าสุด */
export interface DeltaCache { docs: DeltaDoc[]; cursor: number; fullAt: number }

/** อ่านทั้งชุดใหม่เมื่อเก่ากว่านี้ (เก็บตกการแก้ด้วยสคริปต์ที่ไม่ได้ตั้ง updatedAt) */
export const FULL_RELOAD_MS = 3 * 24 * 3600_000;
/** ฟังย้อนหลังจาก cursor เล็กน้อย กันเอกสารที่บันทึกพร้อมกันหลุด */
export const OVERLAP_MS = 60_000;
const SAVE_DELAY_MS = 3_000;

/** ชุดข้อมูลที่ใช้วิธีนี้ได้: สินค้ากลางของเครือและสินค้าของบริษัท (จุดเขียนทุกจุดตั้ง updatedAt แล้ว) */
export const isDeltaPath = (path: string) => /^(companies|groups)\/[^/]+\/products$/.test(path);

/** เวลา (ms) ของค่า updatedAt ที่เป็น Timestamp · ค่าแบบอื่น (ข้อความ/ไม่มี) = 0 */
export const stampMs = (v: any): number => (typeof v?.toMillis === "function" ? v.toMillis() : 0);

/** บันทึกครั้งเดียวกันหรือไม่ (เทียบละเอียดถึงหน่วยย่อยของวินาที) */
const sameStamp = (a: any, b: any) => stampMs(a) > 0 && stampMs(a) === stampMs(b) && a.nanoseconds === b.nanoseconds;

const TS = "__nxTs";
/** แปลงเป็นข้อความสำหรับเก็บในเครื่อง · มีชนิดข้อมูลที่คืนกลับไม่ได้ (เช่น reference) = โยน error ไม่เก็บ */
export function encodeCache(c: DeltaCache): string {
  const enc = (v: any): any => {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(enc);
    if (typeof v.toMillis === "function") return { [TS]: [v.seconds, v.nanoseconds] };
    if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) throw new Error("เก็บชนิดข้อมูลนี้ในเครื่องไม่ได้");
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)]));
  };
  return JSON.stringify({ ...c, docs: c.docs.map((d) => ({ id: d.id, data: enc(d.data) })) });
}
/** คืนจากข้อความ · makeStamp สร้าง Timestamp จริง หน้าจอจึงใช้ .toDate() ได้เหมือนอ่านจากฐานข้อมูล */
export function decodeCache(text: string, makeStamp: (seconds: number, nanoseconds: number) => any): DeltaCache | null {
  const c = JSON.parse(text, (_k, v) => (v && typeof v === "object" && Array.isArray(v[TS]) ? makeStamp(v[TS][0], v[TS][1]) : v));
  return Array.isArray(c?.docs) && Number.isFinite(c.cursor) && Number.isFinite(c.fullAt) ? c : null;
}

export interface DeltaIo {
  readCache: () => Promise<DeltaCache | null>;
  writeCache: (c: DeltaCache) => Promise<void>;
  clearCache: () => Promise<void>;
  /** อ่านทั้งชุดครั้งเดียวจาก server */
  fetchAll: () => Promise<DeltaDoc[]>;
  /** ฟังเอกสารที่ updatedAt > sinceMs: เรียก next ทุกครั้งที่เปลี่ยน (ครั้งแรกแม้ไม่มีเอกสาร) คืนฟังก์ชันหยุด */
  listenSince: (sinceMs: number, next: (changes: DeltaDoc[]) => void, fail: (e: Error) => void) => () => void;
  /** ฟังทั้งชุดแบบเดิม ใช้เมื่ออ่านทั้งชุดครั้งเดียวไม่สำเร็จ (เช่น เน็ตหลุด) ให้ Firestore ต่อใหม่เอง */
  listenAll: () => () => void;
  /** เอกสารที่หน้าจอควรเห็น (เช่น เป็นของบริษัทนี้) */
  accept: (data: Record<string, any>) => boolean;
  emit: (p: { data?: any[]; loading?: boolean; error?: Error | null }) => void;
  now?: () => number;
}

/** เริ่มฟังแบบส่วนต่าง คืนฟังก์ชันหยุด */
export function startDeltaSync(io: DeltaIo): () => void {
  const now = io.now || Date.now;
  let closed = false, stop: () => void = () => {}, timer: ReturnType<typeof setTimeout> | null = null;

  (async () => {
    const cached = await io.readCache().catch(() => null);
    if (closed) return;
    const fresh = cached && cached.fullAt <= now() && now() - cached.fullAt < FULL_RELOAD_MS ? cached : null;
    let docs: DeltaDoc[], fullAt = fresh?.fullAt ?? 0;
    if (fresh) docs = fresh.docs;
    else {
      fullAt = now();
      try { docs = await io.fetchAll(); } catch { if (!closed) stop = io.listenAll(); return; }
      if (closed) return;
    }

    const rows = new Map<string, any>(), raw = new Map<string, DeltaDoc>();
    let cursor = fresh?.cursor ?? 0;
    /** คืน true เมื่อมีอะไรใหม่กว่าที่เก็บไว้ */
    const put = (d: DeltaDoc) => {
      const at = stampMs(d.data.updatedAt), old = raw.get(d.id);
      if (old && sameStamp(d.data.updatedAt, old.data.updatedAt)) return false;
      const gone = d.data.isDeleted === true || !io.accept(d.data);
      const known = cursor;
      cursor = Math.max(cursor, at);
      if (gone) { rows.delete(d.id); return raw.delete(d.id) || cursor > known; }
      raw.set(d.id, d);
      rows.set(d.id, { id: d.id, ...d.data });
      return true;
    };
    docs.forEach(put);
    const save = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; io.writeCache({ docs: [...raw.values()], cursor, fullAt }).catch(() => undefined); }, SAVE_DELAY_MS);
    };
    if (!fresh) save();

    let first = true;
    stop = io.listenSince(Math.max(0, cursor - OVERLAP_MS), (changes) => {
      if (closed) return;
      const changed = changes.map(put).some(Boolean);
      if (changed) save();
      // แสดงข้อมูลที่เก็บไว้หลังได้ส่วนที่เปลี่ยนจากฐานข้อมูลแล้วเท่านั้น — ไม่โชว์สต็อกหรือราคาเก่า
      if (changed || first) io.emit({ data: [...rows.values()], loading: false, error: null });
      first = false;
    }, (e) => {
      if (closed) return;
      // ไม่มีสิทธิ์แล้ว = ไม่เก็บข้อมูลไว้ในเครื่องต่อ
      if ((e as any)?.code === "permission-denied") { if (timer) clearTimeout(timer); timer = null; io.clearCache().catch(() => undefined); }
      io.emit({ loading: false, error: e });
    });
  })().catch((e) => { if (!closed) io.emit({ loading: false, error: e as Error }); });

  return () => { closed = true; if (timer) clearTimeout(timer); timer = null; stop(); };
}
