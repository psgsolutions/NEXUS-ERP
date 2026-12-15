"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Building2,
  ChevronDown,
  ChevronUp,
  Landmark,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Timer,
} from "lucide-react";
import {
  FormCard,
  FormField,
  PillButton,
  PillCheckbox,
  PillInput,
  PillSelect,
  ReadonlyFieldValue,
  cn,
} from "@/components/ui/Base";
import { InfoTip } from "@/components/guide/Guidance";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useNumberText } from "@/hooks/useNumberText";
import {
  formatAmount,
  formatCurrency,
  type CalendarSystem,
} from "@/lib/company-settings";
import { FACTOR_F_SOURCE } from "@/lib/factor-f";
import {
  FINANCE_GUARANTEE_FORMS,
  FINANCE_GUARANTEE_TYPES,
  RETENTION_RETURNS,
  financeCostPct,
  type FinanceContext,
  type FinanceGuaranteeForm,
  type FinanceGuaranteeType,
  type ProjectFinanceInput,
  type ProjectFinancePlan,
  type RetentionReturn,
  type projectReferencePrice,
} from "@/lib/project-finance";

export type ProjectFinanceReference = ReturnType<typeof projectReferencePrice>;

export type ProjectFinanceSummaryData = Omit<ProjectFinancePlan, "cashFlow"> & {
  reference?: NonNullable<ProjectFinanceReference>;
};

export interface ProjectFinanceCardProps {
  ctx: FinanceContext;
  input: ProjectFinanceInput;
  plan: ProjectFinancePlan;
  reference: ProjectFinanceReference;
  gap: number;
  isCustomized?: boolean;
  onChange: (next: ProjectFinanceInput) => void;
  onReset?: () => void;
  onApplyExpenses?: () => void;
  className?: string;
}

const GUARANTEE_FORM_LABEL = Object.fromEntries(
  FINANCE_GUARANTEE_FORMS.map((f) => [f.code, f.label]),
) as Record<FinanceGuaranteeForm, string>;

