"use client";

import React, { useState } from 'react';
import { DocumentPageHeader, FormCard, FormField, PillInput, PillButton } from '@/components/ui/Base';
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
import { emailProblem, phoneProblem } from '@/lib/contact-check';
import { useInlineValidation } from '@/hooks/useMicroInteractions';
import { FieldState } from '@/components/ui/MicroInteractions';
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
  const taxIdVal = useInlineValidation(convertThaiNumeralsToArabic(formData.taxId), taxIdProblem);
  const phoneVal = useInlineValidation(formData.phoneNumber, phoneProblem);
  const emailVal = useInlineValidation(formData.email, emailProblem);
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
    <DocumentPageHeader
      title="ทะเบียนลูกค้าใหม่"
      docNumber="CRM-NEW"
      subtitle="ลงทะเบียนข้อมูลลูกค้า นิติบุคคล/บุคคลธรรมดา ที่อยู่ และข้อมูลการติดต่อสำหรับเปิดบิล"
      onBack={() => router.back()}
      actions={
        <>
          <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={() => router.back()}>
            ยกเลิก
          </PillButton>
          <PillButton
            variant="save"
            state={isSaving ? "pending" : "idle"}
            className="h-8 px-5 font-bold text-xs"
            onClick={handleSave}
            disabled={isSaving}
          >
            <Save size={14} className="mr-1.5" /> บันทึกข้อมูล
          </PillButton>
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <FormCard
          title="ข้อมูลนิติบุคคล"
          icon={<Building2 size={16} className="text-nexus-teal" />}
          accent="teal"
        >
          <div className="grid grid-cols-12 gap-x-2.5 gap-y-3">
            <FormField label="ชื่อลูกค้า / บริษัท" required className="col-span-12">
              <PillInput
                value={formData.customerName}
                onChange={e => setFormData({...formData, customerName: e.target.value})}
                className="w-full h-8"
                placeholder="ระบุชื่อบริษัท"
              />
              <SpellHint value={formData.customerName} onFix={(v) => setFormData({ ...formData, customerName: v })} />
            </FormField>
            <FormField label="เลขประจำตัวผู้เสียภาษี" required error={taxIdVal.message || undefined} className="col-span-8">
              <FieldState state={taxIdVal.state} showMessage={false}>
                <PillInput
                  value={formData.taxId}
                  onChange={e => setFormData({...formData, taxId: e.target.value})}
                  onBlur={taxIdVal.onBlur}
                  maxLength={13}
                  className="w-full h-8 font-mono"
                  placeholder="13 หลัก"
                />
              </FieldState>
            </FormField>
            <FormField label="รหัสสาขา" className="col-span-4">
              <PillInput
                value={formData.branchCode}
                onChange={e => setFormData({...formData, branchCode: e.target.value})}
                maxLength={5}
                className="w-full h-8 font-mono"
                placeholder="00000"
              />
            </FormField>
          </div>
          <div className="pt-1">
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
        </FormCard>

        <FormCard
          title="ข้อมูลการติดต่อ"
          icon={<Phone size={16} className="text-nexus-blue" />}
          accent="blue"
        >
          <div className="space-y-3">
            <FormField label="เบอร์โทรศัพท์" error={phoneVal.message || undefined}>
              <FieldState state={phoneVal.state} showMessage={false}>
                <PillInput
                  value={formData.phoneNumber}
                  onChange={e => setFormData({...formData, phoneNumber: e.target.value})}
                  onBlur={phoneVal.onBlur}
                  className="w-full h-8 font-mono"
                  placeholder="02-XXX-XXXX"
                />
              </FieldState>
            </FormField>
            <FormField label="อีเมล" error={emailVal.message || undefined}>
              <FieldState state={emailVal.state} showMessage={false}>
                <PillInput
                  type="email"
                  value={formData.email}
                  onChange={e => setFormData({...formData, email: e.target.value})}
                  onBlur={emailVal.onBlur}
                  className="w-full h-8"
                  placeholder="example@domain.com"
                />
              </FieldState>
            </FormField>
          </div>
        </FormCard>
      </div>

      <FormCard
        title="ข้อมูลที่อยู่"
        icon={<MapPin size={16} className="text-purple-400" />}
        accent="purple"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <FormField label="บ้านเลขที่">
            <PillInput
              value={formData.addressNo}
              onChange={e => setFormData({...formData, addressNo: e.target.value})}
              className="w-full h-8 font-mono"
              placeholder="99/9"
            />
          </FormField>
          <FormField label="อาคาร/หมู่บ้าน">
            <PillInput
              value={formData.building}
              onChange={e => setFormData({...formData, building: e.target.value})}
              className="w-full h-8"
            />
          </FormField>
          <FormField label="ซอย">
            <PillInput
              value={formData.soi}
              onChange={e => setFormData({...formData, soi: e.target.value})}
              className="w-full h-8"
            />
          </FormField>
          <FormField label="ถนน">
            <PillInput
              value={formData.road}
              onChange={e => setFormData({...formData, road: e.target.value})}
              className="w-full h-8"
            />
          </FormField>

          <FormField label="ตำบล/แขวง">
            <ThaiAddressAutocomplete
              value={formData.subDistrict}
              onChange={e => setFormData({...formData, subDistrict: e.target.value})}
              onSelect={(a) => setFormData({ ...formData, ...a })}
              placeholder="พิมพ์ชื่อตำบล/แขวง แล้วเลือก"
              className="w-full h-8"
            />
          </FormField>
          <FormField label="อำเภอ/เขต">
            <PillInput
              value={formData.district}
              onChange={e => setFormData({...formData, district: e.target.value})}
              className="w-full h-8"
            />
          </FormField>
          <FormField label="จังหวัด">
            <PillInput
              value={formData.province}
              onChange={e => setFormData({...formData, province: e.target.value})}
              className="w-full h-8"
            />
          </FormField>
          <FormField label="รหัสไปรษณีย์">
            <PillInput
              value={formData.zipCode}
              onChange={e => setFormData({...formData, zipCode: e.target.value})}
              className="w-full h-8 font-mono"
              placeholder="10000"
            />
          </FormField>
        </div>
      </FormCard>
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
          state={isSaving ? "pending" : "idle"}
          className="w-full h-9 rounded-full font-black uppercase tracking-widest shadow-[0_0_12px_rgba(6,182,212,0.15)] bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 text-[12px]" 
          onClick={handleSave}
          disabled={isSaving}
        >
          <Save size={16} className="mr-2" />
          บันทึกข้อมูลลูกค้า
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
