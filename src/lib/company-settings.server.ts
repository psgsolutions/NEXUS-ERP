import { adminDb } from "@/lib/firebase-admin";
import { resolveCompanySettings, THAI_DEFAULTS, type CompanyRegionalSettings } from "./company-settings";

/**
 * [SERVER] อ่านค่าภูมิภาค/ภาษีของบริษัทจาก `companies/{id}` (Admin SDK)
 * - แคชในหน่วยความจำ 60 วินาทีต่อบริษัท (API หนึ่งครั้งเรียกหลายจุดได้โดยไม่อ่านซ้ำ)
 * - อ่านไม่ได้ (ไม่มีเอกสาร/เครือข่ายขัดข้อง) → ใช้ค่าไทย เพื่อให้ผลเหมือนก่อนมีการตั้งค่า
 * - API ที่แก้ค่าต้องเรียก invalidateCompanySettings(companyId) หลังบันทึก
 */

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; value: CompanyRegionalSettings }>();

export async function getCompanySettings(companyId: string): Promise<CompanyRegionalSettings> {
  if (!companyId) return { ...THAI_DEFAULTS, whtRates: [...THAI_DEFAULTS.whtRates] };
  const hit = cache.get(companyId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  let value: CompanyRegionalSettings;
  try {
    const snap = await adminDb.doc(`companies/${companyId}`).get();
    value = resolveCompanySettings(snap.data());
  } catch (err) {
    console.warn("[COMPANY_SETTINGS] ใช้ค่าเริ่มต้นไทย:", companyId, err);
    return resolveCompanySettings(null);
  }
  cache.set(companyId, { at: Date.now(), value });
  return value;
}

export function invalidateCompanySettings(companyId?: string): void {
  if (companyId) cache.delete(companyId);
  else cache.clear();
}
