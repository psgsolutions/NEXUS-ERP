/** รวมประวัติสต็อกจากสองแหล่ง เรียงใหม่สุดก่อน */
const toMs = (v: any) => (v?.seconds ? v.seconds * 1000 : v instanceof Date ? v.getTime() : v ? new Date(v).getTime() : 0);

export function mergeStockMovements(legacy: { docId: string; data: any }[], engine: { docId: string; data: any }[], max = 30): any[] {
  return [
    ...legacy.map((x) => ({ id: x.docId, ...x.data })),
    ...engine.map((x) => ({ id: x.docId, ...x.data, createdAt: x.data.timestamp, fromLocation: x.data.fromLocation || "EXTERNAL" })),
  ].sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt)).slice(0, max);
}