function formatDateKey(dateKey: string, calendar: CalendarSystem, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!m) return dateKey || "-";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const loc = calendar === "buddhist" && !locale.includes("-u-ca-") ? `${locale}-u-ca-buddhist` : locale;
  return new Intl.DateTimeFormat(loc, {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(d);
}

function FinanceNumberInput({
  value,
  min = 0,
  max,
  money = false,
  integer = false,
  locale,
  placeholder,
  disabled,
  onChange,
  onEmpty,
}: {
  value: number | null;
  min?: number;
  max?: number;
  money?: boolean;
  integer?: boolean;
  locale: string;
  placeholder?: string;
  disabled?: boolean;
  onChange: (n: number) => void;
  onEmpty?: () => void;
}) {
  const inputProps = useNumberText({
    value,
    min,
    max,
    showZero: true,
    format: money ? (n) => formatAmount(n, locale) : undefined,
    onType: (n) => onChange(integer ? Math.round(n) : n),
    onEmpty,
  });

  return (
    <PillInput
      {...inputProps}
      disabled={disabled}
      placeholder={placeholder ?? (money ? "0.00" : "0")}
      className="w-full h-8 text-right font-mono text-white"
    />
  );
}

function MetricTile({
  label,
  value,
  sub,
  tone = "default",
  tip,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "default" | "teal" | "warning" | "danger";
  tip?: React.ReactNode;
}) {
  return (
    <div className="p-3 rounded-2xl bg-white/[0.025] border border-white/10 min-w-0 space-y-0.5">
      <div className="flex items-center gap-1 text-[11px] font-medium text-white/55 min-w-0">
        <span className="truncate">{label}</span>
        {tip}
      </div>
      <p
        className={cn(
          "text-[15px] font-mono font-bold truncate",
          tone === "teal" && "text-nexus-teal",
          tone === "warning" && "text-warning",
          tone === "danger" && "text-danger",
          tone === "default" && "text-white",
        )}
        title={value}
      >
        {value}
      </p>
      {sub && (
        <p className="text-[11px] text-white/50 truncate" title={sub}>
          {sub}
        </p>
      )}
    </div>
  );
}

export function ProjectFinanceCard({
  ctx,
  input,
  plan,
  reference,
  gap,
  isCustomized = false,
  onChange,
  onReset,
  onApplyExpenses,
  className,
}: ProjectFinanceCardProps) {
  const settings = useCompanySettings();
  const [cashFlowOpen, setCashFlowOpen] = useState(false);

  const fmt = (n: number) => formatCurrency(n, settings);
  const fmtDate = (d: string) => formatDateKey(d, settings.calendar, settings.locale);
  const isGov = ctx.sector === "Government";
  const costPct = financeCostPct(plan, ctx.price);

  const patch = (partial: Partial<ProjectFinanceInput>) => {
    onChange({ ...input, ...partial });
  };

  const patchGuarantee = (
    code: FinanceGuaranteeType,
    partial: Partial<ProjectFinanceInput["guarantees"][FinanceGuaranteeType]>,
  ) => {
    const nextForm =
      code === "ADVANCE" ? "BANK_GUARANTEE" : (partial.form ?? input.guarantees[code].form);
    onChange({
      ...input,
      guarantees: {
        ...input.guarantees,
        [code]: {
          ...input.guarantees[code],
          ...partial,
          form: nextForm,
        },
      },
    });
  };

  const guaranteeByType = new Map(plan.guarantees.map((g) => [g.type, g]));

  return (
    <FormCard
      title="แผนการเงินโครงการ"
      icon={<Landmark size={15} />}
      accent="purple"
      className={className}
      headerRight={
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-white/50 hidden sm:inline">
            {isGov ? "เกณฑ์งานภาครัฐ · แก้ไขได้ทุกช่อง" : "โครงการเอกชน · แก้ไขได้ทุกช่อง"}
          </span>
          {isCustomized && onReset && (
            <PillButton
              type="button"
              variant="glass"
              onClick={onReset}
              className="h-8 px-3 text-xs font-bold text-white/70"
            >
              <RotateCcw size={13} className="mr-1" /> คืนค่าเริ่มต้น
            </PillButton>
          )}
        </div>
      }
    >
      {/* 1. สรุปบนสุด */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <MetricTile
          label="เงินทุนที่ต้องสำรองสูงสุด"
          value={fmt(plan.peakFunding)}
          sub={plan.peakDate ? `สูงสุดวันที่ ${fmtDate(plan.peakDate)}` : "กระแสเงินสดไม่ติดลบ"}
          tone={plan.peakFunding > 0 ? "warning" : "default"}
        />
        <MetricTile
          label="ต้นทุนการเงินรวม"
          value={fmt(plan.financeCost)}
          sub={ctx.price > 0 ? `${costPct}% ของราคาขาย · หลักประกัน+อากร+ดอกเบี้ย` : "หลักประกัน + อากร + ดอกเบี้ย"}
        />
        <MetricTile
          label="กำไรหลังต้นทุนการเงิน"
          value={fmt(plan.profit)}
          sub={`อัตรากำไร ${plan.profitPct}% ของราคาขาย`}
          tone={plan.profit < 0 ? "danger" : plan.profit > 0 ? "teal" : "default"}
        />
        <MetricTile
          label="วงเงินหนังสือค้ำประกันสูงสุด"
          value={fmt(plan.peakGuaranteeLine)}
          sub={plan.peakCashHeld > 0 ? `เงินสดค้ำสูงสุด ${fmt(plan.peakCashHeld)}` : "ยอดที่ใช้ซ้อนกันสูงสุด"}
        />
      </div>

      {/* 2. คำเตือน */}
      {plan.warnings.length > 0 && (
        <div className="rounded-2xl border border-warning/35 bg-warning/10 p-3 space-y-1.5">
          {plan.warnings.map((w, idx) => (
            <p key={idx} className="text-[12px] text-warning flex items-start gap-2 leading-snug">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* 3. หลักประกัน */}
      <div className="pt-2 border-t border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[14px] font-semibold text-white/85">
            <ShieldCheck size={14} className="text-nexus-teal shrink-0" />
            <span>หลักประกัน</span>
            <InfoTip
              text={
                <div className="space-y-1">
                  <p>ระเบียบกระทรวงการคลังฯ พ.ศ. 2560:</p>
                  <p>• ข้อ 166: งาน e-bidding วงเงินเกิน 5,000,000 บาท ต้องวางหลักประกันการเสนอราคา</p>
                  <p>• ข้อ 168: หลักประกัน 5% สูงสุดไม่เกิน 10% (งานสำคัญพิเศษ)</p>
                  <p>• ข้อ 91: เงินล่วงหน้าต้องวางหนังสือค้ำประกันเต็มจำนวน</p>
                </div>
              }
            />
          </div>
          <span className="text-[11px] text-white/45">
            ค่าธรรมเนียม ดอกเบี้ย และวันรับเงินเป็นค่าประมาณ ปรับตามธนาคารของบริษัท
          </span>
        </div>

        <div className="space-y-2">
          <div className="hidden lg:grid lg:grid-cols-[minmax(0,1.2fr)_188px_92px_minmax(0,1.35fr)] gap-2.5 px-2.5 text-[11px] font-semibold text-white/50">
            <span>ประเภทหลักประกัน</span>
            <span>รูปแบบ</span>
            <span className="text-right">อัตรา (%)</span>
            <span className="text-right">ประมาณการ</span>
          </div>
          {FINANCE_GUARANTEE_TYPES.map((t) => {
            const g = input.guarantees[t.code];
            const row = guaranteeByType.get(t.code);
            const formOptions = FINANCE_GUARANTEE_FORMS.filter(
              (f) => t.code !== "ADVANCE" || f.code === "BANK_GUARANTEE",
            );
            return (
              <div
                key={t.code}
                className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_188px_92px_minmax(0,1.35fr)] gap-2.5 items-center p-2.5 rounded-2xl bg-white/[0.02] border border-white/10"
              >
                <div className="min-w-0 flex items-start gap-2">
                  <PillCheckbox
                    checked={g.enabled}
                    onChange={(e) => patchGuarantee(t.code, { enabled: e.target.checked })}
                    className="mt-0.5 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-white truncate" title={t.label}>
                      {t.label}
                    </p>
                    <p className="text-[11px] text-white/45 truncate">
                      ฐานคำนวณ: {t.baseLabel}
                      {t.code === "ADVANCE" ? " · หนังสือค้ำประกันเท่านั้น" : ""}
                    </p>
                  </div>
                </div>

                <div className="min-w-0">
                  <span className="block lg:hidden text-[11px] text-white/50 mb-1">รูปแบบ</span>
                  <PillSelect
                    aria-label={`รูปแบบ${t.label}`}
                    value={g.form}
                    disabled={!g.enabled || t.code === "ADVANCE"}
                    onChange={(e) =>
                      patchGuarantee(t.code, { form: e.target.value as FinanceGuaranteeForm })
                    }
                    className="w-full h-8 text-xs"
                  >
                    {formOptions.map((f) => (
                      <option key={f.code} value={f.code}>
                        {f.label}
                      </option>
                    ))}
                  </PillSelect>
                </div>

                <div className="min-w-0">
                  <span className="block lg:hidden text-[11px] text-white/50 mb-1">อัตรา (%)</span>
                  <FinanceNumberInput
                    value={g.percent}
                    min={0}
                    max={100}
                    locale={settings.locale}
                    disabled={!g.enabled}
                    onChange={(v) => patchGuarantee(t.code, { percent: v })}
                  />
                </div>

                <div className="min-w-0">
                  {row ? (
                    <div className="grid grid-cols-3 gap-2 text-right">
                      <div className="min-w-0">
                        <p className="text-[11px] text-white/45">ยอดหลักประกัน</p>
                        <p className="text-[12px] font-mono font-semibold text-white truncate" title={fmt(row.amount)}>
                          {fmt(row.amount)}
                        </p>
                      </div>
                      <div className="min-w-0" title={`${fmtDate(row.from)} – ${fmtDate(row.to)}`}>
                        <p className="text-[11px] text-white/45">ระยะเวลา</p>
                        <p className="text-[12px] font-mono text-white/85 truncate">
                          {row.days.toLocaleString(settings.locale)} วัน
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] text-white/45">ค่าธรรมเนียม</p>
                        <p className="text-[12px] font-mono font-semibold text-nexus-teal truncate" title={fmt(row.fee)}>
                          {fmt(row.fee)}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12px] text-white/40 lg:text-right">ยังไม่ต้องวาง</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
          <FormField
            label="อายุหลักประกันการเสนอราคา (วัน)"
            tip={<InfoTip text="จำนวนวันตามประกาศประกวดราคาจนถึงวันทำสัญญา" />}
          >
            <FinanceNumberInput
              value={input.bidDays}
              min={0}
              max={730}
              integer
              locale={settings.locale}
              onChange={(v) => patch({ bidDays: v })}
            />
          </FormField>

          <FormField
            label="ค่าธรรมเนียม (% ต่อปี)"
            tip={<InfoTip text="อัตราค่าธรรมเนียมหนังสือค้ำประกัน · ค่าประมาณ ปรับตามธนาคารของบริษัท" />}
          >
            <FinanceNumberInput
              value={input.guaranteeFeePct}
              min={0}
              max={20}
              locale={settings.locale}
              onChange={(v) => patch({ guaranteeFeePct: v })}
            />
          </FormField>

          <FormField
            label="ค่าธรรมเนียมขั้นต่ำ (บาท)"
            tip={<InfoTip text="ค่าธรรมเนียมขั้นต่ำต่อฉบับ · ค่าประมาณ ปรับตามธนาคารของบริษัท" />}
          >
            <FinanceNumberInput
              value={input.guaranteeMinFee}
              min={0}
              max={1_000_000}
              money
              locale={settings.locale}
              onChange={(v) => patch({ guaranteeMinFee: v })}
            />
          </FormField>

          <FormField
            label="กันเงินสดค้ำ (%)"
            tip={<InfoTip text="สัดส่วนเงินสดที่ธนาคารกันไว้ค้ำหนังสือค้ำประกัน · ค่าประมาณ ปรับตามธนาคารของบริษัท" />}
          >
            <FinanceNumberInput
              value={input.cashMarginPct}
              min={0}
              max={100}
              locale={settings.locale}
              onChange={(v) => patch({ cashMarginPct: v })}
            />
          </FormField>
        </div>
      </div>

      {/* 4. รับเงินและเงินทุน */}
      <div className="pt-2 border-t border-white/10 space-y-3">
        <div className="flex items-center gap-1.5 text-[14px] font-semibold text-white/85">
          <Banknote size={14} className="text-nexus-teal shrink-0" />
          <span>รับเงินและเงินทุนหมุนเวียน</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
          <FormField
            label="เงินล่วงหน้า (%)"
            tip={
              <InfoTip text="ระเบียบฯ ข้อ 89(4) และข้อ 130 คู่สัญญาเอกชนรับเงินล่วงหน้าได้ไม่เกิน 15% และต้องวางหนังสือค้ำประกันเต็มจำนวนตามข้อ 91" />
            }
          >
            <FinanceNumberInput
              value={input.advancePct}
              min={0}
              max={50}
              locale={settings.locale}
              onChange={(v) => patch({ advancePct: v })}
            />
          </FormField>

          <FormField label="เงินประกันผลงาน (%)">
            <FinanceNumberInput
              value={input.retentionPct}
              min={0}
              max={20}
              locale={settings.locale}
              onChange={(v) => patch({ retentionPct: v })}
            />
          </FormField>

          <FormField label="กำหนดคืนเงินประกันผลงาน">
            <PillSelect
              noUsageSort
              value={input.retentionReturn}
              onChange={(e) => patch({ retentionReturn: e.target.value as RetentionReturn })}
              className="w-full h-8 text-xs"
            >
              {RETENTION_RETURNS.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </PillSelect>
          </FormField>

          <FormField
            label="หัก ณ ที่จ่าย (%)"
            tip={
              <InfoTip text="ประมวลรัษฎากร ม.69 ทวิ ภาครัฐหัก ณ ที่จ่ายนิติบุคคล 1% เมื่อจ่ายตั้งแต่ 500 บาทขึ้นไป (ถือเป็นเครดิตภาษี ไม่ใช่ต้นทุนโครงการ)" />
            }
          >
            <FinanceNumberInput
              value={input.whtPct}
              min={0}
              max={15}
              locale={settings.locale}
              onChange={(v) => patch({ whtPct: v })}
            />
          </FormField>

          <FormField
            label="รับเงินหลังส่งงวด (วัน)"
            tip={<InfoTip text="ระยะตรวจรับและเบิกจ่ายหลังครบกำหนดงวด · ค่าประมาณ ปรับตามธนาคารของบริษัท" />}
          >
            <FinanceNumberInput
              value={input.collectDays}
              min={0}
              max={730}
              integer
              locale={settings.locale}
              onChange={(v) => patch({ collectDays: v })}
            />
          </FormField>

          <FormField
            label="จ่ายค่าอุปกรณ์วันที่ (วัน)"
            tip={<InfoTip text="จำนวนวันหลังเริ่มสัญญาที่จ่ายค่าอุปกรณ์ · ค่าประมาณ ปรับตามธนาคารของบริษัทและเครดิตผู้ขาย" />}
          >
            <FinanceNumberInput
              value={input.equipmentPayDay}
              min={0}
              max={3650}
              integer
              locale={settings.locale}
              onChange={(v) => patch({ equipmentPayDay: v })}
            />
          </FormField>

          <FormField
            label="ดอกเบี้ยเงินทุน (% ต่อปี)"
            tip={<InfoTip text="อัตราดอกเบี้ยเงินทุนหมุนเวียนช่วงกระแสเงินสดติดลบ · ค่าประมาณ ปรับตามธนาคารของบริษัท" />}
          >
            <FinanceNumberInput
              value={input.interestPct}
              min={0}
              max={30}
              locale={settings.locale}
              onChange={(v) => patch({ interestPct: v })}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
            <p className="text-[11px] text-white/50 truncate">เงินล่วงหน้าก่อนภาษี</p>
            <p className="text-[14px] font-mono font-semibold text-white truncate">{fmt(plan.advance)}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
            <p className="text-[11px] text-white/50 truncate">เงินประกันผลงานสะสม</p>
            <p className="text-[14px] font-mono font-semibold text-white truncate">{fmt(plan.retention)}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
            <p className="text-[11px] text-white/50 truncate">ภาษีถูกหัก ณ ที่จ่าย</p>
            <p className="text-[14px] font-mono font-semibold text-white truncate">{fmt(plan.wht)}</p>
            <p className="text-[11px] text-nexus-teal/80 truncate">เครดิตภาษี ไม่ใช่ต้นทุน</p>
          </div>
          <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
            <p className="text-[11px] text-white/50 truncate">ดอกเบี้ยเงินทุนหมุนเวียน</p>
            <p className="text-[14px] font-mono font-semibold text-white truncate">{fmt(plan.interest)}</p>
          </div>
          <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
            <p className="text-[11px] text-white/50 truncate">อากรแสตมป์สัญญาจ้าง</p>
            <p className="text-[14px] font-mono font-semibold text-white truncate">{fmt(plan.stamp)}</p>
          </div>
        </div>
      </div>

      {/* 5. ค่าปรับ */}
      <div className="pt-2 border-t border-white/10 space-y-3">
        <div className="flex items-center gap-1.5 text-[14px] font-semibold text-white/85">
          <Timer size={14} className="text-warning shrink-0" />
          <span>ค่าปรับกรณีส่งมอบล่าช้า</span>
          <InfoTip text="ระเบียบฯ ข้อ 162 ค่าปรับรายวันงานซื้อ 0.01–0.20% งานจ้าง 0.01–0.10% (งานจ้างไม่ต่ำกว่าวันละ 100 บาท) และข้อ 183 ค่าปรับครบ 10% พิจารณาบอกเลิกสัญญา" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
          <FormField
            label="อัตราค่าปรับ (% ต่อวัน)"
            tip={<InfoTip text="ข้อ 162: ซื้อ 0.01–0.20% · จ้าง 0.01–0.10% ต่อวัน" />}
          >
            <FinanceNumberInput
              value={input.penaltyPct}
              min={0}
              max={10}
              locale={settings.locale}
              onChange={(v) => patch({ penaltyPct: v })}
            />
          </FormField>

          {plan.penaltyPerDay > 0 && (
            <FormField label="ค่าปรับต่อวัน (บาท)">
              <ReadonlyFieldValue mono align="right">
                {fmt(plan.penaltyPerDay)}
              </ReadonlyFieldValue>
            </FormField>
          )}

          {plan.daysToZeroProfit > 0 && (
            <FormField label="ส่งช้าจนกำไรหมด">
              <ReadonlyFieldValue mono align="right">
                {plan.daysToZeroProfit.toLocaleString(settings.locale)} วัน
              </ReadonlyFieldValue>
            </FormField>
          )}

          {plan.daysToTerminate > 0 && (
            <FormField label="ส่งช้าครบเกณฑ์เลิกสัญญา 10%">
              <ReadonlyFieldValue mono align="right">
                {plan.daysToTerminate.toLocaleString(settings.locale)} วัน
              </ReadonlyFieldValue>
            </FormField>
          )}
        </div>
      </div>

      {/* 6. กระแสเงินสด (พับได้) */}
      <div className="pt-2 border-t border-white/10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[14px] font-semibold text-white/85">
              กระแสเงินสดตามงวดงาน ({plan.cashFlow.length} รายการ)
            </span>
            {plan.peakFunding > 0 && (
              <span className="text-[11px] font-mono text-warning">
                ติดลบสูงสุด {fmt(plan.peakFunding)}
              </span>
            )}
          </div>
          <PillButton
            type="button"
            variant="glass"
            onClick={() => setCashFlowOpen((v) => !v)}
            className="h-8 px-3 text-xs font-bold text-white/75"
          >
            {cashFlowOpen ? (
              <>
                <ChevronUp size={14} className="mr-1" /> ซ่อนตารางกระแสเงินสด
              </>
            ) : (
              <>
                <ChevronDown size={14} className="mr-1" /> ดูตารางกระแสเงินสด
              </>
            )}
          </PillButton>
        </div>

        {cashFlowOpen && (
          <div className="space-y-2">
            {plan.cashFlow.length === 0 ? (
              <div className="p-4 rounded-2xl border border-dashed border-white/10 text-center text-[12px] text-white/45">
                ยังไม่มีรายการกระแสเงินสด — กรอกรายการสินค้าและงานบริการเพื่อดูประมาณการ
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.015]">
                <table className="w-full text-[12px] border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 text-white/55">
                      <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">วันที่</th>
                      <th className="py-2 px-3 text-left font-semibold">รายการ</th>
                      <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">รับ</th>
                      <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">จ่าย</th>
                      <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">คงเหลือ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.cashFlow.map((ev, idx) => (
                      <tr
                        key={`${ev.date}-${ev.label}-${idx}`}
                        className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]"
                      >
                        <td className="py-2 px-3 font-mono text-white/70 whitespace-nowrap">
                          {fmtDate(ev.date)}
                        </td>
                        <td className="py-2 px-3 text-white/90 break-words">{ev.label}</td>
                        <td
                          className={cn(
                            "py-2 px-3 text-right font-mono whitespace-nowrap",
                            ev.inflow > 0 ? "text-emerald-300" : "text-white/30",
                          )}
                        >
                          {ev.inflow > 0 ? fmt(ev.inflow) : "-"}
                        </td>
                        <td
                          className={cn(
                            "py-2 px-3 text-right font-mono whitespace-nowrap",
                            ev.outflow > 0 ? "text-white/85" : "text-white/30",
                          )}
                        >
                          {ev.outflow > 0 ? fmt(ev.outflow) : "-"}
                        </td>
                        <td
                          className={cn(
                            "py-2 px-3 text-right font-mono whitespace-nowrap",
                            ev.balance < 0 ? "text-danger font-bold" : "text-white/90",
                          )}
                        >
                          {fmt(ev.balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[11px] text-white/45">
              กระแสเงินสดคำนวณก่อนภาษีมูลค่าเพิ่ม และเรียงจ่ายก่อนรับในวันเดียวกันเพื่อประเมินเงินทุนอย่างรอบคอบ
            </p>
          </div>
        )}
      </div>

      {/* 7. ราคากลางงานก่อสร้าง · Factor F (เฉพาะงานภาครัฐ) */}
      {isGov && (
        <div className="pt-2 border-t border-white/10 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <Building2 size={14} className="text-nexus-blue shrink-0" />
                <PillCheckbox
                  checked={input.useFactorF}
                  onChange={(e) => patch({ useFactorF: e.target.checked })}
                  label="คำนวณราคากลางงานก่อสร้าง · Factor F"
                />
              </div>
              <p className="text-[11px] text-white/50 pl-6">
                ใช้เฉพาะงานก่อสร้างหรือปรับปรุงอาคาร ไม่ใช้กับงานซื้อหรือจ้างทั่วไป
              </p>
            </div>
          </div>

          {input.useFactorF && (
            <div className="space-y-3 pl-0 sm:pl-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <FormField
                  label="ค่าครุภัณฑ์จัดซื้อ ปร.2 ก่อนภาษี (บาท)"
                  hint={`เว้นว่าง = ใช้ต้นทุนอุปกรณ์ทั้งหมด (${fmt(ctx.equipCost)}) โดยไม่คูณ Factor F`}
                >
                  <FinanceNumberInput
                    value={input.furnishingCost}
                    min={0}
                    max={1e11}
                    money
                    locale={settings.locale}
                    placeholder={`ว่าง = ${formatAmount(ctx.equipCost, settings.locale)}`}
                    onChange={(v) => patch({ furnishingCost: v })}
                    onEmpty={() => patch({ furnishingCost: null })}
                  />
                </FormField>

                <FormField
                  label="ค่าใช้จ่ายพิเศษ ปร.3 ก่อนภาษี (บาท)"
                  hint="ค่าใช้จ่ายพิเศษตามข้อกำหนดเฉพาะของงานก่อสร้าง"
                >
                  <FinanceNumberInput
                    value={input.specialCost}
                    min={0}
                    max={1e11}
                    money
                    locale={settings.locale}
                    onChange={(v) => patch({ specialCost: v })}
                  />
                </FormField>
              </div>

              {reference && (
                <div className="space-y-2.5">
                  {reference.approximated && (
                    <div className="rounded-xl border border-warning/35 bg-warning/10 p-2.5 text-[12px] text-warning flex items-start gap-2">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                      <span>
                        อัตราเงินล่วงหน้าหรือเงินประกันผลงานที่กรอกไม่อยู่ในตาราง จึงใช้อัตราที่ใกล้ที่สุดแทน
                        (เงินล่วงหน้า {reference.advancePct}% · ประกันผลงาน {reference.retentionPct}%)
                      </span>
                    </div>
                  )}

                  {reference.vatMismatch && (
                    <div className="rounded-xl border border-warning/35 bg-warning/10 p-2.5 text-[12px] text-warning flex items-start gap-2">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                      <span>
                        อัตราภาษีมูลค่าเพิ่มของบริษัท ({ctx.vatRate}%) ไม่ตรงกับตาราง Factor F ({FACTOR_F_SOURCE.vatPct}%)
                        กรุณาตรวจตารางใหม่ก่อนใช้อ้างอิง
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
                      <p className="text-[11px] text-white/50 truncate">
                        ค่างานต้นทุน × {reference.factor.toFixed(4)}
                      </p>
                      <p className="text-[14px] font-mono font-semibold text-white truncate">
                        {fmt(reference.work)}
                      </p>
                      <p className="text-[11px] text-white/45 font-mono truncate">
                        ฐาน {fmt(reference.workCost)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
                      <p className="text-[11px] text-white/50 truncate">ครุภัณฑ์จัดซื้อ ปร.2 รวมภาษี</p>
                      <p className="text-[14px] font-mono font-semibold text-white truncate">
                        {fmt(reference.equipment)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
                      <p className="text-[11px] text-white/50 truncate">ค่าใช้จ่ายพิเศษ ปร.3 รวมภาษี</p>
                      <p className="text-[14px] font-mono font-semibold text-white truncate">
                        {fmt(reference.special)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-nexus-teal/10 border border-nexus-teal/30 min-w-0">
                      <p className="text-[11px] text-nexus-teal/80 truncate">ราคากลางรวม ปร.4 รวมภาษี</p>
                      <p className="text-[14px] font-mono font-bold text-nexus-teal truncate">
                        {fmt(reference.total)}
                      </p>
                    </div>
                  </div>

                  <p className="text-[11px] text-white/45 break-words">
                    ที่มา: {FACTOR_F_SOURCE.title}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 8. ปุ่มใส่ต้นทุนการเงินลงงบโครงการ */}
      {gap !== 0 && onApplyExpenses && (
        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-[12px] text-white/85">
              ต้นทุนการเงินตามแผนต่างจากงบค่าใช้จ่ายปัจจุบัน{" "}
              <span
                className={cn(
                  "font-mono font-bold",
                  gap > 0 ? "text-warning" : "text-nexus-teal",
                )}
              >
                {gap > 0 ? "+" : ""}
                {fmt(gap)}
              </span>
            </p>
            <p className="text-[11px] text-white/45">
              กดเพื่อแทนที่ค่าธรรมเนียมหลักประกัน อากรแสตมป์ และดอกเบี้ยในตารางค่าใช้จ่ายดำเนินงาน (ราคาขายที่ตั้งตามกำไรเป้าหมายอาจเปลี่ยนตาม)
            </p>
          </div>
          <PillButton
            type="button"
            variant="primary"
            onClick={onApplyExpenses}
            className="h-9 px-4 text-xs font-bold shrink-0"
          >
            <Sparkles size={13} className="mr-1.5" /> ใส่ต้นทุนการเงินลงงบโครงการ
          </PillButton>
        </div>
      )}
    </FormCard>
  );
}

/** การ์ดสรุปแผนการเงินแบบอ่านอย่างเดียว สำหรับหน้ารายละเอียดโครงการ (ซ่อนเมื่อไม่มีสิทธิ์เห็นต้นทุน) */
export function ProjectFinanceSummaryCard({
  summary,
  isGov,
  className,
}: {
  summary: ProjectFinanceSummaryData;
  isGov: boolean;
  className?: string;
}) {
  const settings = useCompanySettings();
  const fmt = (n: number) => formatCurrency(n, settings);
  const fmtDate = (d: string) => formatDateKey(d, settings.calendar, settings.locale);

  const row = (label: string, value: React.ReactNode, emphasis?: string) => (
    <div className="flex items-center justify-between gap-3 py-2 border-b border-white/5 last:border-0">
      <span className="text-[12px] text-white/60 min-w-0 break-words">{label}</span>
      <span className={cn("text-[14px] font-mono font-bold shrink-0 text-right", emphasis || "text-white")}>
        {value}
      </span>
    </div>
  );

  return (
    <FormCard
      title="แผนการเงินโครงการ"
      icon={<Landmark size={15} />}
      accent="purple"
      cleanForm={false}
      className={className}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <MetricTile
          label="เงินทุนที่ต้องสำรองสูงสุด"
          value={fmt(summary.peakFunding)}
          sub={summary.peakDate ? `สูงสุดวันที่ ${fmtDate(summary.peakDate)}` : "กระแสเงินสดไม่ติดลบ"}
          tone={summary.peakFunding > 0 ? "warning" : "default"}
        />
        <MetricTile
          label="ต้นทุนการเงินรวม"
          value={fmt(summary.financeCost)}
          sub="หลักประกัน + อากร + ดอกเบี้ย"
        />
        <MetricTile
          label="กำไรหลังต้นทุนการเงิน"
          value={fmt(summary.profit)}
          sub={`อัตรากำไร ${summary.profitPct}% ของราคาขาย`}
          tone={summary.profit < 0 ? "danger" : summary.profit > 0 ? "teal" : "default"}
        />
        <MetricTile
          label="วงเงินหนังสือค้ำประกันสูงสุด"
          value={fmt(summary.peakGuaranteeLine)}
          sub={summary.peakCashHeld > 0 ? `เงินสดค้ำสูงสุด ${fmt(summary.peakCashHeld)}` : "ยอดที่ใช้ซ้อนกันสูงสุด"}
        />
      </div>

      {Array.isArray(summary.warnings) && summary.warnings.length > 0 && (
        <div className="rounded-2xl border border-warning/35 bg-warning/10 p-3 space-y-1.5">
          {summary.warnings.map((w, idx) => (
            <p key={idx} className="text-[12px] text-warning flex items-start gap-2 leading-snug">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">{w}</span>
            </p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-1">
        <div className="rounded-2xl bg-white/[0.02] border border-white/10 p-3.5 space-y-2 min-w-0">
          <p className="text-[12px] font-bold text-white/80 flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-nexus-teal" /> หลักประกันตามแผน
          </p>
          {Array.isArray(summary.guarantees) && summary.guarantees.length > 0 ? (
            <div className="divide-y divide-white/5">
              {summary.guarantees.map((g) => (
                <div key={g.type} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-white truncate">{g.label}</p>
                    <p className="text-[11px] text-white/50 truncate">
                      {GUARANTEE_FORM_LABEL[g.form] || g.form} · {g.percent}% ·{" "}
                      {g.days.toLocaleString(settings.locale)} วัน ({fmtDate(g.from)} – {fmtDate(g.to)})
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[12px] font-mono font-bold text-white">{fmt(g.amount)}</p>
                    <p className="text-[11px] font-mono text-nexus-teal">ค่าธรรมเนียม {fmt(g.fee)}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-white/45">ไม่มีรายการหลักประกันที่ต้องวาง</p>
          )}
        </div>

        <div className="rounded-2xl bg-white/[0.02] border border-white/10 p-3.5 min-w-0">
          <p className="text-[12px] font-bold text-white/80 flex items-center gap-1.5 mb-1">
            <Banknote size={14} className="text-nexus-teal" /> รายละเอียดต้นทุนและค่าปรับ
          </p>
          {row("ค่าธรรมเนียมหลักประกัน", fmt(summary.guaranteeFees))}
          {row("อากรแสตมป์สัญญาจ้าง", fmt(summary.stamp))}
          {row("ดอกเบี้ยเงินทุนหมุนเวียน", fmt(summary.interest))}
          {row("เงินล่วงหน้าก่อนภาษี", fmt(summary.advance))}
          {row("เงินประกันผลงานสะสม", fmt(summary.retention))}
          {row("ภาษีถูกหัก ณ ที่จ่าย (เครดิตภาษี ไม่ใช่ต้นทุน)", fmt(summary.wht))}
          {summary.penaltyPerDay > 0 && row("ค่าปรับล่าช้าต่อวัน", fmt(summary.penaltyPerDay), "text-warning")}
          {summary.daysToZeroProfit > 0 &&
            row("ส่งช้าจนกำไรหมด", `${summary.daysToZeroProfit.toLocaleString(settings.locale)} วัน`)}
          {summary.daysToTerminate > 0 &&
            row("ส่งช้าครบเกณฑ์เลิกสัญญา 10%", `${summary.daysToTerminate.toLocaleString(settings.locale)} วัน`)}
        </div>
      </div>

      {isGov && summary.reference && (
        <div className="rounded-2xl bg-white/[0.02] border border-white/10 p-3.5 space-y-2.5">
          <p className="text-[12px] font-bold text-white/80 flex items-center gap-1.5">
            <Building2 size={14} className="text-nexus-blue" /> ราคากลางงานก่อสร้าง · Factor F
          </p>
          {summary.reference.approximated && (
            <p className="text-[12px] text-warning flex items-start gap-1.5">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>
                ใช้อัตราใกล้เคียงในตาราง (เงินล่วงหน้า {summary.reference.advancePct}% · ประกันผลงาน{" "}
                {summary.reference.retentionPct}%)
              </span>
            </p>
          )}
          {summary.reference.vatMismatch && (
            <p className="text-[12px] text-warning flex items-start gap-1.5">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>อัตราภาษีมูลค่าเพิ่มไม่ตรงกับตาราง Factor F ({FACTOR_F_SOURCE.vatPct}%)</span>
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
              <p className="text-[11px] text-white/50 truncate">
                ค่างานต้นทุน × {summary.reference.factor.toFixed(4)}
              </p>
              <p className="text-[14px] font-mono font-semibold text-white truncate">
                {fmt(summary.reference.work)}
              </p>
              <p className="text-[11px] text-white/45 font-mono truncate">
                ฐาน {fmt(summary.reference.workCost)}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
              <p className="text-[11px] text-white/50 truncate">ครุภัณฑ์จัดซื้อ ปร.2 รวมภาษี</p>
              <p className="text-[14px] font-mono font-semibold text-white truncate">
                {fmt(summary.reference.equipment)}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/10 min-w-0">
              <p className="text-[11px] text-white/50 truncate">ค่าใช้จ่ายพิเศษ ปร.3 รวมภาษี</p>
              <p className="text-[14px] font-mono font-semibold text-white truncate">
                {fmt(summary.reference.special)}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-nexus-teal/10 border border-nexus-teal/30 min-w-0">
              <p className="text-[11px] text-nexus-teal/80 truncate">ราคากลางรวม ปร.4 รวมภาษี</p>
              <p className="text-[14px] font-mono font-bold text-nexus-teal truncate">
                {fmt(summary.reference.total)}
              </p>
            </div>
          </div>
          <p className="text-[11px] text-white/45 break-words">ที่มา: {FACTOR_F_SOURCE.title}</p>
        </div>
      )}
    </FormCard>
  );
}
