"use client";

import { useToday } from "@/hooks/useToday";
import React, { useState, useEffect } from "react";
import { FileText, CheckCircle2, RefreshCw, CalendarDays, Receipt } from "lucide-react";
import { FormCard, FormField, ReadonlyFieldValue, Modal, PillButton, PillInput, CreatableCombobox, NexusDatePicker } from "@/components/ui/Base";
import { useSystemDialog } from "@/context/DialogContext";
import { cn } from "@/lib/utils";

interface CNDNModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave?: (data: any) => void;
  initialData?: any;
}

export function CNDNModal({ isOpen, onClose, onSave, initialData }: CNDNModalProps) {
  const { showAlert } = useSystemDialog();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const today = useToday();
  const [form, setForm] = useState<any>({
    id: "",
    customerId: "",
    type: "CN",
    issueDate: today,
    refInvoiceId: "",
    totalAmount: 0,
    status: "pending",
    reason: ""
  });

  useEffect(() => {
    if (isOpen && initialData) {
      setForm(initialData);
    }
  }, [isOpen, initialData]);

  const handleCommit = async () => {
    if (!onSave) return onClose();
    setIsSubmitting(true);
    try {
      await onSave(form);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="ใบลดหนี้ / เพิ่มหนี้">
      <div className="flex flex-col h-full bg-surface-0">
        <div className="flex-1 p-6 space-y-6 overflow-y-auto custom-scrollbar">
          <div className="flex items-center gap-4 border-b border-white/5 pb-4">
            <div className="p-3 bg-nexus-blue/10 rounded-2xl text-nexus-blue border border-nexus-blue/20">
              <Receipt size={24} />
            </div>
            <div>
              <h2 className="text-xl font-black text-white">ใบลดหนี้ / เพิ่มหนี้</h2>
              <p className="text-[11px] text-white/40 uppercase tracking-widest mt-1">Credit Note / Debit Note</p>
            </div>
          </div>

          <FormCard title="ข้อมูลใบลดหนี้ / เพิ่มหนี้" icon={<Receipt size={16} className="text-nexus-blue" />} accent="blue">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="ประเภท">
                <CreatableCombobox
                  value={form.type}
                  onChange={(val) => setForm({...form, type: val as "CN" | "DN"})}
                  options={[
                    { value: "CN", label: "ใบลดหนี้" },
                    { value: "DN", label: "ใบเพิ่มหนี้" }
                  ]}
                  allowCustom={false}
                />
              </FormField>
              <FormField label="เลขที่เอกสาร">
                <ReadonlyFieldValue mono tone="teal">{form.id || "-"}</ReadonlyFieldValue>
              </FormField>
              <FormField label="รหัสลูกค้า">
                <ReadonlyFieldValue mono>{form.customerId || "-"}</ReadonlyFieldValue>
              </FormField>
              <FormField label="อ้างอิงใบแจ้งหนี้">
                <PillInput
                  value={form.refInvoiceId}
                  onChange={(e) => setForm({...form, refInvoiceId: e.target.value})}
                  className="w-full h-8 font-mono"
                  disabled={!!initialData?.id}
                />
              </FormField>
              <FormField label="วันที่ออกเอกสาร">
                <NexusDatePicker
                  value={form.issueDate}
                  onChange={(e) => setForm({...form, issueDate: e.target.value})}
                  className="w-full h-8 font-mono text-center"
                />
              </FormField>
              <FormField label="เหตุผล">
                <PillInput
                  value={form.reason}
                  onChange={(e) => setForm({...form, reason: e.target.value})}
                  className="w-full h-8"
                  placeholder="ระบุเหตุผลการลดหนี้ / เพิ่มหนี้"
                />
              </FormField>
            </div>
          </FormCard>
          
          <div className="p-6 rounded-2xl bg-nexus-blue/5 border border-nexus-blue/20 flex flex-col items-center shadow-inner">
             <span className="text-[11px] text-nexus-blue/70 uppercase tracking-widest mb-2 font-bold">มูลค่าสุทธิ</span>
             <span className="text-4xl font-black text-nexus-blue font-mono drop-shadow-neon">
               ฿{(form.totalAmount || 0).toLocaleString(undefined, {minimumFractionDigits: 2})}
             </span>
          </div>

        </div>

        <div className="p-6 border-t border-white/5 bg-black/40 flex justify-end gap-3">
          <PillButton variant="glass" onClick={onClose} className="px-8">
            ปิด
          </PillButton>
          {onSave && (
            <PillButton className="px-8 shadow-neon-blue bg-nexus-blue/20 text-nexus-blue border border-nexus-blue/30" onClick={handleCommit} disabled={isSubmitting}>
              {isSubmitting ? <RefreshCw className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
              บันทึกข้อมูล
            </PillButton>
          )}
        </div>
      </div>
    </Modal>
  );
}
