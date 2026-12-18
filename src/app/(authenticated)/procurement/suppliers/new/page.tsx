"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { 
  X, CheckCircle2, Truck, Building2, 
  MapPin, Phone, Mail, Info, RefreshCw,
  CreditCard, Activity, ShoppingCart, Tag,
  Landmark, Star, Lock, Unlock, Edit3, Package, Layers,
  ChevronRight, Zap, Target, ArrowLeft, Users, Wrench, Trash2, Plus
} from "lucide-react";
import { 
  DocumentPageHeader,
  FormCard,
  FormField,
  ReadonlyFieldValue,
  PillButton, 
  PillInput, 
  PillSelect, 
  PillTabs, 
  NexusDataField,
  cn,
  GlassCard
} from "@/components/ui/Base";
import { SmartAddressPicker, ThaiAddress } from "@/components/ui/SmartAddressPicker";
import { formatCurrency } from "@/lib/erp-logic";
import { useSystemDialog } from "@/context/DialogContext";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/context/AuthContext";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { TaxUnitPanel } from "@/components/shared/TaxUnitPanel";
import { SpellHint } from "@/components/shared/SpellHint";
import { useSuppliers } from "@/hooks/useCustomers";
import { taxIdProblem } from "@/lib/party-identity";
import { emailProblem, phoneProblem } from "@/lib/contact-check";
import { useInlineValidation } from "@/hooks/useMicroInteractions";
import { FieldState } from "@/components/ui/MicroInteractions";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { THAI_BANKS } from "@/lib/choices";
import { createLaborRate } from "@/lib/labor-rate-client";

interface LaborRateItem {
  id: string;
  itemCode?: string;
  serviceType: string;
  unit: string;
  ratePerUnit: number;           // ต้นทุนจ่ายช่าง
  standardSellingPrice?: number;  // ราคาเสนอขายลูกค้า
  remarks?: string;
}

const INITIAL_FORM = {
  name: "",
  entity_category: "TEAM" as "TEAM" | "COMPANY" | "STORE", // ทีมช่าง | บริษัท | ห้าง/ร้าน
  tax_id: "",
  branchCode: "00000",
  unitName: "",
  taxInvoiceName: "",
  phone: "",
  email: "",
  address_detail: "",
  subDistrict: "",
  district: "",
  province: "",
  zipCode: "",
  contact_person: "",
  payment_term: "30 Days",
  business_type: "SERVICE",
  bank_name: "",
  account_number: "",
  account_name: "",
  payment_method: "TRANSFER", // TRANSFER, CHEQUE, CASH
  cheque_documents: "",
  cheque_pickup_day: "",
  cheque_pickup_time: "",
  rating: 5,
  labor_rates: [] as LaborRateItem[]
};

const BANKS = [
  "ธนาคารกสิกรไทย",
  "ธนาคารไทยพาณิชย์",
  "ธนาคารกรุงเทพ",
  "ธนาคารกรุงไทย",
  "ธนาคารทหารไทยธนชาต"
];

