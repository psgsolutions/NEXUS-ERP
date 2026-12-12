'use client';

import { useSystemDialog } from "@/context/DialogContext";
import React, { useState, useEffect } from 'react';
import { useRealtimeCollection } from '@/hooks/useRealtimeCollection';
import { DocumentPageHeader, FormCard, FormField, PillInput, PillButton, PillTextarea } from '@/components/ui/Base';
import { Save, HardHat, FileText } from 'lucide-react';
import { db } from '@/lib/firebase-client';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from "@/lib/api-client";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { SmartSelect } from "@/components/ui/SmartComponents";

export default function CreatePayoutPage() {
  const { showAlert } = useSystemDialog();
  const { user, companyId } = useAuth();
  const currentCompanyId = companyId || "";

  const { data: salesOrders } = useRealtimeCollection(currentCompanyId ? `companies/${currentCompanyId}/sales_orders` : '');
  
  const [formData, setFormData] = useState({
    soId: '',
    soCode: '',
    subcontractorName: '',
    subcontractorTaxId: '',
    remarks: ''
  });

  const [laborItems, setLaborItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const handleSoChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedSoId = e.target.value;
    const so = salesOrders.find(s => s.id === selectedSoId);
    
    if (so) {
      setFormData(prev => ({
        ...prev,
        soId: so.id,
        soCode: so.soCode
      }));

      // Pull only labor items
      if (so.items && Array.isArray(so.items)) {
        const labor = so.items.filter((i: any) => i.isLabor === true || i.subjectToWHT === true);
        setLaborItems(labor.map((i: any) => ({
          ...i,
          payoutAmount: i.total // default payout is the total billed, can be adjusted in real system
        })));
      }
    } else {
      setFormData(prev => ({ ...prev, soId: '', soCode: '' }));
      setLaborItems([]);
    }
  };

  const subTotal = laborItems.reduce((sum, item) => sum + (item.payoutAmount || 0), 0);
  const whtAmount = subTotal * 0.03;
  const netTotal = subTotal - whtAmount;

  const handleSave = async () => {
    if (!formData.soId || !formData.subcontractorName || laborItems.length === 0) {
      showAlert("กรุณาเลือกอ้างอิง SO, ระบุชื่อซับคอนแทรคเตอร์ และต้องมีรายการค่าแรงอย่างน้อย 1 รายการ", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    
    try {
      setLoading(true);
      // ตั้งเบิกค่าแรงช่างเป็นรายการค่าใช้จ่ายของบริษัท (เลข EXP ไม่ข้าม) แล้วจ่ายจริงที่ การเงิน › จ่ายชำระ (หัก ณ ที่จ่าย 3% และบันทึกบัญชีตอนจ่าย)
      const res = await apiFetch("/api/finance/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: currentCompanyId, action: "subcontract", soId: formData.soId, soCode: formData.soCode, subcontractorName: formData.subcontractorName, subcontractorTaxId: formData.subcontractorTaxId, remarks: formData.remarks, items: laborItems.map((it: any) => ({ description: it.description || it.name || it.taskName || "ค่าแรง", payoutAmount: it.payoutAmount })) }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      showAlert(`ตั้งเบิกค่าแรงช่างสำเร็จ: ${data.expenseId} — จ่ายเงินได้ที่ การเงิน › จ่ายชำระ`);
      // Reset form
      setLaborItems([]);
      setFormData({ soId: '', soCode: '', subcontractorName: '', subcontractorTaxId: '', remarks: '' });
    } catch (err) {
      console.error(err);
      showAlert("เกิดข้อผิดพลาดในการบันทึก", "เกิดข้อผิดพลาด", "error");
    } finally {
      setLoading(false);
    }
  };

  const headerContent = (
    <DocumentPageHeader
      title={
        <span className="inline-flex items-center gap-2">
          <HardHat className="text-nexus-teal" size={22} /> ตัดจ่ายค่าแรงช่าง
        </span>
      }
      docNumber="ใบเบิกค่าแรงใหม่"
      subtitle="บันทึกใบเบิกจ่ายและตัดจ่ายค่าแรงผู้รับเหมาตามงวดงานโครงการ"
      onBack={() => window.history.back()}
      actions={
        <>
          <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={() => window.history.back()}>
            ยกเลิก
          </PillButton>
          <PillButton variant="confirm" className="h-8 px-5 font-bold text-xs" onClick={handleSave} disabled={loading}>
            <Save size={14} className="mr-1.5" /> {loading ? 'กำลังบันทึก...' : 'บันทึกใบเบิกจ่าย'}
          </PillButton>
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormCard title="อ้างอิงเอกสาร" icon={<FileText size={15} />}>
          <FormField label="อ้างอิงใบสั่งขาย" required>
            <SmartSelect allowCustom={false} inputClassName="h-9" value={formData.soId} onChange={(v) => handleSoChange({ target: { value: v } } as React.ChangeEvent<HTMLSelectElement>)} placeholder="พิมพ์เลขใบสั่งขายหรือชื่อลูกค้า" options={salesOrders.map((so) => ({ value: so.id, label: `${so.soCode} : ${so.customerName}` }))} />
          </FormField>
        </FormCard>

        <FormCard title="ผู้รับเงิน" icon={<HardHat size={15} />} accent="blue">
          <FormField label="ชื่อช่างซับคอนแทรค" required>
            <PillInput
              type="text"
              value={formData.subcontractorName}
              onChange={e => setFormData({...formData, subcontractorName: e.target.value})}
              placeholder="ระบุชื่อผู้รับเงิน"
              className="w-full h-9"
            />
          </FormField>

          <FormField label="เลขประจำตัวผู้เสียภาษี">
            <PillInput
              type="text"
              value={formData.subcontractorTaxId}
              onChange={e => setFormData({...formData, subcontractorTaxId: e.target.value})}
              className="w-full h-9 font-mono text-right tracking-widest"
              maxLength={13}
              placeholder="เลขบัตร ปชช. 13 หลัก"
            />
          </FormField>
        </FormCard>
      </div>

      {/* Line Items */}
      <FormCard
        title="รายการค่าแรงที่ดึงมา"
        cleanForm={false}
        headerRight={<span className="text-[11px] text-white/40">ระบบดึงเฉพาะรายการสินค้าที่ตั้งค่าเป็น &ldquo;ค่าแรง&rdquo; จากใบสั่งขายเท่านั้น</span>}
      >
        <div className="border border-white/10 rounded-2xl overflow-hidden bg-white/[0.02] flex flex-col">
          <div className="flex gap-2 px-4 py-3 bg-white/[0.05] border-b border-white/10 text-[11px] font-semibold text-white/60">
            <div className="w-8 text-center">ลำดับ</div>
            <div className="flex-1">รายการ</div>
            <div className="w-24 text-right">จำนวน</div>
            <div className="w-32 text-right">ยอดเงิน</div>
          </div>

          <div className="flex flex-col divide-y divide-white/5">
            {laborItems.length === 0 ? (
              <div className="py-14 text-center flex flex-col items-center justify-center gap-2">
                 <HardHat size={32} className="text-white/10" />
                 <span className="text-white/40 text-sm font-bold">ไม่พบข้อมูลค่าแรงในระบบ</span>
              </div>
            ) : (
              laborItems.map((item, index) => (
                <div key={item.id} className="flex gap-2 px-4 py-2 items-center hover:bg-white/[0.02] transition-colors min-h-[40px]">
                  <div className="w-8 text-center text-xs font-mono text-white/40">{index + 1}</div>
                  <div className="flex-1 text-[12px] font-bold text-white">{item.name}</div>
                  <div className="w-24 text-right text-[12px] text-white/60 font-mono">{item.qty} <span className="font-sans">{item.unit}</span></div>
                  <div className="w-32 text-right font-mono text-[12px] text-cyan-400 font-bold">{item.payoutAmount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <FormCard title="สรุปยอดจ่าย" icon={<FileText size={15} />} className="sticky top-0 space-y-4">
      <div className="space-y-3 bg-white/[0.03] p-4 rounded-2xl border border-white/5">
        <div className="flex justify-between items-center text-white/60 pb-2.5 border-b border-white/5">
          <span className="text-[12px] font-semibold">รวมยอดค่าแรง</span>
          <span className="font-mono text-[14px] font-bold text-white">{subTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
        </div>

        <div className="flex justify-between items-center text-red-400">
          <span className="text-[12px] font-semibold flex flex-col gap-0.5">
            ภาษีหัก ณ ที่จ่าย
            <span className="text-[11px] font-mono text-red-400/60 leading-none">3.00%</span>
          </span>
          <span className="font-mono text-[14px] font-bold">-{whtAmount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
        </div>
      </div>

      <div className="pt-3 border-t border-white/5 text-right">
        <div className="text-[11px] font-semibold text-white/45 mb-1">ยอดจ่ายสุทธิ</div>
        <div className="text-2xl font-mono text-cyan-400 font-black tracking-tight">{netTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</div>
      </div>

      <div className="pt-3 border-t border-white/5">
        <FormField label="หมายเหตุ">
          <FieldHistory k="payout.remarks" value={formData.remarks} onPick={(v) => setFormData({ ...formData, remarks: v })}>
            <PillTextarea
              value={formData.remarks}
              onChange={e => setFormData({...formData, remarks: e.target.value})}
              className="h-24 p-3 rounded-2xl text-[12px] resize-none"
              placeholder="หมายเหตุการจ่ายเงิน..."
            />
          </FieldHistory>
        </FormField>
      </div>

      <PillButton
        variant="confirm"
        className="w-full h-9 text-xs font-bold"
        onClick={handleSave}
        disabled={loading}
      >
        <Save size={15} className="mr-1.5" /> {loading ? 'กำลังบันทึก...' : 'บันทึกใบเบิกจ่าย'}
      </PillButton>
    </FormCard>
  );

  return (
    <NexusPageLayout
      header={headerContent}
      leftContent={leftContent}
      rightSidebar={rightSidebar}
    />
  );
}
