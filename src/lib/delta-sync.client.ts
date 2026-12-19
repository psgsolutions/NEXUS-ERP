import { collection, getDocsFromServer, onSnapshot, query, Timestamp, where, type QueryConstraint } from "firebase/firestore";
import { db } from "@/lib/firebase-client";
import { apiFetch } from "@/lib/api-client";
import { decodeCache, encodeCache, startDeltaSync, type DeltaCache, type DeltaDoc, type DeltaIo } from "@/lib/delta-sync";

/**
 * ต่อ delta-sync กับ Firestore และ IndexedDB ของเบราว์เซอร์
 * ข้อมูลในเครื่องเข้ารหัส AES-GCM ด้วยกุญแจรายผู้ใช้ที่ขอจาก /api/account/cache-key (ต้องล็อกอินและบัญชียังใช้งานได้)
 * จึงเก็บไว้ข้ามการออกจากระบบอัตโนมัติได้ โดยคนอื่นที่ใช้เครื่องเดียวกันเปิดดูราคาทุนไม่ได้
 * เบราว์เซอร์ที่ใช้ไม่ได้ (โหมดส่วนตัว, http) = ไม่เก็บ อ่านทั้งชุดเหมือนเดิม
 */
const DB = "nexus-cache", STORE = "collections", VERSION = "v1";

const openDb = () => new Promise<IDBDatabase>((resolve, reject) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.onblocked = () => reject(new Error("blocked"));
});
async function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = d.transaction(STORE, mode), req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally { d.close(); }
}

let keyFor: { uid: string; key: Promise<CryptoKey> } | null = null;
function cacheKey(uid: string): Promise<CryptoKey> {
  if (keyFor?.uid === uid) return keyFor.key;
  const key = (async () => {
    const res = await apiFetch("/api/account/cache-key");
    const json = await res.json();
    if (!res.ok || !json.key) throw new Error("no cache key");
    const bytes = Uint8Array.from(atob(json.key), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  })();
  keyFor = { uid, key };
  key.catch(() => { if (keyFor?.key === key) keyFor = null; });
  return key;
}
/** ออกจากระบบ: ลืมกุญแจในหน่วยความจำ (ข้อมูลที่เข้ารหัสไว้เปิดไม่ได้จนกว่าจะล็อกอินใหม่) */
export const forgetCacheKey = () => { keyFor = null; };

const within = <T,>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/** เริ่มฟังชุดข้อมูลแบบส่วนต่าง · companyId = กรองเฉพาะของบริษัทนี้ (ว่าง = ไม่กรอง) */
export function startDeltaCollection(opts: { path: string; uid: string; companyId: string; emit: DeltaIo["emit"]; listenAll: () => () => void }): () => void {
  const { path, uid, companyId } = opts;
  const id = [VERSION, db.app.options.projectId, uid, path, companyId].join("|");
  const usable = typeof indexedDB !== "undefined" && typeof crypto !== "undefined" && !!crypto.subtle;
  const toDoc = (d: { id: string; data: () => any }): DeltaDoc => ({ id: d.id, data: d.data() });

  return startDeltaSync({
    emit: opts.emit,
    listenAll: opts.listenAll,
    accept: (data) => !companyId || data.companyId === companyId,
    readCache: async () => {
      if (!usable) return null;
      return within((async (): Promise<DeltaCache | null> => {
        const [key, rec] = await Promise.all([cacheKey(uid), idb<any>("readonly", (s) => s.get(id))]);
        if (!rec) return null;
        const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv }, key, rec.body);
        return decodeCache(new TextDecoder().decode(plain), (s, n) => new Timestamp(s, n));
      })(), 10_000);
    },
    writeCache: async (c) => {
      if (!usable) return;
      const key = await cacheKey(uid), iv = crypto.getRandomValues(new Uint8Array(12));
      const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(encodeCache(c)));
      await idb("readwrite", (s) => s.put({ iv, body }, id));
    },
    clearCache: async () => { if (usable) await idb("readwrite", (s) => s.delete(id)); },
    fetchAll: async () => {
      const scope: QueryConstraint[] = companyId ? [where("companyId", "==", companyId)] : [];
      return (await getDocsFromServer(query(collection(db, path), ...scope))).docs.map(toDoc);
    },
    // ไม่ใส่ companyId ในเงื่อนไข (จะต้องสร้าง composite index) — path เป็นของบริษัทอยู่แล้ว และกรองซ้ำใน accept
    listenSince: (since, next, fail) => onSnapshot(query(collection(db, path), where("updatedAt", ">", Timestamp.fromMillis(since))),
      (snap) => next(snap.docChanges().filter((c) => c.type !== "removed").map((c) => toDoc(c.doc))), fail),
  });
}
