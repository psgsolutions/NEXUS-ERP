'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';

// สร้างโครงสร้างข้อมูลสำหรับ Context
interface ConnectionContextType {
  isConnected: boolean;
  isLoading: boolean;
  /** เวลาตอบสนองของเซิร์ฟเวอร์ล่าสุด (มิลลิวินาที) · 0 = ยังไม่ทราบ */
  latency: number;
}

const ConnectionContext = createContext<ConnectionContextType>({
  isConnected: false,
  isLoading: true,
  latency: 0,
});

/** ตรวจทุก 60 วินาที เฉพาะตอนแท็บมองเห็นอยู่ (แท็บที่ซ่อนไม่เช็ก) — เซิร์ฟเวอร์แคชผลไว้ จึงไม่อ่านฐานข้อมูลทุกครั้ง */
const CHECK_EVERY_MS = 60_000;

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [latency, setLatency] = useState(0);

  useEffect(() => {
    let last = 0;
    // 💡 กฎเหล็ก: ฝั่งหน้าบ้าน ต้องถามสถานะผ่าน API เท่านั้น ห้ามดึง firebase-admin ตรงๆ
    const checkConnection = async () => {
      last = Date.now();
      try {
        const response = await fetch('/api/health?cached=1');
        const data = await response.json().catch(() => null);
        setIsConnected(response.ok && data?.database === 'connected');
        const lat = parseInt(String(data?.latency ?? '').replace('ms', ''), 10);
        if (Number.isFinite(lat)) setLatency(lat);
      } catch (error) {
        setIsConnected(false);
      } finally {
        setIsLoading(false);
      }
    };

    checkConnection();
    const interval = setInterval(() => { if (document.visibilityState === 'visible') checkConnection(); }, CHECK_EVERY_MS);
    // กลับมาเปิดแท็บ: ถ้าเกินรอบแล้วเช็กทันที (หายจากสถานะออฟไลน์เร็ว)
    const onVisible = () => { if (document.visibilityState === 'visible' && Date.now() - last >= CHECK_EVERY_MS) checkConnection(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  return (
    <ConnectionContext.Provider value={{ isConnected, isLoading, latency }}>
      {children}
    </ConnectionContext.Provider>
  );
}

// สร้าง Hook ไว้ให้หน้าอื่นๆ เรียกใช้งานได้ง่ายๆ
export const useConnection = () => useContext(ConnectionContext);
