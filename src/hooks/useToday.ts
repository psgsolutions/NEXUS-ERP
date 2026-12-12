"use client";

import { todayIn } from "@/lib/datetime";
import { useCompanySettings } from "./useCompanySettings";

/**
 * วันที่วันนี้ (YYYY-MM-DD) ตามเขตเวลาของบริษัท ใช้เป็นค่าเริ่มต้นของวันที่เอกสาร (AGENTS.md ข้อ A6, A14)
 * ห้ามใช้ new Date().toISOString().split("T")[0] ในหน้าจอ: เป็นวันที่ UTC ช่วง 00:00–07:00 น. ของไทยจะได้วันก่อนหน้า
 * อ่านตั้งค่าบริษัทผ่าน listener ร่วม (ไม่อ่านฐานข้อมูลเพิ่ม) · ระหว่างโหลดใช้ Asia/Bangkok
 * วันที่บวก/ลบใช้ addDays() จาก src/lib/datetime.ts
 */
export function useToday(): string {
  const { timezone } = useCompanySettings();
  return todayIn(timezone);
}
