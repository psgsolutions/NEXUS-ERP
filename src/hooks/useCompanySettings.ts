import { useMemo } from "react";
import { useAuth } from "@/context/AuthContext";
import { resolveCompanySettings, type CompanyRegionalSettings } from "@/lib/company-settings";
import { useRealtimeDocument } from "./useRealtimeDocument";

/**
 * ค่าภูมิภาค/ภาษีของบริษัทที่เลือกอยู่ (เขตเวลา สกุลเงิน locale ปฏิทิน อัตรา VAT/WHT) สำหรับหน้าจอ
 * อ่านจาก `companies/{id}` แบบ realtime · ระหว่างโหลดหรืออ่านไม่ได้ใช้ค่าไทย (THAI_DEFAULTS) เพื่อให้หน้าจอแสดงผลเหมือนเดิม
 * ฝั่ง server ใช้ getCompanySettings() (company-settings.server.ts) แทน
 */
export function useCompanySettings(): CompanyRegionalSettings & { loading: boolean } {
  const { companyId } = useAuth();
  const { data, loading } = useRealtimeDocument(companyId ? `companies/${companyId}` : null);
  return useMemo(() => ({ ...resolveCompanySettings(data), loading }), [data, loading]);
}
