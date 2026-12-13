import { useState, useEffect } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase-client';
import { currentDoc, loadingDoc, type HeldDoc } from '@/lib/realtime-document';

/**
 * Realtime listener ของเอกสารเดียว (เช่น `companies/${companyId}`)
 * ใช้แทนการ list ทั้ง collection เพื่อให้ผ่าน tenant rules
 */
export function useRealtimeDocument<T = any>(path: string | null) {
  const [held, setHeld] = useState<HeldDoc<T & { id: string }>>(() => loadingDoc(path));
  const { data, loading, error } = currentDoc(held, path);

  useEffect(() => {
    if (!path) return;

    const unsubscribe = onSnapshot(doc(db, path), (snap) => {
      setHeld({ path, data: snap.exists() ? ({ id: snap.id, ...snap.data() } as T & { id: string }) : null, loading: false, error: null });
    }, (err) => {
      console.error(`Error fetching document ${path}:`, err);
      setHeld((h) => ({ ...currentDoc(h, path), loading: false, error: err as Error }));
    });

    return () => unsubscribe();
  }, [path]);

  return { data, loading, error };
}