export default function NewSupplierPage() {
  const router = useRouter();
  const { user, companyId: currentCompanyId } = useAuth();
  const { showAlert, showConfirm } = useSystemDialog();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const taxIdVal = useInlineValidation(form.tax_id, taxIdProblem);
  const phoneVal = useInlineValidation(form.phone, phoneProblem);
  const emailVal = useInlineValidation(form.email, emailProblem);
  // ผู้ขายทั้งเครือ — เตือนเลขผู้เสียภาษีที่มีอยู่แล้ว
  const { data: existingSuppliers } = useSuppliers<any>({ includeGroupOnly: true });

  const handleBack = async () => {
    if (form.name || form.tax_id) {
      if (await showConfirm("คุณมีการกรอกข้อมูลค้างไว้ ต้องการยกเลิกและย้อนกลับโดยไม่บันทึกหรือไม่?")) {
        router.back();
      }
    } else {
      router.back();
    }
  };

  const handleCommit = async () => {
    // 1. Validate fields
    if (!form.name.trim()) return void showAlert("กรุณาระบุชื่อช่าง/ทีมช่าง/นิติบุคคล");
    
    // Tax ID / National ID check: Only digits, exactly 13 characters
    if (!form.tax_id) return void showAlert("กรุณาระบุเลขประจำตัวประชาชนหรือเลขประจำตัวผู้เสียภาษี");
    if (form.tax_id.length !== 13) return void showAlert("เลขประจำตัวต้องมีครบ 13 หลักตามกฎหมายกำหนด");
    if (!/^\d{13}$/.test(form.tax_id)) return void showAlert("เลขประจำตัวต้องเป็นตัวเลข 13 หลักเท่านั้น");
    if (taxIdProblem(form.tax_id)) return void showAlert(taxIdProblem(form.tax_id));

    // Contact info check
    if (!form.phone.trim()) return void showAlert("กรุณาระบุเบอร์โทรศัพท์ติดต่อ");
    if (!/^\d{9,10}$/.test(form.phone.replace(/[-+\s]/g, ""))) return void showAlert("เบอร์โทรศัพท์ไม่ถูกต้อง (ต้องเป็นตัวเลข 9-10 หลัก)");

    // Address check
    if (!form.province || !form.zipCode) {
      return void showAlert("กรุณาค้นหาที่อยู่ผ่าน Smart Address Picker และระบุให้ครบถ้วน");
    }

    // Financial check based on payment method
    if (form.payment_method === "TRANSFER") {
      if (!form.bank_name) return void showAlert("กรุณาเลือกธนาคาร");
      if (!form.account_number.trim()) return void showAlert("กรุณาระบุเลขที่บัญชีธนาคาร");
      if (!/^\d+$/.test(form.account_number.replace(/[-+\s]/g, ""))) return void showAlert("เลขที่บัญชีธนาคารต้องเป็นตัวเลขเท่านั้น");
      if (!form.account_name.trim()) return void showAlert("กรุณาระบุชื่อบัญชีธนาคาร");
    } else if (form.payment_method === "CHEQUE") {
      if (!form.cheque_documents.trim()) return void showAlert("กรุณาระบุเอกสารที่ต้องเตรียมในการรับเช็ค");
      if (!form.cheque_pickup_day.trim()) return void showAlert("กรุณาระบุวันที่รับเช็ค (เช่น ทุกวันศุกร์)");
      if (!form.cheque_pickup_time.trim()) return void showAlert("กรุณาระบุช่วงเวลารับเช็ค");
    }

    if (!user || !currentCompanyId) return;

    setIsSubmitting(true);
    try {

      const categoryLabel = form.entity_category === "TEAM" ? "ทีมช่าง" : form.entity_category === "COMPANY" ? "บริษัท" : "ห้าง/ร้าน";
      const payload = {
        ...form,
        category: categoryLabel,
        contractor_type: form.entity_category,
        taxId: form.tax_id,
        status: "active",
        isActive: true
      };

      // บันทึกผ่าน API: ผู้ขายและผู้รับเหมาใช้รหัสเดียวกัน (ตรวจเลขผู้เสียภาษีซ้ำในเครือ)
      const createParty = async (entity: "suppliers" | "contractors", id?: string) => {
        const res = await apiFetch("/api/master-data", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ companyId: currentCompanyId, action: "create", entity, ...(id ? { id } : {}), data: payload }),
        });
        const d = await res.json();
        if (!res.ok || !d.success) throw new Error(d.error || "บันทึกข้อมูลไม่สำเร็จ");
        return d.id as string;
      };
      const supplierRef = { id: await createParty("suppliers") };
      await createParty("contractors", supplierRef.id);

      // อัตราค่าแรง → รายการค่าแรงของช่าง (เลือกได้ในงานบริการ ใบเสนอราคา BOQ) + subcontractor_rates · ราคาขายเริ่มต้นกำไร 20%
      for (const rate of form.labor_rates || []) {
        if (rate.serviceType && rate.ratePerUnit > 0) {
          await createLaborRate(currentCompanyId, { id: supplierRef.id, name: form.name }, {
            serviceType: rate.serviceType, unit: rate.unit || "จุด", ratePerUnit: Number(rate.ratePerUnit),
            standardSellingPrice: Number(rate.standardSellingPrice) || undefined, remarks: rate.remarks || "", itemCode: rate.itemCode || undefined,
          });
        }
      }

      // ประวัติการสร้างบันทึกที่ server (/api/master-data และ /api/procurement/subcontractor-rates)
      
      showAlert("บันทึกข้อมูลช่างและอัตราค่าแรงเรียบร้อยแล้ว", "แจ้งเตือน", "info");
      router.back();
    } catch (err: any) {
      console.error(err);
      showAlert(`เกิดข้อผิดพลาดในการบันทึก: ${err.message}`, "แจ้งเตือน", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSmartAddress = (addr: ThaiAddress) => {
    if (isLocked) return;
    setForm(prev => ({ 
      ...prev, 
      subDistrict: addr.subDistrict, 
      district: addr.district, 
      province: addr.province, 
      zipCode: addr.zipCode 
    }));
  };

  const headerContent = (
    <DocumentPageHeader
      title="ทะเบียนช่างและผู้รับเหมา"
      docNumber="SUB-CONTRACT"
      subtitle="ลงทะเบียนข้อมูลช่าง ผู้รับเหมาช่วง คู่ค้า และข้อมูลความเชี่ยวชาญ"
      onBack={handleBack}
      actions={
        <>
          <PillButton variant="glass" onClick={handleBack} className="h-8 px-4 text-xs font-bold text-white/50">
            ยกเลิก
          </PillButton>
          <PillButton variant="save" onClick={handleCommit} disabled={isSubmitting} className="h-8 px-5 text-xs font-bold">
            {isSubmitting ? <RefreshCw className="animate-spin mr-1.5" size={14} /> : <CheckCircle2 size={14} className="mr-1.5" />}
            บันทึกข้อมูลช่าง
          </PillButton>
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4 pr-2 pb-10">
      {/* 1. การ์ดข้อมูลทั่วไป */}
      <FormCard
        title="01 · ข้อมูลทั่วไป"
        icon={<Building2 size={16} className="text-nexus-teal" />}
        accent="teal"
      >
        <div className="space-y-4">
          <FormField label="ประเภทสถานประกอบการ / ช่าง" required>
            <div data-compact-controls="" className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full">
              <button
                type="button"
                onClick={() => setForm({ ...form, entity_category: "TEAM" })}
                className={cn(
                  "h-9 px-4 rounded-full text-xs font-bold transition-all border flex items-center justify-center gap-2",
                  form.entity_category === "TEAM"
                    ? "bg-nexus-teal/20 text-nexus-teal border-nexus-teal/40 backdrop-blur-md shadow-neon-teal"
                    : "bg-white/[0.02] text-white/50 border-white/10 hover:bg-white/[0.05]"
                )}
              >
                <Users size={14} /> ทีมช่าง / ช่างอิสระ
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, entity_category: "COMPANY" })}
                className={cn(
                  "h-9 px-4 rounded-full text-xs font-bold transition-all border flex items-center justify-center gap-2",
                  form.entity_category === "COMPANY"
                    ? "bg-nexus-blue/20 text-nexus-blue border-nexus-blue/40 backdrop-blur-md shadow-neon-blue"
                    : "bg-white/[0.02] text-white/50 border-white/10 hover:bg-white/[0.05]"
                )}
              >
                <Building2 size={14} /> บริษัท
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, entity_category: "STORE" })}
                className={cn(
                  "h-9 px-4 rounded-full text-xs font-bold transition-all border flex items-center justify-center gap-2",
                  form.entity_category === "STORE"
                    ? "bg-purple-500/20 text-purple-400 border-purple-500/40 backdrop-blur-md"
                    : "bg-white/[0.02] text-white/50 border-white/10 hover:bg-white/[0.05]"
                )}
              >
                <Package size={14} /> ห้าง / ร้าน
              </button>
            </div>
          </FormField>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <FormField label="ชื่อช่าง / บริษัท / ห้างร้าน" required className="md:col-span-6">
              <PillInput value={form.name} onChange={(e) => setForm({...form, name: e.target.value})} placeholder="ระบุชื่อทีมช่าง หรือชื่อนิติบุคคลเต็ม..." className="w-full h-8" />
              <SpellHint value={form.name} onFix={(v) => setForm({ ...form, name: v })} />
            </FormField>
            <FormField label={form.entity_category === "TEAM" ? "เลขประจำตัวประชาชน/ผู้เสียภาษี" : "เลขประจำตัวผู้เสียภาษี"} required error={taxIdVal.message || undefined} className="md:col-span-4">
              <FieldState state={taxIdVal.state} showMessage={false}>
                <PillInput
                  value={form.tax_id}
                  onChange={(e) => {
                    const numericVal = e.target.value.replace(/[^0-9]/g, "").slice(0, 13);
                    setForm({...form, tax_id: numericVal});
                  }}
                  onBlur={taxIdVal.onBlur}
                  placeholder="13 หลัก (ตัวเลขเท่านั้น)..."
                  className="w-full h-8 font-mono text-nexus-teal"
                />
              </FieldState>
            </FormField>
            <FormField label="รหัสสาขา" className="md:col-span-2">
              <PillInput value={form.branchCode} onChange={(e) => setForm({ ...form, branchCode: e.target.value.replace(/[^0-9]/g, "").slice(0, 5) })} placeholder="00000" className="w-full h-8 font-mono" />
            </FormField>
          </div>
          <TaxUnitPanel
            records={existingSuppliers || []}
            taxId={form.tax_id}
            branchCode={form.branchCode}
            unitName={form.unitName}
            taxInvoiceName={form.taxInvoiceName}
            baseName={form.name}
            hrefOf={() => "/procurement"}
            onChange={(v) => setForm({ ...form, ...v })}
          />

          <section className="space-y-3 pt-3 border-t border-white/10">
            <h4 className="text-[12px] font-semibold text-white/75 flex items-center gap-2">
              <MapPin size={14} className="text-nexus-teal" /> พิกัดและการติดต่อ
            </h4>
            <SmartAddressPicker onSelect={handleSmartAddress} />
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="จังหวัด">
                <ReadonlyFieldValue tone="muted">{form.province || "-"}</ReadonlyFieldValue>
              </FormField>
              <FormField label="รหัสไปรษณีย์">
                <ReadonlyFieldValue mono tone="muted">{form.zipCode || "-"}</ReadonlyFieldValue>
              </FormField>
              <FormField label="เบอร์โทรศัพท์" required error={phoneVal.message || undefined}>
                <FieldState state={phoneVal.state} showMessage={false}>
                  <PillInput
                    value={form.phone}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 10);
                      setForm({...form, phone: val});
                    }}
                    onBlur={phoneVal.onBlur}
                    placeholder="08XXXXXXXX"
                    className="w-full h-8 font-mono text-nexus-teal"
                  />
                </FieldState>
              </FormField>
              <FormField label="อีเมล" error={emailVal.message || undefined}>
                <FieldState state={emailVal.state} showMessage={false}>
                  <PillInput type="email" value={form.email} onChange={(e) => setForm({...form, email: e.target.value})} onBlur={emailVal.onBlur} className="w-full h-8" placeholder="example@domain.com" />
                </FieldState>
              </FormField>
            </div>
          </section>
        </div>
      </FormCard>

      {/* 2. การ์ดรายการราคาค่าแรง */}
      <FormCard
        title="02 · ราคาค่าแรง"
        icon={<Wrench size={16} className="text-nexus-blue" />}
        accent="blue"
        cleanForm={false}
        headerRight={
          <PillButton
            variant="glass"
            type="button"
            onClick={() => {
              setForm(prev => ({
                ...prev,
                labor_rates: [
                  ...prev.labor_rates,
                  { id: `rate_${Date.now()}`, serviceType: "", unit: "จุด", ratePerUnit: 0, remarks: "" }
                ]
              }));
            }}
            className="h-8 text-nexus-blue border-nexus-blue/30 text-xs px-3"
          >
            <Plus size={14} className="mr-1" /> เพิ่มรายการค่าแรง
          </PillButton>
        }
      >
        {/* Quick Presets Bar */}
        <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/5 space-y-2">
          <span className="text-[11px] font-medium text-white/45">คำแนะนำรายการงานยอดนิยม:</span>
          <div className="flex flex-wrap gap-1.5">
            {[
              { name: "งานติดตั้งสายสัญญาณ LAN CAT6", unit: "จุด", rate: 350 },
              { name: "งานติดตั้งกล้องวงจรปิด CCTV", unit: "จุด", rate: 500 },
              { name: "งานติดตั้ง Core Switch & Access Point", unit: "ชุด", rate: 1200 },
              { name: "งานเข้าหัวและสพลายส์สาย Fiber Optic", unit: "จุด", rate: 450 },
              { name: "งานซ่อมบำรุงและตรวจเช็คระบบรายวัน", unit: "วัน", rate: 1500 }
            ].map((preset, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setForm(prev => ({
                    ...prev,
                    labor_rates: [
                      ...prev.labor_rates,
                      { id: `preset_${Date.now()}_${idx}`, serviceType: preset.name, unit: preset.unit, ratePerUnit: preset.rate, remarks: "Preset" }
                    ]
                  }));
                }}
                className="px-3 py-1 rounded-full bg-white/[0.03] border border-white/10 hover:border-nexus-blue/40 hover:bg-nexus-blue/10 text-xs font-bold text-white/70 hover:text-nexus-blue transition-all flex items-center gap-1"
              >
                <Plus size={12} /> {preset.name} ({preset.rate} ฿/{preset.unit})
              </button>
            ))}
          </div>
        </div>

        {/* Rates Table / List */}
        {form.labor_rates.length === 0 ? (
          <div className="p-8 border border-dashed border-white/10 rounded-2xl text-center text-white/40 text-xs space-y-2">
            <Wrench size={26} className="mx-auto text-white/20" />
            <p>ยังไม่มีรายการอัตราค่าแรง สามารถคลิกปุ่มด้านบนหรือเลือกคำแนะนำด้านบนเพื่อเพิ่มรายการ</p>
          </div>
        ) : (
          <div className="space-y-2">
            {form.labor_rates.map((rate, index) => (
              <div key={rate.id} className="p-3 rounded-2xl bg-white/[0.02] border border-white/10 hover:border-white/20 transition-all">
                <div className="flex items-center justify-between gap-2.5">
                  <span className="px-2 py-0.5 rounded-full bg-nexus-blue/10 text-nexus-blue border border-nexus-blue/30 font-mono text-[11px] font-bold">
                    #{index + 1}
                  </span>
                  <div className="flex-1 grid grid-cols-1 md:grid-cols-5 gap-2">
                    <div className="md:col-span-2">
                      <PillInput
                        value={rate.serviceType}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm(prev => ({
                            ...prev,
                            labor_rates: prev.labor_rates.map(r => r.id === rate.id ? { ...r, serviceType: val } : r)
                          }));
                        }}
                        placeholder="ชื่องาน/ประเภทงานบริการ..."
                        className="w-full h-8 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <PillInput
                        value={rate.unit}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm(prev => ({
                            ...prev,
                            labor_rates: prev.labor_rates.map(r => r.id === rate.id ? { ...r, unit: val } : r)
                          }));
                        }}
                        placeholder="หน่วย (จุด, เมตร, วัน)..."
                        className="w-full h-8 text-xs font-bold text-center"
                      />
                    </div>
                    <div>
                      <PillInput
                        type="number"
                        value={rate.ratePerUnit || ""}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setForm(prev => ({
                            ...prev,
                            labor_rates: prev.labor_rates.map(r => r.id === rate.id ? { ...r, ratePerUnit: val } : r)
                          }));
                        }}
                        placeholder="ต้นทุนจ่ายช่าง ฿"
                        title="ต้นทุนจ่ายช่าง"
                        className="w-full h-8 text-xs font-bold font-mono text-right text-rose-400 bg-rose-500/5 border-rose-500/20"
                      />
                    </div>
                    <div>
                      <PillInput
                        type="number"
                        value={rate.standardSellingPrice || ""}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setForm(prev => ({
                            ...prev,
                            labor_rates: prev.labor_rates.map(r => r.id === rate.id ? { ...r, standardSellingPrice: val } : r)
                          }));
                        }}
                        placeholder="ราคาขายลูกค้า ฿"
                        title="ราคาเสนอขายลูกค้า"
                        className="w-full h-8 text-xs font-bold font-mono text-right text-emerald-400 bg-emerald-500/5 border-emerald-500/20"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setForm(prev => ({
                        ...prev,
                        labor_rates: prev.labor_rates.filter(r => r.id !== rate.id)
                      }));
                    }}
                    className="p-1.5 text-white/30 hover:text-danger transition-colors shrink-0"
                    title="ลบรายการ"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </FormCard>

      {/* 3. การ์ดข้อมูลการเงิน */}
      <FormCard
        title="03 · ข้อมูลการเงิน"
        icon={<Landmark size={16} className="text-purple-400" />}
        accent="purple"
      >
        <div className="space-y-3">
          <FormField label="วิธีการรับเงิน / ชำระเงิน" required>
            <PillSelect value={form.payment_method} onChange={(e) => setForm({...form, payment_method: e.target.value})} className="w-full h-8 text-purple-400">
              <option value="TRANSFER">โอนเงินผ่านบัญชีธนาคาร</option>
              <option value="CHEQUE">รับด้วยเช็ค</option>
              <option value="CASH">ชำระด้วยเงินสด</option>
            </PillSelect>
          </FormField>

          {form.payment_method === "TRANSFER" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              <FormField label="ธนาคาร" required>
                <ChoiceInput historyKey="finance.bankName" value={form.bank_name} onChange={(v) => setForm({ ...form, bank_name: v })} options={[...THAI_BANKS, ...BANKS]} placeholder="เลือกหรือพิมพ์ชื่อธนาคาร" className="w-full" />
              </FormField>
              <FormField label="เลขที่บัญชี" required>
                <PillInput
                  value={form.account_number}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 15);
                    setForm({...form, account_number: val});
                  }}
                  placeholder="ตัวเลขเท่านั้น..."
                  className="w-full h-8 font-mono text-nexus-teal"
                />
              </FormField>
              <FormField label="ชื่อบัญชี" required>
                <PillInput value={form.account_name} onChange={(e) => setForm({...form, account_name: e.target.value})} placeholder="ระบุชื่อบัญชี..." className="w-full h-8" />
              </FormField>
            </div>
          )}

          {form.payment_method === "CHEQUE" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <FormField label="เอกสารที่ต้องเตรียมมารับเช็ค" required className="md:col-span-2">
                <PillInput
                  value={form.cheque_documents}
                  onChange={(e) => setForm({...form, cheque_documents: e.target.value})}
                  placeholder="เช่น ใบเสนอราคาจริง, สำเนาหนังสือรับรองบริษัท, ใบมอบอำนาจ..."
                  className="w-full h-8"
                />
              </FormField>
              <FormField label="วันที่รับเช็คได้" required>
                <PillInput
                  value={form.cheque_pickup_day}
                  onChange={(e) => setForm({...form, cheque_pickup_day: e.target.value})}
                  placeholder="เช่น ทุกวันศุกร์ หรือ ทุกวันที่ 25 ของเดือน..."
                  className="w-full h-8"
                />
              </FormField>
              <FormField label="ช่วงเวลาที่รับเช็คได้" required>
                <PillInput
                  value={form.cheque_pickup_time}
                  onChange={(e) => setForm({...form, cheque_pickup_time: e.target.value})}
                  placeholder="เช่น 09:00 - 12:00 หรือ 13:00 - 16:00..."
                  className="w-full h-8"
                />
              </FormField>
            </div>
          )}

          {form.payment_method === "CASH" && (
            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 text-center text-white/50 text-[12px] font-bold">
              ชำระเงินสดหน้าร้านหรือตามตกลง (ไม่ต้องระบุเอกสารเพิ่มเติม)
            </div>
          )}
        </div>
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <div className="p-4 xl:p-6 space-y-4">
      <FormCard title="04 · ตารางสรุป" icon={<Target size={16} className="text-emerald-400" />} accent="emerald">
        <div className="space-y-3">
          <div className="flex justify-between items-center pb-2 border-b border-white/5 text-xs">
            <span className="text-white/45 font-medium">ประเภทช่าง:</span>
            <span className="text-nexus-teal font-bold font-mono">
              {form.entity_category === "TEAM" ? "ทีมช่าง/ช่างอิสระ" : form.entity_category === "COMPANY" ? "บริษัท" : "ห้าง/ร้าน"}
            </span>
          </div>
          <div className="flex justify-between items-center pb-2 border-b border-white/5 text-xs">
            <span className="text-white/45 font-medium">รายการค่าแรงที่ตั้ง:</span>
            <span className="text-nexus-blue font-bold font-mono">
              {form.labor_rates.length} รายการ
            </span>
          </div>
          <div className="flex justify-between items-center pb-2 border-b border-white/5 text-xs">
            <span className="text-white/45 font-medium">การชำระเงิน:</span>
            <span className="text-purple-400 font-bold font-mono">
              {form.payment_method === "TRANSFER" ? "โอนเงิน" : form.payment_method === "CHEQUE" ? "เช็ค" : "เงินสด"}
            </span>
          </div>

          <FormField label="เครดิตเทอม">
            <PillSelect noUsageSort value={form.payment_term} onChange={(e) => setForm({...form, payment_term: e.target.value})} className="w-full h-8">
              <option>Cash</option>
              <option>7 Days</option>
              <option>15 Days</option>
              <option>30 Days</option>
              <option>60 Days</option>
            </PillSelect>
          </FormField>

          <div className="p-3 bg-white/[0.02] rounded-2xl border border-white/5 flex flex-col items-center gap-1.5">
            <span className="text-[11px] font-medium text-white/45">คะแนนประเมินช่าง</span>
            <div className="flex gap-1 text-warning">
              {[1,2,3,4,5].map(i => <Star key={i} size={16} fill={i <= form.rating ? "currentColor" : "none"} />)}
            </div>
          </div>
        </div>
      </FormCard>
    </div>
  );

  return (
    <NexusPageLayout
      header={headerContent}
      leftContent={leftContent}
      rightSidebar={rightSidebar}
    />
  );
}


