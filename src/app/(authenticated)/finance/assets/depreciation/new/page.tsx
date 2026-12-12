"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSystemDialog } from "@/context/DialogContext";
import { 
  Box, 
  Calculator, 
  ShieldCheck, 
  AlertTriangle,
  CheckCircle2,
  TrendingDown,
  ArrowRight,
  History,
  ArrowLeft
} from "lucide-react";
import {
  DocumentPageHeader,
  FormCard,
  FormField,
  PillButton,
  PillInput,
  ReadonlyFieldValue,
  cn
} from "@/components/ui/Base";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { where } from "firebase/firestore";
import { apiFetch } from "@/lib/api-client";
import { assetBookValue, monthlyDepreciation } from "@/lib/depreciation";
import { formatCurrency } from "@/lib/erp-logic";
import { useAuth } from "@/context/AuthContext";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";

export default function NewAssetDepreciationPage() {
  const router = useRouter();
  const { showAlert, showConfirm } = useSystemDialog();

  const [step, setStep] = useState(1);
  // งวดค่าเสื่อม = เดือนปัจจุบัน (YYYY-MM)
  const [period, setPeriod] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
  const { user, companyId: currentCompanyId } = useAuth();
  
  const { data: assets } = useRealtimeCollection("assets", currentCompanyId ? [where('companyId', '==', currentCompanyId)] : []);

  // สูตรเดียวกับที่ API ใช้บันทึกจริง (lib/depreciation)
  const bookValue = assetBookValue;
  const monthlyFor = (a: any) => (a.lastDepreciationPeriod === period ? 0 : monthlyDepreciation(a));
  const depreciable = (assets || []).filter((a: any) => monthlyFor(a) > 0);

  const totalAssets = depreciable.length;
  const totalBookValue = (assets || []).reduce((sum: number, a: any) => sum + bookValue(a), 0);
  const depreciationAmount = Math.round(depreciable.reduce((sum: number, a: any) => sum + monthlyFor(a), 0) * 100) / 100;

  const assetSummary = {
    totalAssets,
    totalBookValue,
    depreciationAmount,
    accountsAffected: totalAssets > 0 ? 2 : 0
  };
  const [isSaving, setIsSaving] = useState(false);

  const handleBack = async () => {
    if (step > 1) {
      if (await showConfirm("คุณกำลังทำรายการค้างอยู่ ต้องการยกเลิกและย้อนกลับหรือไม่?")) {
        router.back();
      }
    } else {
      router.back();
    }
  };

  const handleConfirm = async () => {
    if (!currentCompanyId || !user) return;
    if (depreciable.length === 0) return void showAlert("ไม่มีสินทรัพย์ที่ต้องคิดค่าเสื่อมในงวดนี้");
    setIsSaving(true);
    try {
      // บันทึกที่ server: คำนวณซ้ำจากข้อมูลจริง ปรับทรัพย์สิน กันประมวลผลซ้ำ และสร้างรายการบัญชี (ร่าง) ลงวันสิ้นงวด
      const res = await apiFetch("/api/finance/depreciation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: currentCompanyId, period }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "ประมวลผลไม่สำเร็จ");
      showAlert(`ประมวลผลค่าเสื่อมราคางวด ${period} สำเร็จ (${formatCurrency(data.amount)} บาท · ${data.assetCount} รายการ · รายการบัญชีรออนุมัติ)`);
      router.push("/finance");
    } catch (err: any) {
      showAlert(err.message || "ประมวลผลไม่สำเร็จ");
    } finally {
      setIsSaving(false);
    }
  };

  const headerContent = (
    <DocumentPageHeader
      title="ระบบคำนวณค่าเสื่อมราคาสินทรัพย์"
      docNumber="ค่าเสื่อมราคารายงวด"
      subtitle="คำนวณและบันทึกบัญชีค่าเสื่อมราคาสินทรัพย์รายงวดอัตโนมัติตามมาตรฐานบัญชี"
      onBack={handleBack}
      actions={
        step === 1 ? (
          <PillButton variant="primary" className="h-8 px-5 font-bold text-xs" onClick={() => setStep(2)}>
            ดำเนินการต่อ <ArrowRight size={14} className="ml-1.5" />
          </PillButton>
        ) : (
          <PillButton
            variant="confirm"
            className="h-8 px-5 font-bold text-xs"
            onClick={handleConfirm}
            disabled={isSaving}
          >
            <ShieldCheck size={14} className={cn("mr-1.5", isSaving && "animate-pulse")} />
            {isSaving ? "กำลังประมวลผล..." : "ยืนยันการประมวลผล"}
          </PillButton>
        )
      }
    />
  );

  const leftContent = (
    <div className="space-y-4">
      <FormCard
        title="ประมวลผลค่าเสื่อมราคาประจำเดือน"
        icon={<TrendingDown size={15} />}
        accent="warning"
        className="p-6 space-y-6"
      >
        {step === 1 && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 w-full">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
               <FormField label="งวดบัญชี" required>
                  <PillInput type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-full h-9 font-mono" />
               </FormField>
               <FormField label="จำนวนสินทรัพย์ที่รอประมวลผล">
                  <ReadonlyFieldValue>{assetSummary.totalAssets} รายการ</ReadonlyFieldValue>
               </FormField>
            </div>

            <div className="space-y-4 pt-2 border-t border-white/10">
               <h5 className="text-[14px] font-semibold text-white/60">ประมาณการค่าเสื่อมราคา</h5>
               <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/10 space-y-6">
                  <div className="flex flex-wrap justify-between items-end gap-4">
                     <div className="space-y-1">
                        <p className="text-[12px] font-semibold text-white/45">ยอดค่าเสื่อมราคารวมงวดนี้</p>
                        <p className="text-4xl font-black text-warning font-mono tracking-tight">{formatCurrency(assetSummary.depreciationAmount)}</p>
                     </div>
                     <div className="text-right space-y-1">
                        <p className="text-[12px] font-semibold text-white/45">มูลค่าทางบัญชีรวมหลังหัก</p>
                        <p className="text-2xl font-black text-white/80 font-mono tracking-tight">{formatCurrency(assetSummary.totalBookValue - assetSummary.depreciationAmount)}</p>
                     </div>
                  </div>

                  <div className="pt-4 border-t border-white/5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px] font-bold text-white/60">
                     <div className="flex items-center gap-2.5"><CheckCircle2 className="text-cyan-400" size={16} /> คำนวณแบบเส้นตรง</div>
                     <div className="flex items-center gap-2.5"><CheckCircle2 className="text-cyan-400" size={16} /> บันทึกสมุดรายวันอัตโนมัติ</div>
                  </div>
               </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-500 text-center py-8 w-full max-w-2xl mx-auto">
             <div className="w-24 h-24 rounded-3xl bg-warning/10 border border-warning/20 flex items-center justify-center text-warning mx-auto">
                <History size={48} />
             </div>
             <div className="space-y-3">
                <h4 className="text-2xl font-semibold text-white tracking-tight">ยืนยันการบันทึกค่าเสื่อมราคา?</h4>
                <p className="text-[14px] text-white/50 font-medium leading-relaxed max-w-lg mx-auto">
                   ระบบจะทำการสร้างรายการบัญชี เพื่อบันทึกค่าใช้จ่ายค่าเสื่อมราคา และลดยอดสินทรัพย์สะสมในฐานข้อมูลหลัก
                </p>
             </div>
          </div>
        )}
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <FormCard title="คู่บัญชีที่บันทึก" accent="warning" cleanForm={false} className="sticky top-0 space-y-4">
       <div className="space-y-3">
          <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/10">
             <p className="text-[11px] font-bold text-cyan-400 mb-1">เดบิต (ค่าใช้จ่ายเพิ่มขึ้น)</p>
             <p className="text-[14px] font-bold text-white font-mono">5121-00 ค่าเสื่อมราคา</p>
          </div>
          <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/10">
             <p className="text-[11px] font-bold text-danger mb-1">เครดิต (ค่าเสื่อมสะสมเพิ่มขึ้น)</p>
             <p className="text-[14px] font-bold text-white font-mono">1591-00 ค่าเสื่อมสะสม</p>
          </div>
       </div>

       <div className="space-y-3 pt-2">
          {step === 1 ? (
             <PillButton variant="primary" className="w-full h-9 text-xs font-bold" onClick={() => setStep(2)}>
                ดำเนินการต่อ <ArrowRight size={15} className="ml-1.5" />
             </PillButton>
          ) : (
             <div className="space-y-2.5">
                <PillButton
                  variant="confirm"
                  className={cn("w-full h-9 text-xs font-bold", isSaving && "opacity-50 pointer-events-none")}
                  onClick={handleConfirm}
                  disabled={isSaving}
                >
                   <ShieldCheck size={15} className={cn("mr-1.5", isSaving && "animate-pulse")} />
                   {isSaving ? "กำลังประมวลผล..." : "ยืนยันการประมวลผล"}
                </PillButton>
                <PillButton
                  variant="glass"
                  className={cn("w-full h-9 text-xs text-white/60", isSaving && "opacity-50 pointer-events-none")}
                  onClick={() => setStep(1)}
                  disabled={isSaving}
                >
                   ย้อนกลับไปตรวจสอบ
                </PillButton>
             </div>
          )}
       </div>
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
