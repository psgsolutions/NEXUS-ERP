'use client';

import { useSystemDialog } from "@/context/DialogContext";
import React, { useMemo, useState } from 'react';
import { useRealtimeCollection } from '@/hooks/useRealtimeCollection';
import { DocumentPageHeader, FormCard, FormField, PillInput, PillButton, PillSelect, PillTextarea } from '@/components/ui/Base';
import { DocumentItemsTable } from '@/components/commerce/DocumentItemsTable';
import { DocumentItem } from '@/types/shared';
import { Save, Wrench, FileText, UserCircle } from 'lucide-react';
import { db } from '@/lib/firebase-client';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from "@/lib/api-client";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";
import { useRouter } from "next/navigation";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { SmartSelect } from "@/components/ui/SmartComponents";

export default function CreateWorkOrderPage() {
  const { showAlert } = useSystemDialog();
  const router = useRouter();
  const { user, companyId } = useAuth();

  // ใบสั่งขายของบริษัท (ไม่รวมใบตัวอย่าง/ยกเลิก)
  const { data: allSalesOrders } = useRealtimeCollection<any>(companyId ? `companies/${companyId}/sales_orders` : '');
  const salesOrders = useMemo(
    () => allSalesOrders
      .filter((so: any) => !so.isSample && String(so.status || '').toUpperCase() !== 'CANCELLED')
      .map((so: any) => ({ ...so, soCode: so.soCode || so.documentNo || so.soId || so.id })),
    [allSalesOrders]
  );

  // ผู้ใช้ของบริษัทที่มอบหมายงานได้ (ช่างเทคนิคขึ้นก่อน)
  const { data: companyUsers } = useRealtimeCollection<any>('users');
  const assignees = useMemo(
    () => companyUsers
      .filter((u: any) => !u.status || String(u.status).toUpperCase() === 'ACTIVE')
      .map((u: any) => ({ uid: u.id, name: u.name || u.displayName || u.email, role: String(u.role || '').toUpperCase() }))
      .sort((a, b) => Number(b.role === 'TECHNICIAN') - Number(a.role === 'TECHNICIAN') || a.name.localeCompare(b.name, 'th')),
    [companyUsers]
  );

  const [formData, setFormData] = useState({
    soId: '',
    soCode: '',
    customerId: '',
    customerName: '',
    projectId: '',
    technicianUid: '',
    technicianName: '',
    scheduleDate: '',
    remarks: ''
  });

  const [items, setItems] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(false);

  // When SO changes, auto-pull its items
  const handleSoChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedSoId = e.target.value;
    const so = salesOrders.find(s => s.id === selectedSoId);
    
    if (so) {
      setFormData(prev => ({
        ...prev,
        soId: so.id,
        soCode: so.soCode,
        customerId: so.customerId || '',
        customerName: so.customerName || '',
        projectId: so.projectId || ''
      }));

      // Pull items from SO
      if (so.items && Array.isArray(so.items)) {
        const newItems: DocumentItem[] = so.items.map((i: any) => ({
          ...i,
          id: Date.now().toString() + Math.random().toString(36).substr(2, 5) // ensure unique fresh ids
        }));
        setItems(newItems);
      }
    } else {
      setFormData(prev => ({
        ...prev,
        soId: '',
        soCode: '',
        customerId: '',
        customerName: '',
        projectId: ''
      }));
      setItems([]);
    }
  };

  const handleSave = async () => {
    if (!companyId) return;
    if (!formData.soId || !formData.technicianUid || items.length === 0) {
      showAlert("กรุณาเลือกอ้างอิง SO, เลือกช่างผู้รับผิดชอบ และต้องมีรายการอย่างน้อย 1 รายการ", "ข้อมูลไม่ครบ", "warning");
      return;
    }

    try {
      setLoading(true);
      const res = await apiFetch("/api/service/work-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, soId: formData.soId, technicianUid: formData.technicianUid, scheduleDate: formData.scheduleDate, remarks: formData.remarks, items }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      const woCode = data.woCode;
      showAlert(`สร้างใบสั่งงานสำเร็จ: ${woCode}`);
      setItems([]);
      setFormData({ soId: '', soCode: '', customerId: '', customerName: '', projectId: '', technicianUid: '', technicianName: '', scheduleDate: '', remarks: '' });
    } catch (err) {
      console.error(err);
      showAlert("เกิดข้อผิดพลาดในการบันทึกใบสั่งงาน", "เกิดข้อผิดพลาด", "error");
    } finally {
      setLoading(false);
    }
  };

  const headerContent = (
    <DocumentPageHeader
      title={
        <span className="inline-flex items-center gap-2">
          <Wrench className="text-nexus-teal" size={22} /> สร้างใบสั่งงานช่าง
        </span>
      }
      docNumber="ใบสั่งงานใหม่"
      subtitle="เปิดใบสั่งงานบริการ มอบหมายงานช่าง และติดตามการปฏิบัติงานหน้างาน"
      actions={
        <>
          <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={() => router.back()}>
            ยกเลิก
          </PillButton>
          <PillButton variant="confirm" onClick={handleSave} disabled={loading} className="h-8 px-5 font-bold text-xs">
            <Save size={14} className="mr-1.5" /> {loading ? 'กำลังบันทึก...' : 'สร้างใบสั่งงาน'}
          </PillButton>
        </>
      }
    />
  );

  const leftContent = (
    <div className="flex flex-col gap-4 pr-2 pb-10">
      {/* Header Form */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormCard title="อ้างอิงเอกสาร" icon={<FileText size={15} />}>
          <FormField label="อ้างอิงใบสั่งขาย" required>
            <SmartSelect allowCustom={false} inputClassName="h-9" value={formData.soId} onChange={(v) => handleSoChange({ target: { value: v } } as React.ChangeEvent<HTMLSelectElement>)} placeholder="พิมพ์เลขใบสั่งขายหรือชื่อลูกค้า" options={salesOrders.map((so: any) => ({ value: so.id, label: `${so.soCode} : ${so.customerName}` }))} />
          </FormField>

          <FormField label="ลูกค้า">
            <PillInput
              type="text"
              value={formData.customerName}
              disabled
              className="h-9 w-full"
              placeholder="ดึงจากใบสั่งขายอัตโนมัติ"
            />
          </FormField>
        </FormCard>

        <FormCard title="มอบหมายงาน" icon={<Wrench size={15} />} accent="blue">
          <FormField label="ทีมช่างรับผิดชอบ" required>
            <PillSelect
              value={formData.technicianUid}
              onChange={e => {
                const a = assignees.find(x => x.uid === e.target.value);
                setFormData({ ...formData, technicianUid: a?.uid || '', technicianName: a?.name || '' });
              }}
              className="h-9 text-[12px] w-full"
            >
              <option value="">-- เลือกผู้รับผิดชอบ --</option>
              {assignees.map(a => (
                <option key={a.uid} value={a.uid}>
                  {a.name}{a.role === 'TECHNICIAN' ? ' (ช่างเทคนิค)' : ''}
                </option>
              ))}
            </PillSelect>
          </FormField>

          <FormField label="กำหนดการเข้างาน">
            <PillInput
              type="date"
              value={formData.scheduleDate}
              onChange={e => setFormData({...formData, scheduleDate: e.target.value})}
              className="h-9 w-full"
            />
          </FormField>
        </FormCard>
      </div>

      {/* Line Items */}
      <FormCard
        title="รายการสินค้าและค่าแรง"
        cleanForm={false}
        headerRight={<span className="text-[11px] text-white/40">ดึงรายการจากใบสั่งขายโดยอัตโนมัติ สามารถลบรายการที่ไม่เกี่ยวข้องออกได้</span>}
      >
        <DocumentItemsTable items={items} onChange={setItems} />
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <div className="space-y-4 h-fit pb-10">
      <FormCard title="สถานะการจ่ายงาน" icon={<UserCircle size={15} />}>
        <div className="space-y-2.5">
          <div className="flex flex-col gap-1 p-3 bg-white/[0.02] border border-white/5 rounded-xl">
            <span className="text-[11px] font-semibold text-white/40">สถานะปัจจุบัน</span>
            <span className="text-[12px] font-bold text-warning">รอสั่งงาน (ฉบับร่าง)</span>
          </div>

          <div className="flex flex-col gap-1 p-3 bg-white/[0.02] border border-white/5 rounded-xl">
            <span className="text-[11px] font-semibold text-white/40">จำนวนรายการที่ต้องทำ</span>
            <span className="text-xl font-mono text-white font-bold">{items.length} <span className="text-[11px] font-normal font-sans">รายการ</span></span>
          </div>
        </div>

        <div className="pt-3 border-t border-white/5">
          <FormField label="หมายเหตุถึงทีมช่าง">
            <FieldHistory k="wo.remarks" value={formData.remarks} onPick={(v) => setFormData({ ...formData, remarks: v })}>
              <PillTextarea
                value={formData.remarks}
                onChange={e => setFormData({...formData, remarks: e.target.value})}
                className="h-24 p-3 rounded-2xl text-[12px] resize-none"
                placeholder="ข้อควรระวัง หรือ รายละเอียดเพิ่มเติมสำหรับหน้างาน..."
              />
            </FieldHistory>
          </FormField>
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
