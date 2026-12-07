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
import { LOADING_SNAP, type RealtimeSnap } from '@/lib/realtime-store';
import { realtimeStore as store } from '@/lib/realtime-shared';

/** ใช้ที่เก็บ listener ร่วมกันทั้งแท็บ (src/lib/realtime-shared.ts): ข้อมูลชุดเดียวกันอ่านครั้งเดียว และไม่อ่านใหม่เมื่อเปลี่ยนหน้ากลับมา */
const EMPTY: RealtimeSnap = { data: [], loading: false, error: null };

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
  const [snap, setSnap] = useState<RealtimeSnap>(() => (!collectionName ? EMPTY : (key && store.peek(key)) || LOADING_SNAP));

  useEffect(() => {
    if (!collectionName) { setSnap(EMPTY); return; }
    if (waiting) { setSnap(LOADING_SNAP); return; }
    const start = (emit: (p: Partial<RealtimeSnap>) => void) => {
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
    const { state, release } = store.acquire(key, start, setSnap);
    setSnap(state);
    return release;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key รวมทุกอย่างที่ query ใช้ (constraints เปรียบเทียบด้วย JSON)
  }, [key]);

  return { data: snap.data as T[], loading: snap.loading, error: snap.error };
}
