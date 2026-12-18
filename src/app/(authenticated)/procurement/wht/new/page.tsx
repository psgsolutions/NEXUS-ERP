"use client";

import { useToday } from "@/hooks/useToday";
import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, CheckCircle2, ArrowLeft, RefreshCw, FileText } from "lucide-react";
import { DocumentPageHeader, FormCard, FormField, ReadonlyFieldValue, PillButton, PillInput, PillSelect, GlassCard } from "@/components/ui/Base";
import { useSystemDialog } from "@/context/DialogContext";
import { db } from "@/lib/firebase-client";
import { doc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { apiFetch } from "@/lib/api-client";
import { roundBaht, whtOf } from "@/lib/money";
import { useAuth } from "@/context/AuthContext";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";

export default function NewWHTPage() {
  const router = useRouter();
  const { user, companyId: currentCompanyId } = useAuth();

  const { showAlert, showConfirm } = useSystemDialog();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const today = useToday();
  const [form, setForm] = useState<any>({
    id: "WHT-NEW",
    expenseId: "",
    baseAmount: 0,
    whtRate: 3,
    taxAmount: 0,
    status: "pending",
    filingDate: today
  });

  // ใบสำคัญจ่ายของบริษัทที่ยังไม่ออก 50 ทวิ
  const { data: expenses } = useRealtimeCollection<any>(`companies/${currentCompanyId}/expenses`);
  const openExpenses = expenses.filter((e: any) => !e.whtId && !e.isSample);

  // ฐานภาษีหัก ณ ที่จ่าย = ยอดก่อน VAT ของใบสำคัญจ่าย (แก้ได้)
  const selectExpense = (id: string) => {
    const exp = openExpenses.find((e: any) => e.id === id);
    const base = Number(exp?.subTotal ?? exp?.netTotal ?? 0) || (Number(exp?.totalAmount || 0) - Number(exp?.vatAmount || 0));
    setForm({ ...form, expenseId: id, baseAmount: Math.max(0, roundBaht(base)) });
  };

  const isDirty = form.expenseId !== "" || form.baseAmount > 0;

  const handleBack = async () => {
    if (isDirty) {
      if (await showConfirm("คุณมีการกรอกข้อมูลค้างไว้ ต้องการยกเลิกและย้อนกลับโดยไม่บันทึกหรือไม่?")) {
        router.back();
      }
    } else {
      router.back();
    }
  };

  const handleCommit = async () => {
    if (!form.expenseId) return void showAlert("กรุณาระบุอ้างอิงใบสำคัญจ่าย");
    if (form.baseAmount <= 0) return void showAlert("จำนวนเงินต้องมากกว่า 0");
    if (!user || !currentCompanyId) return;

    setIsSubmitting(true);
    try {
      // ออกที่ server: เลข WHT ไม่ข้าม กันออกซ้ำต่อรายการ และฐานภาษีไม่เกินยอดก่อน VAT
      const res = await apiFetch("/api/finance/wht-certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: currentCompanyId, expenseId: form.expenseId, whtRate: form.whtRate, baseAmount: form.baseAmount, filingDate: form.filingDate }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      showAlert("บันทึกหนังสือรับรองการหักภาษี ณ ที่จ่ายเรียบร้อยแล้ว", "แจ้งเตือน", "info");
      router.push("/procurement?tab=wht");
    } catch (err: any) {
      console.error(err);
      showAlert(`เกิดข้อผิดพลาดในการบันทึก: ${err.message}`, "แจ้งเตือน", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const headerContent = (
    <DocumentPageHeader
      title="หนังสือรับรองการหักภาษี ณ ที่จ่าย"
      docNumber={form.id || "WHT-50"}
      copyDocNumber={Boolean(form.id)}
      subtitle="ออกหนังสือรับรองการหักภาษี ณ ที่จ่าย (มาตรา 50 ทวิ) สำหรับค่าบริการและค่าจ้าง"
      onBack={handleBack}
      actions={
        <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={handleBack}>
          ยกเลิก
        </PillButton>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4 pr-2 pb-10">
      <FormCard
        title="ข้อมูลหนังสือรับรองการหักภาษี ณ ที่จ่าย (มาตรา 50 ทวิ)"
        icon={<ShieldCheck size={16} className="text-amber-400" />}
        accent="amber"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl">
          <FormField label="เลขที่เอกสาร 50 ทวิ">
            <ReadonlyFieldValue mono tone="teal">ออกเลขเมื่อบันทึก</ReadonlyFieldValue>
          </FormField>
          <FormField label="อ้างอิงใบสำคัญจ่าย" required>
            <PillSelect
              value={form.expenseId}
              onChange={(e) => selectExpense(e.target.value)}
              className="w-full h-8 font-mono"
            >
              <option value="">{openExpenses.length === 0 ? "ไม่มีใบสำคัญจ่ายที่ยังไม่ออก 50 ทวิ" : "เลือกใบสำคัญจ่าย..."}</option>
              {openExpenses.map((exp: any) => (
                <option key={exp.id} value={exp.id}>{exp.expenseId || exp.id} • {exp.supplierName || exp.vendor || "-"}</option>
              ))}
            </PillSelect>
          </FormField>
          <FormField label="จำนวนเงินได้ (บาท)" required>
            <PillInput
              type="number"
              value={form.baseAmount}
              onChange={(e) => setForm({...form, baseAmount: Number(e.target.value)})}
              className="w-full h-8 font-mono text-right text-emerald-400"
            />
          </FormField>
          <FormField label="อัตราภาษี (%)" required>
            <PillInput
              type="number"
              value={form.whtRate}
              onChange={(e) => setForm({...form, whtRate: Number(e.target.value)})}
              className="w-full h-8 font-mono text-right text-amber-400"
            />
          </FormField>
        </div>
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <GlassCard accentColor="amber" className="p-6 space-y-8 sticky top-0 relative overflow-hidden">
       <div className="space-y-1 border-b border-white/5 pb-4 relative z-10">
         <h5 className="text-[12px] font-semibold text-white/80 uppercase tracking-widest flex items-center gap-2">
           สรุปยอดภาษี
         </h5>
       </div>

       <div className="p-6 rounded-3xl bg-black/40 border border-white/5 flex flex-col items-center relative overflow-hidden group">
         <span className="text-[11px] font-black text-white/40 uppercase tracking-widest mb-4 z-10 text-center">ภาษีที่หักและนำส่ง<br/>(Tax Amount)</span>
         <span className="text-3xl font-black text-white font-mono tracking-tight drop-shadow-neon z-10">
           ฿{whtOf(form.baseAmount, form.whtRate).toLocaleString(undefined, {minimumFractionDigits: 2})}
         </span>
         <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/10 blur-[50px] -translate-y-1/2 translate-x-1/2" />
      </div>

      <div className="space-y-3 pt-4 relative z-10">
        <PillButton 
          className="w-full h-9 px-6 rounded-full shadow-[0_0_12px_rgba(245,158,11,0.15)] bg-amber-500/20 text-amber-500 border border-amber-500/30 font-black uppercase tracking-widest text-[12px]" 
          onClick={handleCommit} 
          disabled={isSubmitting}
        >
          {isSubmitting ? <RefreshCw className="animate-spin mr-2" size={14} /> : <CheckCircle2 size={14} className="mr-2" />}
          บันทึกข้อมูลภาษี
        </PillButton>
        <PillButton variant="glass" className="w-full h-9 rounded-full uppercase tracking-widest text-[11px] text-white/40 hover:text-white" onClick={handleBack}>
          ยกเลิก
        </PillButton>
      </div>
      
      <div className="absolute bottom-0 right-0 w-48 h-48 bg-amber-500/10 blur-[60px] translate-x-1/4 translate-y-1/4 rounded-full pointer-events-none" />
    </GlassCard>
  );

  return (
    <NexusPageLayout
      header={headerContent}
      leftContent={leftContent}
      rightSidebar={rightSidebar}
    />
  );
}

