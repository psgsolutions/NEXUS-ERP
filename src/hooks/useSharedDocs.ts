import { useEffect, useState } from "react";
import { collection, onSnapshot, query, type QueryConstraint } from "firebase/firestore";
import { db } from "@/lib/firebase-client";
import { useAuth } from "@/context/AuthContext";
import { LOADING_SNAP, sharedView, type HeldGroupSnap, type RealtimeSnap } from "@/lib/realtime-store";
import { realtimeStore as store } from "@/lib/realtime-shared";

export interface SharedDoc { docId: string; data: any }

/**
 * รายการเอกสารแบบสด ใช้ listener ร่วมทั้งแท็บ (กลับมาหน้าเดิมภายใน 30 นาทีไม่อ่านฐานข้อมูลใหม่)
 * ใช้แทน onSnapshot ตรงในหน้าจอ · ต่างจาก useRealtimeCollection: แยก docId จริงของเอกสารออกจากข้อมูล
 * (ข้อมูลเก่าบางใบมีช่อง id เป็นเลขเอกสาร) และบอก size ก่อนกรองรายการที่ลบ (ใช้รู้ว่าโหลดมาไม่ครบ)
 * path ว่าง = ยังไม่โหลด
 * keepWhileLoading: เปลี่ยนแค่จำนวนที่โหลดของ path เดิม ให้แสดงรายการเดิมไว้จนกว่าชุดใหม่จะมา
 * (ห้ามใช้เมื่อเงื่อนไขเปลี่ยนเจ้าของข้อมูล เช่น companyId หรือ productId ข้อมูลของอีกรายจะค้างบนจอ)
 */
export function useSharedDocs(path: string, constraints: QueryConstraint[] = [], keepWhileLoading = false) {
  const { user } = useAuth();
  const scope = `docs|${user?.uid || ""}|${path}`;
  const key = path ? `${scope}|${JSON.stringify(constraints)}` : "";
  const group = keepWhileLoading ? scope : key;
  const [held, setHeld] = useState<HeldGroupSnap>({ key: "", group: "", snap: LOADING_SNAP });
  const snap = sharedView(held, key, group, store.peek);

  useEffect(() => {
    if (!key) return;
    const setSnap = (next: RealtimeSnap) => setHeld((h) => (next.loading && h.group === group && !h.snap.loading ? h : { key, group, snap: next }));
    const { state, release } = store.acquire(key, (emit) => onSnapshot(query(collection(db, path), ...constraints), (s) => {
      const data: SharedDoc[] = [];
      s.forEach((d) => { if (d.data().isDeleted !== true) data.push({ docId: d.id, data: d.data() }); });
      emit({ data, size: s.size, loading: false, error: null });
    }, (err) => {
      console.error(`โหลด ${path} ไม่สำเร็จ:`, err);
      emit({ loading: false, error: err });
    }), setSnap);
    setSnap(state);
    return release;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key รวม path, ผู้ใช้ และ constraints แล้ว
  }, [key]);

  return { docs: snap.data as SharedDoc[], size: snap.size ?? 0, loading: snap.loading, error: snap.error as (Error & { code?: string }) | null };
}
