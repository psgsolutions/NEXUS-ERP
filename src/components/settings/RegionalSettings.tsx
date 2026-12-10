"use client";

import React, { useEffect, useState } from "react";
import { Globe, Save } from "lucide-react";
import { GlassCard, PillButton, PillInput, PillSelect } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { useSystemDialog } from "@/context/DialogContext";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { apiFetch } from "@/lib/api-client";
import { can } from "@/lib/permissions";
import { displayYear, formatCurrency, THAI_DEFAULTS, validateCompanySettingsPatch, type CompanyRegionalSettings } from "@/lib/company-settings";
import { dateKeyIn, timeIn } from "@/lib/datetime";
import { vatOf } from "@/lib/money";

/**
 * ภาษาและภูมิภาค: เขตเวลา สกุลเงิน รูปแบบตัวเลข ปฏิทิน อัตรา VAT และอัตราหัก ณ ที่จ่าย (companies/{id}.settings)
 * บริษัทไทยไม่ต้องแก้อะไร ค่าเริ่มต้นคือค่าไทย · บันทึกผ่าน /api/settings/company (action "regional")
 */

const TIMEZONES: [string, string][] = [
  ["Asia/Bangkok", "ไทย (UTC+7)"], ["Asia/Ho_Chi_Minh", "เวียดนาม (UTC+7)"], ["Asia/Vientiane", "ลาว (UTC+7)"], ["Asia/Phnom_Penh", "กัมพูชา (UTC+7)"],
  ["Asia/Yangon", "เมียนมา (UTC+6:30)"], ["Asia/Kuala_Lumpur", "มาเลเซีย (UTC+8)"], ["Asia/Singapore", "สิงคโปร์ (UTC+8)"], ["Asia/Manila", "ฟิลิปปินส์ (UTC+8)"],
  ["Asia/Jakarta", "อินโดนีเซีย จาการ์ตา (UTC+7)"], ["Asia/Hong_Kong", "ฮ่องกง (UTC+8)"], ["Asia/Shanghai", "จีน (UTC+8)"], ["Asia/Tokyo", "ญี่ปุ่น (UTC+9)"],
  ["Asia/Kolkata", "อินเดีย (UTC+5:30)"], ["Asia/Dubai", "สหรัฐอาหรับเอมิเรตส์ (UTC+4)"], ["Europe/London", "สหราชอาณาจักร"], ["UTC", "เวลาสากล UTC"],
];
const CURRENCIES: [string, string][] = [
  ["THB", "บาท"], ["USD", "ดอลลาร์สหรัฐ"], ["EUR", "ยูโร"], ["SGD", "ดอลลาร์สิงคโปร์"], ["MYR", "ริงกิต"], ["VND", "ด่อง"], ["LAK", "กีบ"], ["KHR", "เรียล"],
  ["MMK", "จ๊าด"], ["IDR", "รูเปียห์"], ["PHP", "เปโซฟิลิปปินส์"], ["JPY", "เยน"], ["CNY", "หยวน"], ["HKD", "ดอลลาร์ฮ่องกง"], ["GBP", "ปอนด์"],
];
const LOCALES: [string, string][] = [["th-TH", "ไทย"], ["en-US", "อังกฤษ (สหรัฐ)"], ["en-GB", "อังกฤษ (สหราชอาณาจักร)"], ["en-SG", "อังกฤษ (สิงคโปร์)"], ["vi-VN", "เวียดนาม"], ["lo-LA", "ลาว"], ["ms-MY", "มาเลย์"], ["id-ID", "อินโดนีเซีย"], ["ja-JP", "ญี่ปุ่น"], ["zh-CN", "จีน"]];

type Form = { timezone: string; currency: string; locale: string; calendar: string; vatRate: string; whtRates: string };
const toForm = (s: CompanyRegionalSettings): Form => ({ ...s, vatRate: String(s.vatRate), whtRates: s.whtRates.join(", ") });
const toPatch = (f: Form) => ({
  timezone: f.timezone, currency: f.currency, locale: f.locale, calendar: f.calendar,
  vatRate: f.vatRate.trim() === "" ? NaN : Number(f.vatRate),
  whtRates: f.whtRates.split(/[,\s]+/).filter(Boolean).map(Number),
});

