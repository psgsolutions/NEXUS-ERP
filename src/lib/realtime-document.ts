/** สถานะของเอกสารเดียวที่ hook ถืออยู่ พร้อม path ของเอกสารนั้น (ไม่ผูกกับ Firebase/React เพื่อทดสอบได้) */
export interface HeldDoc<T = any> { path: string | null; data: T | null; loading: boolean; error: Error | null }

export const loadingDoc = (path: string | null): HeldDoc<never> => ({ path, data: null, loading: !!path, error: null });

/**
 * สถานะที่ต้องแสดงในรอบ render นี้: ใช้ค่าที่ถืออยู่เฉพาะเมื่อเป็นของ path ปัจจุบัน
 * path เพิ่งเปลี่ยน (เช่น สลับบริษัท หรือเพิ่งรู้เลขที่เอกสาร) = กำลังโหลดทันที ไม่ปล่อยเอกสารเดิมหรือ "โหลดเสร็จ" ออกไปหนึ่งรอบ
 */
export const currentDoc = <T>(held: HeldDoc<T>, path: string | null): HeldDoc<T> => (held.path === path ? held : loadingDoc(path));
