import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin'; // Firebase Admin SDK instance
import { createHealthCache } from '@/lib/health-cache';

/**
 * ตรวจการเชื่อมต่อฐานข้อมูล (อ่าน system_status/ping 1 เอกสาร)
 *  - เรียกตรง ๆ: ใช้ผลที่ตรวจไม่เกิน 10 วินาทีที่แล้ว (กันการเรียกถี่ ๆ กินโควตาการอ่าน)
 *  - ?cached=1 (ที่หน้าจอใช้เช็กเป็นระยะ): ใช้ผลที่ตรวจไม่เกิน 5 นาทีที่แล้ว
 * ผลที่ล้มเหลวหมดอายุภายใน 15 วินาทีเสมอ
 */
const check = createHealthCache<{ ok: boolean; latencyMs: number; error?: string }>();
const FRESH_TTL_MS = 10_000;
const CACHED_TTL_MS = 5 * 60_000;

export async function GET(request: Request) {
  const useCache = new URL(request.url).searchParams.get('cached') === '1';
  const { value, cached, checkedAt } = await check(useCache ? CACHED_TTL_MS : FRESH_TTL_MS, async () => {
    const startTime = Date.now();
    try {
      await adminDb.collection('system_status').doc('ping').get();
      return { ok: true, latencyMs: Date.now() - startTime };
    } catch (error: any) {
      // ปล่อย Error ชี้เป้าให้ระบุจุดพังได้ทันที
      return { ok: false, latencyMs: Date.now() - startTime, error: error?.message || 'Firebase Admin SDK initialization failed' };
    }
  });

  if (!value.ok) {
    return NextResponse.json({ status: 'unhealthy', database: 'disconnected', error: value.error, cached }, { status: 500 });
  }
  return NextResponse.json({
    status: 'healthy',
    database: 'connected',
    latency: `${value.latencyMs}ms`,
    timestamp: new Date().toISOString(),
    cached,
    checkedAt: new Date(checkedAt).toISOString(),
  }, { status: 200 });
}
