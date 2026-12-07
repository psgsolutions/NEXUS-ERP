"use client";

import React, { useState } from 'react';
import { PillInput, PillButton, cn } from '@/components/ui/Base';
import { Save, Building2, MapPin, Phone, ArrowLeft } from 'lucide-react';
import { db } from '@/lib/firebase-client';
import { apiFetch } from "@/lib/api-client";
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';
import { useSystemDialog } from '@/context/DialogContext';
import NexusPageLayout from '@/components/layout/NexusPageLayout';
import { DocumentStepper } from '@/components/ui/DocumentStepper';
import { TaxUnitPanel } from '@/components/shared/TaxUnitPanel';
import { SpellHint } from '@/components/shared/SpellHint';
import { useCustomers } from '@/hooks/useCustomers';
import { taxIdProblem } from '@/lib/party-identity';
import { ThaiAddressAutocomplete } from "@/components/ui/ThaiAddressAutocomplete";
import { customerAddressParts, formatAddress } from "@/lib/address";

function convertThaiNumeralsToArabic(text: string): string {
  if (!text) return '';
  const thaiNumerals = ['๐', '๑', '๒', '๓', '๔', '๕', '๖', '๗', '๘', '๙'];
  return text.split('').map(char => {
    const index = thaiNumerals.indexOf(char);
    return index !== -1 ? index.toString() : char;
  }).join('');
}

function Field({ label, children, required }: { label: string, children: React.ReactNode, required?: boolean }) {
  const cleanLabel = label.replace('*', '').trim();
  const hasAsterisk = required || label.includes('*');
  const parts = cleanLabel.split(' (');
  const thaiText = parts[0];
  const engText = parts.length > 1 ? '(' + parts[1] : '';

  return (
    <div className="space-y-2 w-full flex flex-col items-start justify-center">
      <label className="text-[12px] font-bold text-white/70 flex flex-wrap items-center gap-1">
        <span className="flex items-center">
          {thaiText}
          {hasAsterisk && <span className="text-danger ml-1 font-bold">*</span>}
        </span>
        {engText && <span className="text-white/40 font-normal uppercase tracking-widest text-[11px]">{engText}</span>}
      </label>
      {children}
    </div>
  );
}

