"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Calculator,
  Landmark,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Trash2,
  TrendingUp,
} from "lucide-react";
import {
  FormCard,
  FormField,
  PillButton,
  PillInput,
  ReadonlyFieldValue,
  cn,
} from "@/components/ui/Base";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useNumberText } from "@/hooks/useNumberText";
import { formatAmount, formatCurrency } from "@/lib/company-settings";
import {
  DEFAULT_PROFIT_MODE,
  PROFIT_MODES,
  newProfitLoan,
  normalizeProjectProfit,
  pctToRate,
  rateToPct,
  type ProfitEstimateResult,
  type ProfitLoan,
  type ProfitMode,
  type ProjectProfitInput,
} from "@/lib/project-profit";

const MAX_PROFIT_LOANS = 10;

export type ProjectProfitSummaryData = Omit<ProfitEstimateResult, "items" | "errors">;

export interface ProjectProfitCardProps {
  input: ProjectProfitInput;
  result: ProfitEstimateResult;
  defaultBidAmount: number;
  defaultOtherCost: number;
  vatRatePct?: number;
  isCustomized?: boolean;
  onChange: (next: ProjectProfitInput) => void;
  onReset?: () => void;
  className?: string;
}

export interface ProjectProfitSummaryCardProps {
  summary: ProjectProfitSummaryData;
  plan?: ProjectProfitInput | null;
  defaultOtherCost?: number;
  vatRatePct?: number;
  className?: string;
}

