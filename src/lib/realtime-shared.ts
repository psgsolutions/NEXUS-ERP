import { createRealtimeStore } from "@/lib/realtime-store";

/**
 * ที่เก็บ listener ของทั้งแท็บ (ใช้ร่วมกันทุกคอมโพเนนต์) — แยกไฟล์เพื่อให้ AuthContext ล้างได้โดยไม่วนอ้างอิงกับ hook
 * listener คงอยู่ต่ออีก 30 นาทีหลังออกจากหน้า (เปลี่ยนหน้าแล้วกลับมาไม่ต้องอ่านทั้ง collection ใหม่)
 */
export const KEEP_ALIVE_MS = 30 * 60_000;
export const realtimeStore = createRealtimeStore(KEEP_ALIVE_MS);
/** ออกจากระบบ/เปลี่ยนผู้ใช้: ปิดทุก listener และล้างข้อมูลของผู้ใช้เดิมออกจากหน่วยความจำ */
export const resetRealtimeCollections = () => realtimeStore.reset();