export function RegionalSettings() {
  const { companyId, roles } = useAuth();
  const { showAlert, showConfirm } = useSystemDialog();
  const current = useCompanySettings();
  const canEdit = can(roles, "settings:manage");
  const [form, setForm] = useState<Form>(() => toForm(THAI_DEFAULTS));
  const [busy, setBusy] = useState(false);
  const saved = JSON.stringify(toForm(current));

  // โหลดเสร็จ/มีคนอื่นบันทึก: แสดงค่าล่าสุด
  useEffect(() => { if (!current.loading) setForm(JSON.parse(saved)); }, [saved, current.loading]);

  const patch = toPatch(form);
  const { errors } = validateCompanySettingsPatch(patch);
  const dirty = JSON.stringify(form) !== saved;
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!companyId || Object.keys(errors).length) return;
    if (patch.vatRate !== current.vatRate && !(await showConfirm(`เปลี่ยนอัตรา VAT จาก ${current.vatRate}% เป็น ${patch.vatRate}% มีผลกับเอกสารที่ออกหลังบันทึก ควรปรึกษาผู้ทำบัญชีก่อน ยืนยันหรือไม่?`))) return;
    setBusy(true);
    try {
      const r = await apiFetch("/api/settings/company", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "regional", settings: patch }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.error || "บันทึกไม่สำเร็จ");
      showAlert("บันทึกภาษาและภูมิภาคแล้ว มีผลกับเอกสารที่ออกหลังจากนี้", "บันทึกแล้ว", "info");
    } catch (e: any) {
      showAlert(e.message, "บันทึกไม่สำเร็จ", "error");
    } finally {
      setBusy(false);
    }
  };

  const now = Date.now();
  const previewDate = (() => {
    const tz = errors.timezone ? current.timezone : form.timezone;
    const [y, m, d] = dateKeyIn(now, tz).split("-").map(Number);
    return `${d}/${m}/${displayYear(y, form.calendar === "gregorian" ? "gregorian" : "buddhist")} ${timeIn(now, tz)}`;
  })();
  const previewMoney = errors.currency || errors.locale ? "-" : formatCurrency(1234567.5, { locale: form.locale, currency: form.currency });

  const field = (label: string, err: string | undefined, child: React.ReactNode) => (
    <label className="space-y-1 block">
      <span className="text-[12px] text-white/60">{label}</span>
      {child}
      {err && <span className="block text-[12px] text-danger">{err}</span>}
    </label>
  );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-4" data-regional-settings>
      <GlassCard className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Globe size={16} className="text-nexus-teal" />
          <h3 className="text-[14px] font-bold text-white flex-1">ภาษาและภูมิภาค</h3>
          {canEdit && <PillButton variant="primary" className="h-9 px-4 text-xs" disabled={busy || !dirty || Object.keys(errors).length > 0} onClick={save}><Save size={14} /> บันทึก</PillButton>}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {field("เขตเวลา", errors.timezone, (
            <PillSelect value={form.timezone} disabled={!canEdit} onChange={(e) => set("timezone")(e.target.value)} className="h-9 w-full text-[12px]">
              {(TIMEZONES.some(([v]) => v === form.timezone) ? TIMEZONES : [[form.timezone, form.timezone] as [string, string], ...TIMEZONES]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </PillSelect>
          ))}
          {field("สกุลเงินหลัก", errors.currency, (
            <PillSelect value={form.currency} disabled={!canEdit} onChange={(e) => set("currency")(e.target.value)} className="h-9 w-full text-[12px]">
              {(CURRENCIES.some(([v]) => v === form.currency) ? CURRENCIES : [[form.currency, form.currency] as [string, string], ...CURRENCIES]).map(([v, l]) => <option key={v} value={v}>{v} · {l}</option>)}
            </PillSelect>
          ))}
          {field("รูปแบบตัวเลข", errors.locale, (
            <PillSelect value={form.locale} disabled={!canEdit} onChange={(e) => set("locale")(e.target.value)} className="h-9 w-full text-[12px]">
              {(LOCALES.some(([v]) => v === form.locale) ? LOCALES : [[form.locale, form.locale] as [string, string], ...LOCALES]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </PillSelect>
          ))}
          {field("ปีที่แสดง", errors.calendar, (
            <PillSelect value={form.calendar} disabled={!canEdit} onChange={(e) => set("calendar")(e.target.value)} className="h-9 w-full text-[12px]">
              <option value="buddhist">พุทธศักราช (พ.ศ.)</option>
              <option value="gregorian">คริสต์ศักราช (ค.ศ.)</option>
            </PillSelect>
          ))}
          {field("อัตราภาษีมูลค่าเพิ่ม (%)", errors.vatRate, (
            <PillInput inputMode="decimal" value={form.vatRate} disabled={!canEdit} onChange={(e) => set("vatRate")(e.target.value.replace(/[^\d.]/g, ""))} className="h-9 w-full text-right font-mono" />
          ))}
          {field("อัตราหัก ณ ที่จ่ายที่เลือกได้ (%) คั่นด้วยจุลภาค", errors.whtRates, (
            <PillInput value={form.whtRates} disabled={!canEdit} onChange={(e) => set("whtRates")(e.target.value.replace(/[^\d.,\s]/g, ""))} className="h-9 w-full font-mono" />
          ))}
        </div>
        <p className="text-[12px] text-white/45 leading-relaxed">ค่าเริ่มต้นเป็นค่าของประเทศไทย บริษัทไทยไม่ต้องแก้ · การเปลี่ยนมีผลกับเอกสารที่ออกหลังบันทึกเท่านั้น เอกสารเดิมไม่เปลี่ยน</p>
      </GlassCard>
      <GlassCard className="p-5 space-y-2">
        <p className="text-[12px] font-bold text-white/80">ตัวอย่างการแสดงผล</p>
        <div className="flex items-center gap-2 text-[12px]"><span className="flex-1 text-white/60">วันและเวลาขณะนี้</span><span className="font-mono text-white">{previewDate}</span></div>
        <div className="flex items-center gap-2 text-[12px]"><span className="flex-1 text-white/60">จำนวนเงิน</span><span className="font-mono text-white">{previewMoney}</span></div>
        <div className="flex items-center gap-2 text-[12px]"><span className="flex-1 text-white/60">VAT ของ 100.00</span><span className="font-mono text-white">{errors.vatRate ? "-" : formatCurrency(vatOf(100, patch.vatRate), { locale: form.locale, currency: errors.currency ? current.currency : form.currency })}</span></div>
      </GlassCard>
    </div>
  );
}