function ProfitNumberInput({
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

interface SummarySectionProps {
  summary: ProjectProfitSummaryData;
  mode: ProfitMode;
  onModeChange: (next: ProfitMode) => void;
  negotiationCost: number;
  entertainmentCost: number;
  otherCost: number;
  otherCostFromBudget: boolean;
  vatRatePct?: number;
  fmt: (n: number) => string;
}

function ProfitSummarySection({
  summary,
  mode,
  onModeChange,
  negotiationCost,
  entertainmentCost,
  otherCost,
  otherCostFromBudget,
  vatRatePct,
  fmt,
}: SummarySectionProps) {
  const modeDef = PROFIT_MODES.find((m) => m.code === mode) ?? PROFIT_MODES[0];
  const active = summary[mode];
  const isExcel = mode === "excelCompatible";

  const lineRow = (
    label: React.ReactNode,
    value: React.ReactNode,
    opts?: {
      sub?: React.ReactNode;
      emphasis?: string;
      highlight?: boolean;
      indent?: boolean;
      dividerTop?: boolean;
    },
  ) => (
    <div
      className={cn(
        "flex items-start justify-between gap-3 py-2 border-b border-white/5 last:border-0",
        opts?.dividerTop && "border-t border-white/10 mt-1 pt-2.5",
        opts?.highlight && "px-3 -mx-3 rounded-xl bg-white/[0.03] border-b-0",
      )}
    >
      <div className={cn("min-w-0", opts?.indent && "pl-3")}>
        <p
          className={cn(
            "text-[12px] leading-snug break-words",
            opts?.highlight ? "font-bold text-white" : "text-white/70",
          )}
        >
          {label}
        </p>
        {opts?.sub && <p className="text-[11px] text-white/45 leading-snug break-words mt-0.5">{opts.sub}</p>}
      </div>
      <span
        className={cn(
          "text-[14px] font-mono shrink-0 text-right",
          opts?.highlight ? "font-bold" : "font-semibold",
          opts?.emphasis || "text-white",
        )}
      >
        {value}
      </span>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* 1. ผลลัพธ์เด่นสุด + สลับโหมด */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold text-white/60 flex items-center gap-1.5">
                <TrendingUp size={14} className="text-nexus-teal shrink-0" />
                กำไรประเมิน
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-full border border-white/10 bg-white/[0.04] text-white/65">
                {modeDef.label}
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
              <p
                className={cn(
                  "text-2xl font-mono font-bold truncate",
                  active.estimatedProfit < 0
                    ? "text-danger"
                    : active.estimatedProfit > 0
                      ? "text-nexus-teal"
                      : "text-white",
                )}
                title={fmt(active.estimatedProfit)}
              >
                {fmt(active.estimatedProfit)}
              </p>
              <span
                className={cn(
                  "text-[14px] font-mono font-semibold",
                  active.estimatedProfit < 0 ? "text-danger" : "text-white/75",
                )}
              >
                {active.estimatedProfitPct}% ของราคาขาย
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0" data-compact-controls="">
            {PROFIT_MODES.map((m) => (
              <PillButton
                key={m.code}
                type="button"
                variant={mode === m.code ? "primary" : "glass"}
                onClick={() => onModeChange(m.code)}
                className="h-8 px-3 text-xs font-bold"
              >
                {m.label}
              </PillButton>
            ))}
          </div>
        </div>
        <p className="text-[11px] text-white/50 leading-snug break-words">{modeDef.hint}</p>
      </div>

      {/* 2. ตารางสรุปแบบไล่ลงมา + กล่องแยกเงินทุนสำรองและ VAT */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-3 items-start">
        <div className="rounded-2xl bg-white/[0.02] border border-white/10 px-4 py-3 min-w-0">
          <p className="text-[12px] font-bold text-white/80 mb-1.5">สรุปต้นทุน ค่าใช้จ่าย และกำไร</p>
          {lineRow("ราคาขายก่อน VAT", fmt(summary.sumPrice), { emphasis: "text-nexus-teal" })}
          {lineRow("ต้นทุนรวม", fmt(summary.sumCost))}
          {lineRow("กำไรขั้นต้น", fmt(summary.grossProfit), {
            highlight: true,
            emphasis: summary.grossProfit < 0 ? "text-danger" : "text-white",
            sub: (
              <span className="font-mono">
                Margin {summary.marginPct}% ต่อราคาขาย · Markup {summary.markupPct}% ต่อต้นทุน
              </span>
            ),
          })}
          {lineRow("ค่าค้ำประกัน", fmt(summary.guaranteeInterest), { indent: true })}
          {lineRow("ค่าคอมมิชชั่น", fmt(summary.commission), { indent: true })}
          {lineRow("ต่อรองของแถม", fmt(negotiationCost), { indent: true })}
          {lineRow("ค่ารับรอง", fmt(entertainmentCost), { indent: true })}
          {lineRow("ค่าใช้จ่ายอื่น", fmt(otherCost), {
            indent: true,
            sub: otherCostFromBudget ? "ดึงจากค่าใช้จ่ายดำเนินงานในงบโครงการ" : undefined,
          })}
          {!isExcel && lineRow("ดอกเบี้ยเงินกู้", fmt(summary.totalLoanInterest), { indent: true })}
          {isExcel &&
            lineRow("เงินค้ำประกัน", fmt(summary.guarantee), {
              indent: true,
              sub: "นับรวมในค่าใช้จ่ายเฉพาะโหมดตามไฟล์ Excel เดิม",
            })}
          {lineRow("รวมค่าใช้จ่าย", fmt(active.totalExpense), {
            dividerTop: true,
            emphasis: "text-warning",
          })}
          {isExcel &&
            lineRow("กำไรหลังหักค่าใช้จ่าย", fmt(active.totalProfits), {
              emphasis: active.totalProfits < 0 ? "text-danger" : "text-white",
            })}
          {lineRow("กำไรประเมิน", `${fmt(active.estimatedProfit)} (${active.estimatedProfitPct}%)`, {
            highlight: true,
            dividerTop: true,
            emphasis:
              active.estimatedProfit < 0
                ? "text-danger"
                : active.estimatedProfit > 0
                  ? "text-nexus-teal"
                  : "text-white",
          })}
        </div>

        {/* 3. กล่องแยก "เงินทุนที่ต้องสำรอง (ได้คืน)" และ VAT / ราคาเสนอรวม VAT */}
        <div className="space-y-3 min-w-0">
          <div className="rounded-2xl bg-warning/5 border border-warning/25 p-3.5 space-y-2 min-w-0">
            <p className="text-[12px] font-bold text-warning flex items-center gap-1.5">
              <ShieldCheck size={14} className="shrink-0" />
              <span>เงินทุนที่ต้องสำรอง (ได้คืน)</span>
            </p>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[12px] text-white/65 min-w-0 break-words">เงินค้ำประกัน</span>
              <span className="text-[16px] font-mono font-bold text-warning shrink-0">
                {fmt(summary.guarantee)}
              </span>
            </div>
            <p className="text-[11px] text-white/50 leading-snug break-words">
              วางเป็นหลักประกันและได้คืนเมื่อครบกำหนด จึงไม่นับเป็นค่าใช้จ่ายในโหมดกำไรจริง
            </p>
          </div>

          <div className="rounded-2xl bg-white/[0.02] border border-white/10 p-3.5 space-y-1 min-w-0">
            <p className="text-[12px] font-bold text-white/80 flex items-center gap-1.5 mb-1">
              <Receipt size={14} className="text-nexus-teal shrink-0" />
              <span>ราคาเสนอและภาษี</span>
            </p>
            {lineRow(
              vatRatePct !== undefined ? `ภาษีมูลค่าเพิ่ม ${vatRatePct}%` : "ภาษีมูลค่าเพิ่ม",
              fmt(summary.vatTotal),
            )}
            {lineRow("ราคาเสนอรวม VAT", fmt(summary.offerWithVat), {
              emphasis: "text-nexus-teal",
              highlight: true,
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProjectProfitCard({
  input,
  result,
  defaultBidAmount,
  defaultOtherCost,
  vatRatePct,
  isCustomized = false,
  onChange,
  onReset,
  className,
}: ProjectProfitCardProps) {
  const settings = useCompanySettings();
  const [mode, setMode] = useState<ProfitMode>(DEFAULT_PROFIT_MODE);

  const fmt = (n: number) => formatCurrency(n, settings);
  const effectiveOtherCost = input.otherCost ?? defaultOtherCost;
  const errorEntries = Object.entries(result.errors);

  const patch = (partial: Partial<ProjectProfitInput>) => {
    onChange({ ...input, ...partial });
  };

  const patchLoan = (index: number, partial: Partial<ProfitLoan>) => {
    onChange({
      ...input,
      loans: input.loans.map((l, i) => (i === index ? { ...l, ...partial } : l)),
    });
  };

  const addLoan = () => {
    if (input.loans.length >= MAX_PROFIT_LOANS) return;
    onChange({ ...input, loans: [...input.loans, newProfitLoan()] });
  };

  const removeLoan = (index: number) => {
    onChange({ ...input, loans: input.loans.filter((_, i) => i !== index) });
  };

  return (
    <FormCard
      title="ประเมินต้นทุนและกำไร"
      icon={<Calculator size={15} />}
      accent="emerald"
      className={className}
      headerRight={
        isCustomized && onReset ? (
          <PillButton
            type="button"
            variant="glass"
            onClick={onReset}
            className="h-8 px-3 text-xs font-bold text-white/70"
          >
            <RotateCcw size={13} className="mr-1" /> คืนค่าเริ่มต้น
          </PillButton>
        ) : undefined
      }
    >
      <p className="text-[11px] text-white/50 -mt-1 leading-snug break-words">
        ประเมินแบบเร็วตามไฟล์เดิม · การ์ดแผนการเงินคิดตามวันจริงของสัญญา ตัวเลขอาจต่างกัน
      </p>

      {/* ข้อผิดพลาดข้อมูลนำเข้า */}
      {errorEntries.length > 0 && (
        <div className="rounded-2xl border border-danger/35 bg-danger/10 p-3 space-y-1">
          {errorEntries.map(([key, msg]) => (
            <p key={key} className="text-[12px] text-danger flex items-start gap-2 leading-snug">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">{msg}</span>
            </p>
          ))}
        </div>
      )}

      {/* ส่วนผลลัพธ์ + ตารางสรุป + กล่องเงินทุนสำรองและ VAT */}
      <ProfitSummarySection
        summary={result}
        mode={mode}
        onModeChange={setMode}
        negotiationCost={input.negotiationCost}
        entertainmentCost={input.entertainmentCost}
        otherCost={effectiveOtherCost}
        otherCostFromBudget={input.otherCost === null}
        vatRatePct={vatRatePct ?? settings.vatRate}
        fmt={fmt}
      />

      {/* 4. ช่องกรอกเงื่อนไขและค่าใช้จ่าย */}
      <div className="pt-2 border-t border-white/10 space-y-3">
        <p className="text-[14px] font-semibold text-white/85">ตัวแปรประเมินและค่าใช้จ่าย</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
          <FormField
            label="ราคาตั้ง e-Bidding (บาท)"
            hint={
              defaultBidAmount > 0
                ? `เว้นว่าง = วงเงินงบประมาณ (${fmt(defaultBidAmount)})`
                : "เว้นว่าง = วงเงินงบประมาณ"
            }
            error={result.errors.bidAmount}
          >
            <ProfitNumberInput
              value={input.bidAmount}
              min={0}
              max={1e12}
              money
              locale={settings.locale}
              placeholder={
                defaultBidAmount > 0 ? `ว่าง = ${formatAmount(defaultBidAmount, settings.locale)}` : "0.00"
              }
              onChange={(v) => patch({ bidAmount: v })}
              onEmpty={() => patch({ bidAmount: null })}
            />
          </FormField>

          <FormField label="อัตราเงินค้ำประกัน (%)" error={result.errors.guaranteeRate}>
            <ProfitNumberInput
              value={rateToPct(input.guaranteeRate)}
              min={0}
              max={100}
              locale={settings.locale}
              onChange={(v) => patch({ guaranteeRate: pctToRate(v) })}
            />
          </FormField>

          <FormField label="ดอกเบี้ยค้ำประกัน (% ต่อปี)" error={result.errors.guaranteeInterestRate}>
            <ProfitNumberInput
              value={rateToPct(input.guaranteeInterestRate)}
              min={0}
              max={100}
              locale={settings.locale}
              onChange={(v) => patch({ guaranteeInterestRate: pctToRate(v) })}
            />
          </FormField>

          <FormField label="จำนวนปีค้ำประกัน (ปี)" error={result.errors.guaranteeYears}>
            <ProfitNumberInput
              value={input.guaranteeYears}
              min={0}
              max={30}
              locale={settings.locale}
              onChange={(v) => patch({ guaranteeYears: v })}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
          <FormField
            label="ค่าคอมมิชชั่น (% ของกำไร)"
            hint="ถ้าลงค่าคอมในการ์ดค่าใช้จ่ายการขายแล้ว ไม่ต้องใส่ซ้ำ"
            error={result.errors.commissionRate}
          >
            <ProfitNumberInput
              value={rateToPct(input.commissionRate)}
              min={0}
              max={100}
              locale={settings.locale}
              onChange={(v) => patch({ commissionRate: pctToRate(v) })}
            />
          </FormField>

          <FormField label="ต่อรองของแถม (บาท)" error={result.errors.negotiationCost}>
            <ProfitNumberInput
              value={input.negotiationCost}
              min={0}
              max={1e11}
              money
              locale={settings.locale}
              onChange={(v) => patch({ negotiationCost: v })}
            />
          </FormField>

          <FormField label="ค่ารับรอง (บาท)" error={result.errors.entertainmentCost}>
            <ProfitNumberInput
              value={input.entertainmentCost}
              min={0}
              max={1e11}
              money
              locale={settings.locale}
              onChange={(v) => patch({ entertainmentCost: v })}
            />
          </FormField>

          <FormField
            label="ค่าใช้จ่ายอื่น (บาท)"
            hint={`เว้นว่าง = ค่าใช้จ่ายดำเนินงานในงบ (${fmt(defaultOtherCost)})`}
            error={result.errors.otherCost}
          >
            <ProfitNumberInput
              value={input.otherCost}
              min={0}
              max={1e11}
              money
              locale={settings.locale}
              placeholder={`ว่าง = ${formatAmount(defaultOtherCost, settings.locale)}`}
              onChange={(v) => patch({ otherCost: v })}
              onEmpty={() => patch({ otherCost: null })}
            />
          </FormField>
        </div>
      </div>

      {/* 5. เงินกู้ */}
      <div className="pt-2 border-t border-white/10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[14px] font-semibold text-white/85 min-w-0">
            <Landmark size={14} className="text-nexus-teal shrink-0" />
            <span>
              เงินกู้โครงการ ({input.loans.length}/{MAX_PROFIT_LOANS})
            </span>
          </div>
          <PillButton
            type="button"
            variant="glass"
            disabled={input.loans.length >= MAX_PROFIT_LOANS}
            onClick={addLoan}
            className="h-8 px-3 text-xs font-bold text-nexus-teal border-nexus-teal/30"
          >
            <Plus size={13} className="mr-1" /> เพิ่มเงินกู้
          </PillButton>
        </div>

        {mode === "excelCompatible" && input.loans.length > 0 && (
          <p className="text-[11px] text-warning leading-snug break-words">
            โหมดตามไฟล์ Excel เดิมไม่รวมดอกเบี้ยเงินกู้ไว้ในค่าใช้จ่าย
          </p>
        )}

        {input.loans.length === 0 ? (
          <div className="p-3.5 rounded-2xl border border-dashed border-white/10 text-center text-[12px] text-white/45">
            ยังไม่มีรายการเงินกู้ — กด &ldquo;เพิ่มเงินกู้&rdquo; เพื่อคำนวณดอกเบี้ยเงินกู้ตามจำนวนวัน
          </div>
        ) : (
          <div className="space-y-2.5">
            {input.loans.map((loan, i) => (
              <div
                key={i}
                className="p-3 rounded-2xl bg-white/[0.02] border border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_116px_96px_minmax(0,1.1fr)_minmax(0,1fr)_36px] gap-2.5 items-start"
              >
                <FormField label="ชื่อรายการ">
                  <PillInput
                    value={loan.name}
                    onChange={(e) => patchLoan(i, { name: e.target.value })}
                    placeholder="เช่น เงินกู้หมุนเวียน"
                    className="w-full h-8 text-white"
                  />
                </FormField>

                <FormField label="ธนาคาร">
                  <PillInput
                    value={loan.bank}
                    onChange={(e) => patchLoan(i, { bank: e.target.value })}
                    placeholder="ชื่อธนาคาร"
                    className="w-full h-8 text-white"
                  />
                </FormField>

                <FormField label="ดอกเบี้ย (% ต่อปี)" error={result.errors[`loans.${i}.annualRate`]}>
                  <ProfitNumberInput
                    value={rateToPct(loan.annualRate)}
                    min={0}
                    max={100}
                    locale={settings.locale}
                    onChange={(v) => patchLoan(i, { annualRate: pctToRate(v) })}
                  />
                </FormField>

                <FormField label="จำนวนวัน" error={result.errors[`loans.${i}.days`]}>
                  <ProfitNumberInput
                    value={loan.days}
                    min={0}
                    max={3650}
                    integer
                    locale={settings.locale}
                    onChange={(v) => patchLoan(i, { days: v })}
                  />
                </FormField>

                <FormField label="เงินต้น (บาท)" error={result.errors[`loans.${i}.principal`]}>
                  <ProfitNumberInput
                    value={loan.principal}
                    min={0}
                    max={1e12}
                    money
                    locale={settings.locale}
                    onChange={(v) => patchLoan(i, { principal: v })}
                  />
                </FormField>

                <FormField label="ดอกเบี้ย (บาท)">
                  <ReadonlyFieldValue mono align="right">
                    {fmt(result.loanInterest[i] ?? 0)}
                  </ReadonlyFieldValue>
                </FormField>

                <div data-field-action-align="" className="pt-[22px] flex justify-end lg:justify-center">
                  <PillButton
                    type="button"
                    variant="glass"
                    aria-label="ลบรายการเงินกู้"
                    title="ลบรายการเงินกู้"
                    onClick={() => removeLoan(i)}
                    className="h-8 px-2 text-white/50 hover:text-danger"
                  >
                    <Trash2 size={14} />
                  </PillButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </FormCard>
  );
}

/** การ์ดสรุปประเมินต้นทุนและกำไรแบบอ่านอย่างเดียว สำหรับหน้ารายละเอียดโครงการ (ซ่อนเมื่อไม่มีสิทธิ์เห็นต้นทุน) */
export function ProjectProfitSummaryCard({
  summary,
  plan,
  defaultOtherCost = 0,
  vatRatePct,
  className,
}: ProjectProfitSummaryCardProps) {
  const settings = useCompanySettings();
  const [mode, setMode] = useState<ProfitMode>(DEFAULT_PROFIT_MODE);

  const fmt = (n: number) => formatCurrency(n, settings);
  const normalizedPlan = normalizeProjectProfit(plan);
  const effectiveOtherCost = normalizedPlan.otherCost ?? defaultOtherCost;

  return (
    <FormCard
      title="ประเมินต้นทุนและกำไร"
      icon={<Calculator size={15} />}
      accent="emerald"
      cleanForm={false}
      className={className}
    >
      <p className="text-[11px] text-white/50 -mt-1 leading-snug break-words">
        ประเมินแบบเร็วตามไฟล์เดิม · การ์ดแผนการเงินคิดตามวันจริงของสัญญา ตัวเลขอาจต่างกัน
      </p>

      <ProfitSummarySection
        summary={summary}
        mode={mode}
        onModeChange={setMode}
        negotiationCost={normalizedPlan.negotiationCost}
        entertainmentCost={normalizedPlan.entertainmentCost}
        otherCost={effectiveOtherCost}
        otherCostFromBudget={normalizedPlan.otherCost === null}
        vatRatePct={vatRatePct}
        fmt={fmt}
      />

      {normalizedPlan.loans.length > 0 && (
        <div className="rounded-2xl bg-white/[0.02] border border-white/10 p-3.5 space-y-2 min-w-0">
          <p className="text-[12px] font-bold text-white/80 flex items-center gap-1.5">
            <Landmark size={14} className="text-nexus-teal shrink-0" />
            <span>รายการเงินกู้ ({normalizedPlan.loans.length} รายการ)</span>
          </p>
          <div className="divide-y divide-white/5">
            {normalizedPlan.loans.map((loan, i) => (
              <div key={i} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-white truncate" title={loan.name || "รายการเงินกู้"}>
                    {loan.name || `เงินกู้รายการที่ ${i + 1}`}
                    {loan.bank ? ` · ${loan.bank}` : ""}
                  </p>
                  <p className="text-[11px] text-white/50 truncate">
                    เงินต้น {fmt(loan.principal)} · ดอกเบี้ย {rateToPct(loan.annualRate)}% ต่อปี ·{" "}
                    {loan.days.toLocaleString(settings.locale)} วัน
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[11px] text-white/45">ดอกเบี้ย</p>
                  <p className="text-[12px] font-mono font-bold text-white">
                    {fmt(summary.loanInterest[i] ?? 0)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </FormCard>
  );
}
