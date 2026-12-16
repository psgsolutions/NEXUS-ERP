'use client';

import { useSystemDialog } from "@/context/DialogContext";
import React, { useMemo, useState } from 'react';
import { useRealtimeCollection } from '@/hooks/useRealtimeCollection';
import { DocumentPageHeader, FormCard, FormField, PillInput, PillButton, PillTextarea } from '@/components/ui/Base';
import { Save, HardHat, FileText } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from "@/lib/api-client";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { canViewCost } from "@/lib/permissions";
import { SUBCONTRACT_WHT_RATE, isPayoutOrder, payoutLinesOf, payoutOrderNo, payoutSummary, type PayoutLine } from "@/lib/subcontract-payout";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { SmartSelect } from "@/components/ui/SmartComponents";

export default function CreatePayoutPage() {
  const { showAlert } = useSystemDialog();
  const { companyId, roles } = useAuth();
  const currentCompanyId = companyId || "";

  const { data: salesOrders } = useRealtimeCollection(currentCompanyId ? `companies/${currentCompanyId}/sales_orders` : '');
  
  const orders = useMemo(() => salesOrders.filter(isPayoutOrder), [salesOrders]);

  const [formData, setFormData] = useState({
    soId: '',
    soCode: '',
    subcontractorName: '',
    subcontractorTaxId: '',
    remarks: ''
  });

  const [laborItems, setLaborItems] = useState<PayoutLine[]>([]);
  const [loading, setLoading] = useState(false);

  const handleSoChange = (soId: string) => {
    const so = orders.find((s: any) => s.id === soId);
    setFormData((prev) => ({ ...prev, soId: so ? so.id : "", soCode: so ? payoutOrderNo(so) : "" }));
    setLaborItems(so ? payoutLinesOf(so, canViewCost(roles)) : []);
  };

  const { subTotal, whtAmount, net: netTotal } = payoutSummary(laborItems);

  const handleSave = async () => {
    if (!formData.soId || !formData.subcontractorName || subTotal <= 0) {
      showAlert("กรุณาเลือกอ้างอิง SO, ระบุชื่อซับคอนแทรคเตอร์ และใส่ยอดจ่ายอย่างน้อย 1 รายการ", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    
    try {
      setLoading(true);
      // ตั้งเบิกค่าแรงช่างเป็นรายการค่าใช้จ่ายของบริษัท (เลข EXP ไม่ข้าม) แล้วจ่ายจริงที่ การเงิน › จ่ายชำระ (หัก ณ ที่จ่าย 3% และบันทึกบัญชีตอนจ่าย)
      const res = await apiFetch("/api/finance/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: currentCompanyId, action: "subcontract", soId: formData.soId, soCode: formData.soCode, subcontractorName: formData.subcontractorName, subcontractorTaxId: formData.subcontractorTaxId, remarks: formData.remarks, items: laborItems.filter((it) => it.payoutAmount > 0).map((it) => ({ description: it.name, payoutAmount: it.payoutAmount })) }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      showAlert(`ตั้งเบิกค่าแรงช่างสำเร็จ: ${data.expenseId} — จ่ายเงินได้ที่ การเงิน › จ่ายชำระ`);
      // Reset form
      setLaborItems([]);
      setFormData({ soId: '', soCode: '', subcontractorName: '', subcontractorTaxId: '', remarks: '' });
    } catch (err: any) {
      console.error(err);
      showAlert(err?.message || "เกิดข้อผิดพลาดในการบันทึก", "เกิดข้อผิดพลาด", "error");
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
          <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/60" onClick={() => window.history.back()}>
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
            <SmartSelect allowCustom={false} inputClassName="h-9" value={formData.soId} onChange={handleSoChange} placeholder="พิมพ์เลขใบสั่งขายหรือชื่อลูกค้า" options={orders.map((so: any) => ({ value: so.id, label: `${payoutOrderNo(so)} : ${so.customerName || "-"}` }))} />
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
        headerRight={
          laborItems.length > 0 ? (
            <span className="text-[11px] font-mono text-white/50 whitespace-nowrap">
              {laborItems.length} รายการ
            </span>
          ) : undefined
        }
      >
        <p className="text-[12px] text-white/55 leading-snug">
          ดึงรายการค่าแรงและงานบริการจากใบสั่งขาย · ใส่ยอดที่ตกลงจ่ายช่าง รายการที่เป็น 0 ไม่ถูกตั้งเบิก
        </p>

        <div className="border border-white/10 rounded-2xl overflow-hidden bg-white/[0.02] flex flex-col">
          <div className="flex gap-2 px-4 py-3 bg-white/[0.05] border-b border-white/10 text-[11px] font-semibold text-white/60">
            <div className="w-10 shrink-0 text-center">ลำดับ</div>
            <div className="flex-1 min-w-0">รายการ</div>
            <div className="w-24 shrink-0 text-right">จำนวน</div>
            <div className="w-36 shrink-0 text-right pr-3">ยอดจ่าย</div>
          </div>

          <div className="flex flex-col divide-y divide-white/5">
            {laborItems.length === 0 ? (
              <div className="py-12 px-4 text-center flex flex-col items-center justify-center gap-1.5">
                <HardHat size={32} className={formData.soId ? "text-warning" : "text-white/25"} />
                <span className={formData.soId ? "text-white/80 text-sm font-bold" : "text-white/60 text-sm font-bold"}>
                  {formData.soId ? "ใบสั่งขายนี้ไม่มีรายการค่าแรงหรืองานบริการ" : "เลือกใบสั่งขายเพื่อดึงรายการ"}
                </span>
                <span className="text-xs text-white/45 max-w-md">
                  {formData.soId
                    ? "เลือกใบสั่งขายอื่นที่มีรายการค่าแรงหรืองานบริการเพื่อตั้งเบิก"
                    : "ระบบจะดึงรายการค่าแรงและงานบริการจากใบสั่งขายที่เลือกมาให้กรอกยอดจ่าย"}
                </span>
              </div>
            ) : (
              laborItems.map((item, index) => (
                <div key={item.key} className="flex gap-2 px-4 py-2 items-center hover:bg-white/[0.02] transition-colors min-h-[40px]">
                  <div className="w-10 shrink-0 text-center text-xs font-mono text-white/40">{index + 1}</div>
                  <div className="flex-1 min-w-0 truncate text-[12px] font-bold text-white" title={item.name}>{item.name}</div>
                  <div className="w-24 shrink-0 text-right truncate text-[12px] text-white/60 font-mono tabular-nums" title={`${item.qty} ${item.unit}`.trim()}>
                    {item.qty} <span className="font-sans">{item.unit}</span>
                  </div>
                  <div className="w-36 shrink-0">
                    <PillInput
                      type="number"
                      min={0}
                      step="any"
                      value={item.payoutAmount || ""}
                      placeholder="0.00"
                      aria-label={`ยอดจ่าย ${item.name}`}
                      onChange={(e) => setLaborItems((cur) => cur.map((x) => (x.key === item.key ? { ...x, payoutAmount: Math.max(0, Number(e.target.value) || 0) } : x)))}
                      className="w-full h-8 px-3 text-right font-mono tabular-nums text-[12px] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  </div>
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

        <div className="flex justify-between items-center text-danger">
          <span className="text-[12px] font-semibold flex flex-col gap-0.5">
            ภาษีหัก ณ ที่จ่าย
            <span className="text-[11px] font-mono text-danger/80 leading-none">{SUBCONTRACT_WHT_RATE}%</span>
          </span>
          <span className="font-mono text-[14px] font-bold">-{whtAmount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
        </div>
      </div>

      <div className="pt-3 border-t border-white/5 text-right">
        <div className="text-[11px] font-semibold text-white/45 mb-1">ยอดจ่ายสุทธิ</div>
        <div className="text-2xl font-mono text-nexus-teal font-black tracking-tight">{netTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</div>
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
