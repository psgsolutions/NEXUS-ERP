"use client";

import React, { useMemo } from "react";
import { Layers, Plus, Trash2 } from "lucide-react";
import { FormCard, FormField, PillButton, PillInput, PillTextarea, cn } from "@/components/ui/Base";
import { formatCurrency } from "@/lib/erp-logic";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { useBom } from "@/hooks/useBom";
import { useSystemDialog } from "@/context/DialogContext";
import { sowForLines } from "@/lib/bom-kinds";
import { milestoneAmounts } from "@/lib/project-budget";
import { useNumberText } from "@/hooks/useNumberText";

/** งวดชำระของใบเสนอราคา (สัดส่วน % ของยอดรวม) */
export interface PaymentSchedule { id: string; name: string; percent: number; amount: number }

function SchedulePercentInput({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  const field = useNumberText({
    value,
    min: 0,
    max: 100,
    onType: onChange,
    onRevert: () => onChange(0),
  });
  return (
    <div className={cn("flex items-center gap-1 w-full h-8 px-2 rounded-full border border-white/10 bg-white/[0.03] focus-within:border-nexus-teal/40 focus-within:bg-white/[0.06] transition-colors", disabled && "opacity-50")}>
      <PillInput
        {...field}
        disabled={disabled}
        placeholder="0"
        className="flex-1 min-w-0 h-8 px-0 border-0 bg-transparent focus:border-0 focus:bg-transparent text-[12px] text-right font-mono tabular-nums font-bold text-white shadow-none"
      />
      <span className="shrink-0 text-[11px] text-white/45 font-bold select-none">%</span>
    </div>
  );
}

/** การ์ดเงื่อนไขการชำระเงิน (งวดชำระ) — แยกใช้เดี่ยวหรือผ่าน QuotationTermsCards */
export function QuotationPaymentSchedulesCard({
  grandTotal,
  schedules,
  onSchedules,
  readOnly = false,
  className,
}: {
  grandTotal: number;
  schedules: PaymentSchedule[];
  onSchedules: (next: PaymentSchedule[]) => void;
  readOnly?: boolean;
  className?: string;
}) {
  const total = schedules.reduce((s, p) => s + (Number(p.percent) || 0), 0);
  // ทุกงวดรวมเท่ายอดใบเสนอราคาพอดี (เศษสตางค์อยู่งวดสุดท้าย)
  const amounts = milestoneAmounts(grandTotal, schedules.map((p) => Number(p.percent) || 0));
  const set = (id: string, patch: Partial<PaymentSchedule>) =>
    onSchedules(schedules.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const addSchedule = () =>
    onSchedules([...schedules, { id: Date.now().toString(), name: `งวดที่ ${schedules.length + 1}`, percent: 0, amount: 0 }]);

  return (
    <FormCard
      title="เงื่อนไขการชำระเงิน (งวดชำระ)"
      accent="blue"
      headerRight={
        !readOnly ? (
          <PillButton variant="ghost" onClick={addSchedule} className="h-8 px-2.5 text-[11px] text-nexus-teal normal-case tracking-normal shrink-0">
            <Plus size={12} /> เพิ่มงวดชำระ
          </PillButton>
        ) : undefined
      }
      className={cn("flex flex-col", className)}
    >
      <div data-schedule-table="" className="rounded-2xl border border-white/10 bg-black/20 overflow-hidden flex-1 flex flex-col justify-between">
        <div>
          <div className="grid grid-cols-[minmax(0,1fr)_66px_88px_28px] items-center gap-x-1 px-2 py-1.5 bg-white/[0.03] border-b border-white/10 text-[12px] font-semibold text-white/55">
            <span>งวดชำระ</span>
            <span className="text-right">สัดส่วน</span>
            <span className="text-right">จำนวนเงิน</span>
            <span />
          </div>
          {schedules.length === 0 ? (
            <div
              onClick={!readOnly ? addSchedule : undefined}
              className={cn(
                "min-h-[40px] px-3 py-2 flex items-center justify-center text-center text-[12px] text-white/40 border-b border-white/5",
                !readOnly && "cursor-pointer hover:bg-white/[0.02] hover:text-nexus-teal/80 transition-colors"
              )}
            >
              {readOnly ? "ไม่มีการแบ่งงวดชำระ" : "คลิกเพื่อเพิ่มงวดชำระ หรือเว้นว่างหากชำระครั้งเดียว"}
            </div>
          ) : (
            schedules.map((sch, i) => (
              <div
                key={sch.id}
                className="grid grid-cols-[minmax(0,1fr)_66px_88px_28px] items-center gap-x-1 px-1.5 py-[3px] min-h-[40px] border-b border-white/5 hover:bg-white/[0.02] transition-colors group/row"
              >
                <PillInput
                  value={sch.name}
                  disabled={readOnly}
                  onChange={(e) => set(sch.id, { name: e.target.value })}
                  placeholder="ชื่องวด..."
                  className="h-8 px-2 text-[12px] font-bold text-white"
                />
                <SchedulePercentInput
                  value={sch.percent}
                  disabled={readOnly}
                  onChange={(next) => set(sch.id, { percent: next })}
                />
                <div className="text-right font-mono text-[12px] font-black text-nexus-teal whitespace-nowrap">
                  {formatCurrency(amounts[i])}
                </div>
                <div className="flex justify-center">
                  {!readOnly && (
                    <PillButton
                      type="button"
                      variant="ghost"
                      onClick={() => onSchedules(schedules.filter((p) => p.id !== sch.id))}
                      className="h-8 w-8 px-0 text-danger/70 hover:text-danger"
                      title="ลบงวดชำระ"
                      aria-label="ลบงวดชำระ"
                    >
                      <Trash2 size={13} />
                    </PillButton>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
        <div className="flex justify-between items-center text-[12px] font-bold px-3 py-2 bg-white/[0.02]">
          <span className="text-white/60">รวมสัดส่วนงวดชำระ</span>
          <span className={cn("font-mono font-black", Math.abs(total - 100) < 0.01 || !schedules.length ? "text-nexus-teal" : "text-danger")}>{total}%</span>
        </div>
      </div>
    </FormCard>
  );
}

/** การ์ดข้อกำหนดและการรับประกัน — แยกใช้เดี่ยวหรือผ่าน QuotationTermsCards */
export function QuotationWarrantyTermsCard({
  warrantyTerms,
  onWarranty,
  scopeOfWork,
  onScope,
  exclusions,
  onExclusions,
  readOnly = false,
  items,
  className,
}: {
  warrantyTerms: string;
  onWarranty: (v: string) => void;
  scopeOfWork: string;
  onScope: (v: string) => void;
  exclusions: string;
  onExclusions: (v: string) => void;
  readOnly?: boolean;
  items?: any[];
  className?: string;
}) {
  const { settings } = useBom();
  const { showConfirm } = useSystemDialog();
  const sow = useMemo(() => sowForLines((items || []).map((i) => i?.recipe?.bom || {}), settings), [items, settings]);
  const fillSow = async () => {
    // บางหมวดไม่มีข้อยกเว้นมาตรฐาน: คงข้อยกเว้นที่ผู้ใช้กรอกไว้ ไม่แทนด้วยช่องว่าง
    const what = sow.exclusions ? "ขอบเขตงานและข้อยกเว้น" : "ขอบเขตงาน";
    if ((scopeOfWork.trim() || (sow.exclusions && exclusions.trim())) && !(await showConfirm(`แทนที่${what}เดิมด้วยข้อความมาตรฐานของงาน${sow.kinds.join(", ")}?`, "เติมขอบเขตงานจาก BOM"))) return;
    onScope(sow.scope);
    if (sow.exclusions) onExclusions(sow.exclusions);
  };
  const HK: Record<string, string> = { "การรับประกัน": "quotation.warranty", "ขอบเขตงาน": "quotation.scope", "ข้อยกเว้น": "quotation.exclusions" };
  const field = (label: string, value: string, onChange: (v: string) => void, placeholder: string, multi = false) => (
    <FormField label={label}>
      <FieldHistory k={HK[label] || "quotation.term"} value={value} onPick={readOnly ? () => undefined : onChange}>
        {multi ? (
          // หลายบรรทัด (ขอบเขตงานจาก BOM เป็นรายข้อ) — พิมพ์ลงใบเสนอราคาตามบรรทัด
          <PillTextarea
            value={value}
            disabled={readOnly}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            rows={Math.min(12, Math.max(2, value.split(/\r?\n/).length + (value ? 1 : 0)))}
          />
        ) : (
          <PillInput
            value={value}
            disabled={readOnly}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="w-full h-8"
          />
        )}
      </FieldHistory>
    </FormField>
  );

  return (
    <FormCard
      title="ข้อกำหนดและการรับประกัน"
      accent="purple"
      headerRight={
        !readOnly && sow.kinds.length > 0 ? (
          <PillButton variant="ghost" onClick={fillSow} className="h-8 px-2.5 text-[11px] text-nexus-teal normal-case tracking-normal shrink-0" data-fill-sow title={`ขอบเขตงานมาตรฐานของงาน${sow.kinds.join(", ")} ตามรูปแบบที่ใช้ในใบนี้`}>
            <Layers size={12} /> เติมขอบเขตงานจาก BOM
          </PillButton>
        ) : undefined
      }
      className={className}
    >
      <div className="space-y-2.5">
        {field("การรับประกัน", warrantyTerms, onWarranty, "การรับประกันสินค้า 1 ปี...")}
        {field("ขอบเขตงาน", scopeOfWork, onScope, "ขอบเขตการติดตั้งและทดสอบ...", true)}
        {field("ข้อยกเว้น", exclusions, onExclusions, "ไม่รวมงานเดินสายระบบไฟฟ้าหลัก...", true)}
      </div>
    </FormCard>
  );
}

/**
 * งวดชำระ + ข้อกำหนดและการรับประกัน (ใช้ร่วมกันในหน้าแก้ไขใบเสนอราคา)
 * รวมสัดส่วนงวดต้องได้ 100% (หน้าจอตรวจตอนบันทึก)
 */
export function QuotationTermsCards({
  grandTotal, schedules, onSchedules, warrantyTerms, onWarranty, scopeOfWork, onScope, exclusions, onExclusions, readOnly = false, items,
}: {
  grandTotal: number;
  schedules: PaymentSchedule[];
  onSchedules: (next: PaymentSchedule[]) => void;
  warrantyTerms: string; onWarranty: (v: string) => void;
  scopeOfWork: string; onScope: (v: string) => void;
  exclusions: string; onExclusions: (v: string) => void;
  readOnly?: boolean;
  /** บรรทัดในใบเสนอราคา — มีงานบริการแบบ BOM = เติมขอบเขตงาน/ข้อยกเว้นตามหมวดและรูปแบบที่ใช้ได้ */
  items?: any[];
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <QuotationPaymentSchedulesCard grandTotal={grandTotal} schedules={schedules} onSchedules={onSchedules} readOnly={readOnly} />
      <QuotationWarrantyTermsCard
        warrantyTerms={warrantyTerms} onWarranty={onWarranty}
        scopeOfWork={scopeOfWork} onScope={onScope}
        exclusions={exclusions} onExclusions={onExclusions}
        readOnly={readOnly} items={items}
      />
    </div>
  );
}