export default function CustomerDataEntryPage() {
  const { user, companyId } = useAuth();
  const router = useRouter();
  const { showAlert } = useSystemDialog();
  const currentCompanyId = companyId || "";

  const [formData, setFormData] = useState({
    customerName: '',
    taxId: '',
    branchCode: '00000',
    unitName: '',
    taxInvoiceName: '',
    addressNo: '',
    building: '',
    soi: '',
    road: '',
    subDistrict: '',
    district: '',
    province: '',
    zipCode: '',
    phoneNumber: '',
    email: ''
  });

  const [isSaving, setIsSaving] = useState(false);
  // ทุกรายการในเครือ (รวมที่ยังไม่ได้ใช้ในบริษัทนี้) — เตือนเลขผู้เสียภาษีที่มีอยู่แล้ว
  const { data: existingCustomers } = useCustomers<any>({ includeGroupOnly: true });

  const handleSave = async () => {
    if (!formData.customerName || !formData.taxId) {
      showAlert('กรุณาระบุชื่อลูกค้า และเลขประจำตัวผู้เสียภาษี', 'ข้อมูลไม่ครบ', 'error');
      return;
    }
    const taxProblem = taxIdProblem(convertThaiNumeralsToArabic(formData.taxId));
    if (taxProblem) { showAlert(taxProblem, 'ตรวจเลขผู้เสียภาษี', 'error'); return; }

    try {
      setIsSaving(true);
      // บันทึกผ่าน API: ตรวจเลขผู้เสียภาษี+สาขาซ้ำในเครือ แยกข้อมูลกลาง/ของบริษัท
      const res = await apiFetch('/api/master-data', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId: currentCompanyId, action: 'create', entity: 'customers', data: { ...Object.fromEntries(Object.entries(formData).map(([k, v]) => [k, typeof v === 'string' ? convertThaiNumeralsToArabic(v) : v])), name: convertThaiNumeralsToArabic(formData.customerName), address_detail: convertThaiNumeralsToArabic(formData.addressNo), address: convertThaiNumeralsToArabic(formatAddress(customerAddressParts(formData))), status: 'ACTIVE' } }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || 'ไม่สามารถบันทึกข้อมูลได้');
      
      showAlert('เพิ่มลูกค้าเข้าสู่ระบบเรียบร้อย', 'บันทึกข้อมูลสำเร็จ', 'info');
      router.push('/customers');
    } catch (error: any) {
      console.error(error);
      showAlert(error?.message || 'ไม่สามารถบันทึกข้อมูลได้', 'เกิดข้อผิดพลาด', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const headerContent = (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/[0.02] border border-white/5 p-4 sm:p-6 rounded-3xl backdrop-blur-xl">
      <div className="flex items-center gap-4">
        <PillButton variant="glass" onClick={() => router.back()} className="w-9 h-9 p-0 flex items-center justify-center">
          <ArrowLeft size={20} />
        </PillButton>
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-white uppercase tracking-tight">
              ทะเบียนลูกค้าใหม่
            </h1>
            <span className="px-3 py-1 rounded-full bg-nexus-teal/10 border border-nexus-teal/30 text-nexus-teal text-sm font-mono font-bold select-none cursor-default pointer-events-none">
              CRM-NEW
            </span>
          </div>
          <p className="text-sm text-white/60 font-medium mt-1">
            ลงทะเบียนข้อมูลลูกค้า นิติบุคคล/บุคคลธรรมดา ที่อยู่ และข้อมูลการติดต่อสำหรับเปิดบิล
          </p>
        </div>
      </div>
      
      <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end flex-wrap">
        <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={() => router.back()}>
          ยกเลิก
        </PillButton>
        <PillButton 
          variant="save"
          className="h-8 px-5 font-bold text-xs" 
          onClick={handleSave} 
          disabled={isSaving}
        >
          <Save size={14} className="mr-1.5" /> {isSaving ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
        </PillButton>
      </div>
    </div>
  );

  const leftContent = (
    <div className="space-y-6">
      <div className="bg-white/[0.02] border border-white/5 rounded-3xl p-6 shadow-2xl space-y-10">
        <div>
          <h3 className="text-[14px] font-semibold text-white/80 uppercase tracking-widest flex items-center gap-2 border-b border-white/5 pb-4 mb-6">
            <Building2 size={18} className="text-cyan-400" /> ข้อมูลนิติบุคคล
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <Field label="ชื่อลูกค้า/บริษัท *" required>
              <PillInput 
                value={formData.customerName}
                onChange={e => setFormData({...formData, customerName: e.target.value})}
                className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-bold"
                placeholder="ระบุชื่อบริษัท"
              />
              <SpellHint value={formData.customerName} onFix={(v) => setFormData({ ...formData, customerName: v })} />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="เลขประจำตัวผู้เสียภาษี *" required>
                <PillInput 
                  value={formData.taxId}
                  onChange={e => setFormData({...formData, taxId: e.target.value})}
                  maxLength={13}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-mono font-bold"
                  placeholder="13 หลัก"
                />
              </Field>
              <Field label="รหัสสาขา">
                <PillInput 
                  value={formData.branchCode}
                  onChange={e => setFormData({...formData, branchCode: e.target.value})}
                  maxLength={5}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-mono font-bold"
                  placeholder="00000"
                />
              </Field>
            </div>
          </div>
          <div className="mt-6">
            <TaxUnitPanel
              records={existingCustomers || []}
              taxId={convertThaiNumeralsToArabic(formData.taxId)}
              branchCode={formData.branchCode}
              unitName={formData.unitName}
              taxInvoiceName={formData.taxInvoiceName}
              baseName={formData.customerName}
              hrefOf={(id) => `/customers/${id}`}
              onChange={(v) => setFormData({ ...formData, ...v })}
            />
          </div>
        </div>

        <div>
          <h3 className="text-[14px] font-semibold text-white/80 uppercase tracking-widest flex items-center gap-2 border-b border-white/5 pb-4 mb-6">
            <Phone size={18} className="text-cyan-400" /> ข้อมูลการติดต่อ
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <Field label="เบอร์โทรศัพท์">
              <PillInput 
                value={formData.phoneNumber}
                onChange={e => setFormData({...formData, phoneNumber: e.target.value})}
                className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-mono font-bold"
                placeholder="02-XXX-XXXX"
              />
            </Field>
            <Field label="อีเมล">
              <PillInput 
                type="email"
                value={formData.email}
                onChange={e => setFormData({...formData, email: e.target.value})}
                className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-bold"
                placeholder="example@domain.com"
              />
            </Field>
          </div>
        </div>

        <div>
          <h3 className="text-[14px] font-semibold text-white/80 uppercase tracking-widest flex items-center gap-2 border-b border-white/5 pb-4 mb-6">
            <MapPin size={18} className="text-cyan-400" /> ข้อมูลที่อยู่
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            <Field label="บ้านเลขที่">
                <PillInput 
                  value={formData.addressNo}
                  onChange={e => setFormData({...formData, addressNo: e.target.value})}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-mono font-bold"
                  placeholder="99/9"
                />
              </Field>
              <Field label="อาคาร/หมู่บ้าน">
                <PillInput 
                  value={formData.building}
                  onChange={e => setFormData({...formData, building: e.target.value})}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-bold"
                />
              </Field>
              <Field label="ซอย">
                <PillInput 
                  value={formData.soi}
                  onChange={e => setFormData({...formData, soi: e.target.value})}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-bold"
                />
              </Field>
              <Field label="ถนน">
                <PillInput 
                  value={formData.road}
                  onChange={e => setFormData({...formData, road: e.target.value})}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-bold"
                />
              </Field>

              <Field label="ตำบล/แขวง">
                <ThaiAddressAutocomplete
                  value={formData.subDistrict}
                  onChange={e => setFormData({...formData, subDistrict: e.target.value})}
                  onSelect={(a) => setFormData({ ...formData, ...a })}
                  placeholder="พิมพ์ชื่อตำบล/แขวง แล้วเลือก"
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-bold"
                />
              </Field>
              <Field label="อำเภอ/เขต">
                <PillInput 
                  value={formData.district}
                  onChange={e => setFormData({...formData, district: e.target.value})}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-bold"
                />
              </Field>
              <Field label="จังหวัด">
                <PillInput 
                  value={formData.province}
                  onChange={e => setFormData({...formData, province: e.target.value})}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-bold"
                />
              </Field>
              <Field label="รหัสไปรษณีย์">
                <PillInput 
                  value={formData.zipCode}
                  onChange={e => setFormData({...formData, zipCode: e.target.value})}
                  className="w-full h-9 px-6 rounded-full bg-white/[0.02] font-mono font-bold"
                  placeholder="10000"
                />
              </Field>
          </div>
        </div>
      </div>
    </div>
  );

  const rightSidebar = (
    <div className="bg-white/[0.02] border border-white/5 rounded-3xl p-5 shadow-2xl space-y-6 sticky top-0">
      <div className="space-y-1 border-b border-white/5 pb-4">
        <h5 className="text-[12px] font-semibold text-white/80 uppercase tracking-widest flex items-center gap-2">
          สรุปข้อมูลลูกค้า
        </h5>
      </div>
      <div className="space-y-4">
         <div className="flex justify-between items-center pb-2 border-b border-white/5">
            <span className="text-[11px] text-white/60">ชื่อลูกค้า:</span>
            <span className="text-[12px] font-bold text-white/80 truncate max-w-[120px]">{formData.customerName || "-"}</span>
         </div>
         <div className="flex justify-between items-center pb-2 border-b border-white/5">
            <span className="text-[11px] text-white/60">Tax ID:</span>
            <span className="text-[12px] font-mono font-bold text-white/80">{formData.taxId || "-"}</span>
         </div>
      </div>
      <div className="space-y-4 pt-2">
        <PillButton 
          className="w-full h-9 rounded-full font-black uppercase tracking-widest shadow-[0_0_12px_rgba(6,182,212,0.15)] bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 text-[12px]" 
          onClick={handleSave}
          disabled={isSaving}
        >
          <Save size={16} className="mr-2" />
          {isSaving ? 'กำลังบันทึก...' : 'บันทึกข้อมูลลูกค้า'}
        </PillButton>
      </div>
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
