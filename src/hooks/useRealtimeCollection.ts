import { useState, useEffect } from 'react';
import {
  collection,
  query,
  onSnapshot,
  QueryConstraint,
  where
} from 'firebase/firestore';
import { db } from '@/lib/firebase-client';
import { useAuth } from '@/context/AuthContext';
import { currentSnap, LOADING_SNAP, type HeldSnap, type RealtimeSnap } from '@/lib/realtime-store';
import { realtimeStore as store } from '@/lib/realtime-shared';
import { isDeltaPath } from '@/lib/delta-sync';
import { startDeltaCollection } from '@/lib/delta-sync.client';

/** ใช้ที่เก็บ listener ร่วมกันทั้งแท็บ (src/lib/realtime-shared.ts): ข้อมูลชุดเดียวกันอ่านครั้งเดียว และไม่อ่านใหม่เมื่อเปลี่ยนหน้ากลับมา */
export function useRealtimeCollection<T = any>(
  collectionName: string,
  constraints: QueryConstraint[] = [],
  requiresCompanyScope: boolean = true
) {
  const { companyId, user } = useAuth();
  const uid = user?.uid || "";
  // ไม่ระบุ collection (เช่น ผู้ใช้ไม่มีสิทธิ์ดูข้อมูลนี้ หรือยังไม่ได้เลือกเอกสาร) -> ไม่โหลด · ต้องมีบริษัทแต่ยังไม่มี -> รอ
  const waiting = !!collectionName && requiresCompanyScope && !companyId;
  const key = collectionName && !waiting ? `${uid}|${collectionName}|${requiresCompanyScope ? companyId : "-"}|${JSON.stringify(constraints)}` : "";
  const [held, setHeld] = useState<HeldSnap>(() => ({ key, snap: (key && store.peek(key)) || LOADING_SNAP }));
  const snap = currentSnap(held, key, !!collectionName, store.peek);

  useEffect(() => {
    if (!key) return;
    const setSnap = (next: RealtimeSnap) => setHeld((h) => (h.key === key && h.snap === next ? h : { key, snap: next }));
    const listenAll = (emit: (p: Partial<RealtimeSnap>) => void) => {
      try {
        const queryConstraints: QueryConstraint[] = [];
        if (requiresCompanyScope && companyId) queryConstraints.push(where('companyId', '==', companyId));
        // soft-delete กรองฝั่งหน้าจอ (ไม่ใส่เงื่อนไขใน query กัน error ต้องสร้าง index)
        queryConstraints.push(...constraints);
        const q = query(collection(db, collectionName), ...queryConstraints);
        return onSnapshot(q, (snapshot) => {
          const results: any[] = [];
          snapshot.forEach((d) => {
            const data = d.data();
            if (data.isDeleted !== true) results.push({ id: d.id, ...data });
          });
          emit({ data: results, loading: false, error: null });
        }, (err) => {
          console.error(`Error fetching collection ${collectionName}:`, err);
          emit({ loading: false, error: err as Error });
        });
      } catch (err) {
        console.error(`Setup error for collection ${collectionName}:`, err);
        emit({ loading: false, error: err as Error });
        return () => {};
      }
    };
    // สินค้าทั้งชุด (หลายพันรายการ): เก็บไว้ในเครื่องแล้วอ่านเฉพาะรายการที่เปลี่ยน — ไม่อ่านทั้งชุดใหม่ทุกครั้งที่เปิดหรือรีเฟรช
    const start = (emit: (p: Partial<RealtimeSnap>) => void) =>
      uid && !constraints.length && isDeltaPath(collectionName)
        ? startDeltaCollection({ path: collectionName, uid, companyId: requiresCompanyScope ? companyId || "" : "", emit, listenAll: () => listenAll(emit) })
        : listenAll(emit);
    const { state, release } = store.acquire(key, start, setSnap);
    setSnap(state);
    return release;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key รวมทุกอย่างที่ query ใช้ (constraints เปรียบเทียบด้วย JSON)
  }, [key]);

  return { data: snap.data as T[], loading: snap.loading, error: snap.error };
}
