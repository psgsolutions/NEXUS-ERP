"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Wallet,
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
import { SmartSelect } from "@/components/ui/SmartComponents";
import { useSystemDialog } from "@/context/DialogContext";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useNumberText } from "@/hooks/useNumberText";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { formatAmount, formatCurrency } from "@/lib/company-settings";
import { toSatang } from "@/lib/money";
import {
  SELLING_COST_BASES,
  SELLING_COST_DECLARATION,
  SELLING_COST_STATUS_LABEL,
  SELLING_COST_TYPES,
  isExternalPayee,
  newSellingCostLine,
  sameSellingCosts,
  sellingCostErrors,
  sellingCostSummary,
  type SellingCostBasis,
  type SellingCostCustomer,
  type SellingCostLine,
  type SellingCostQuote,
  type SellingCostStatus,
  type SellingCostType,
} from "@/lib/selling-costs";

export interface SellingCostHistoryEntry {
  at: string;
  by: string;
  byName?: string;
  action: string;
  total: number;
  items?: { type?: string; payeeName?: string; amount?: number }[];
}

export interface SellingCostsCardProps {
  lines: SellingCostLine[];
  onChange: (lines: SellingCostLine[]) => void;
  quote: SellingCostQuote;
  customer: SellingCostCustomer;
  status?: SellingCostStatus;
  history?: SellingCostHistoryEntry[];
  canApprove?: boolean;
  savedLines?: SellingCostLine[];
  savedTotal?: number | null;
  loadState?: "loading" | "loaded" | "error";
  loadError?: string;
  onRetry?: () => void;
  readOnly?: boolean;
  standaloneSave?: boolean;
  onSaveStandalone?: () => Promise<void>;
  savingStandalone?: boolean;
  onApprove?: (expectedTotal: number) => Promise<void>;
  approving?: boolean;
  className?: string;
}

const MAX_LINES = 30;

const HISTORY_ACTION_LABEL: Record<string, string> = {
  SAVE: "บันทึก",
  APPROVE: "อนุมัติ",
  RECALCULATE: "คำนวณใหม่ตามราคาใบ",
  REVISION: "ยกมาจากฉบับก่อน",
};

const STATUS_BADGE_CLASS: Record<SellingCostStatus, string> = {
  NONE: "bg-white/5 text-white/60 border-white/15",
  PENDING: "bg-warning/15 text-warning border-warning/35",
  APPROVED: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
};

function makeLineId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function SellingCostValueInput({
  value,
  basis,
  locale,
  disabled,
  invalid,
  onChange,
}: {
  value: number;
  basis: SellingCostBasis;
  locale: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (n: number) => void;
}) {
  const inputProps = useNumberText({
    value,
    min: 0,
    format: basis === "AMOUNT" ? (n) => formatAmount(n, locale) : undefined,
    onType: onChange,
  });

  return (
    <PillInput
      {...inputProps}
      disabled={disabled}
      placeholder={basis === "AMOUNT" ? "0.00" : "0"}
      data-invalid={invalid ? "true" : undefined}
      className="w-full h-8 text-right font-mono text-white"
    />
  );
}

export function SellingCostsCard({
  lines,
  onChange,
  quote,
  customer,
  status = "NONE",
  history = [],
  canApprove = false,
  savedLines,
  savedTotal,
  loadState = "loaded",
  loadError = "",
  onRetry,
  readOnly = false,
  standaloneSave = false,
  onSaveStandalone,
  savingStandalone = false,
  onApprove,
  approving = false,
  className,
}: SellingCostsCardProps) {
  const { showAlert, showConfirm } = useSystemDialog();
  const settings = useCompanySettings();
  const { data: users = [], loading: usersLoading } = useRealtimeCollection<any>("users");
  const [showHistory, setShowHistory] = useState(false);

  const staffOptions = useMemo(() => {
    const selectedIds = new Set(lines.filter((l) => l.type === "STAFF_COMMISSION" && l.payeeId).map((l) => l.payeeId));
    return users
      .filter((u: any) => selectedIds.has(u.id) || !u.status || String(u.status).toUpperCase() === "ACTIVE")
      .map((u: any) => {
        const label = String(u?.displayName || u?.name || u?.email || u?.id || "ไม่ระบุชื่อ");
        return {
          value: String(u.id),
          label,
          description: u?.email && u.email !== label ? String(u.email) : undefined,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label, settings.locale));
  }, [users, lines, settings.locale]);

  const staffLabelById = useMemo(
    () => new Map(staffOptions.map((o) => [o.value, o.label])),
    [staffOptions],
  );

  // เติมชื่อผู้รับของลูกค้าและพนักงานเพื่อให้ยอดต่อผู้รับ (byPayee) ตรงกับฝั่งเซิร์ฟเวอร์ตั้งแต่ก่อนบันทึก
  const effectiveLines = useMemo<SellingCostLine[]>(
    () =>
      lines.map((l) => {
        if (l.type === "CUSTOMER_REBATE") {
          return {
            ...l,
            payeeId: customer.id || "",
            payeeName: customer.name || "",
            payeeTaxId: customer.taxId || "",
          };
        }
        if (l.type === "STAFF_COMMISSION" && l.payeeId && !l.payeeName) {
          return { ...l, payeeName: staffLabelById.get(l.payeeId) || "" };
        }
        return l;
      }),
    [lines, customer, staffLabelById],
  );

  const errors = useMemo(
    () => sellingCostErrors(effectiveLines, customer),
    [effectiveLines, customer],
  );
  const errorCount = Object.keys(errors).length;

  const summary = useMemo(
    () => sellingCostSummary(effectiveLines, quote),
    [effectiveLines, quote],
  );

  const computedById = useMemo(
    () => new Map(summary.lines.map((l) => [l.id, l])),
    [summary.lines],
  );

  const hasUnsavedChanges = useMemo(() => {
    if (savedLines !== undefined && !sameSellingCosts(savedLines, lines)) return true;
    if (savedTotal !== undefined && savedTotal !== null && toSatang(summary.total) !== toSatang(savedTotal)) return true;
    return false;
  }, [savedLines, lines, savedTotal, summary.total]);

  const canClickApprove =
    Boolean(onApprove) &&
    canApprove &&
    status === "PENDING" &&
    !readOnly &&
    loadState === "loaded" &&
    !hasUnsavedChanges &&
    errorCount === 0;

  const handleAddLine = () => {
    if (readOnly || lines.length >= MAX_LINES) return;
    onChange([...lines, newSellingCostLine(makeLineId(), "STAFF_COMMISSION", settings.whtRates)]);
  };

  const handleTypeChange = (id: string, nextType: SellingCostType) => {
    onChange(lines.map((l) => (l.id === id ? newSellingCostLine(l.id, nextType, settings.whtRates) : l)));
  };

  const updateLine = (id: string, patch: Partial<SellingCostLine>) => {
    onChange(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLine = (id: string) => {
    onChange(lines.filter((l) => l.id !== id));
  };

  const handleStandaloneSaveClick = async () => {
    if (!onSaveStandalone || readOnly) return;
    if (errorCount > 0) {
      await showAlert("กรุณาแก้ไขรายการค่าใช้จ่ายการขายที่มีข้อผิดพลาดก่อนบันทึก", "ข้อมูลไม่ครบถ้วน", "warning");
      return;
    }
    await onSaveStandalone();
  };

  const handleApproveClick = async () => {
    if (!onApprove || !canClickApprove) return;
    const confirmed = await showConfirm(
      `ยืนยันอนุมัติค่าใช้จ่ายการขายรวม ${formatCurrency(summary.total, settings)} หรือไม่?`,
      "ยืนยันการอนุมัติ",
    );
    if (!confirmed) return;
    await onApprove(summary.total);
  };

  const headerRight = (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={cn(
          "px-2.5 py-0.5 rounded-full border text-[11px] font-bold whitespace-nowrap",
          STATUS_BADGE_CLASS[status],
        )}
      >
        {SELLING_COST_STATUS_LABEL[status]}
      </span>
      {!readOnly && loadState === "loaded" && (
        <PillButton
          type="button"
          variant="glass"
          onClick={handleAddLine}
          disabled={lines.length >= MAX_LINES}
          className="h-8 px-3 text-xs font-bold text-nexus-teal border-nexus-teal/30"
        >
          <Plus size={13} className="mr-1" /> เพิ่มรายการ
        </PillButton>
      )}
    </div>
  );

  return (
    <FormCard
      title="ค่าใช้จ่ายการขาย (ภายใน)"
      icon={<Wallet size={16} className="text-amber-400" />}
      accent="amber"
      headerRight={headerRight}
      className={className}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-white/55">
        <span className="flex items-center gap-1.5 min-w-0">
          <Lock size={12} className="text-amber-400/80 shrink-0" />
          <span className="break-words">
            ข้อมูลภายในสำหรับผู้มีสิทธิ์ดูต้นทุนเท่านั้น ไม่แสดงในเอกสารลูกค้า PDF หรือลิงก์แชร์
          </span>
        </span>
        {readOnly && (
          <span className="text-[11px] font-bold text-white/50 whitespace-nowrap">ดูได้อย่างเดียว</span>
        )}
      </div>

      {loadState === "loading" && (
        <div className="p-4 rounded-2xl border border-white/10 bg-white/[0.02] text-center text-xs text-white/60">
          กำลังโหลดข้อมูลค่าใช้จ่ายการขาย...
        </div>
      )}

      {loadState === "error" && (
        <div className="p-4 rounded-2xl border border-danger/35 bg-danger/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-danger min-w-0">
            <AlertTriangle size={15} className="shrink-0" />
            <span className="break-words">{loadError || "โหลดข้อมูลค่าใช้จ่ายการขายไม่สำเร็จ"}</span>
          </div>
          {onRetry && (
            <PillButton
              type="button"
              variant="warning"
              onClick={onRetry}
              className="h-8 px-3 text-xs font-bold shrink-0"
            >
              <RefreshCw size={13} className="mr-1.5" /> ลองใหม่
            </PillButton>
          )}
        </div>
      )}

      {loadState === "loaded" && (
        <div className="space-y-3">
          {lines.length === 0 ? (
            <div className="p-4 rounded-2xl border border-dashed border-white/10 text-center text-xs text-white/45">
              ยังไม่มีรายการค่าใช้จ่ายการขาย (ค่าคอมพนักงานขาย ค่านายหน้า ส่วนแบ่งพาร์ตเนอร์ หรือเงินคืนลูกค้า)
            </div>
          ) : (
            <div className="space-y-2.5">
              {lines.map((line) => {
                const typeDef = SELLING_COST_TYPES.find((t) => t.value === line.type);
                const external = isExternalPayee(line.type);
                const computed = computedById.get(line.id);
                const lineErr = errors[line.id];
                const whtOptions = Array.from(new Set([...settings.whtRates, line.whtRate])).sort((a, b) => a - b);

                return (
                  <div
                    key={line.id}
                    className={cn(
                      "p-3 rounded-2xl border space-y-2.5 transition-colors",
                      lineErr
                        ? "border-danger/35 bg-danger/[0.04]"
                        : "border-white/10 bg-white/[0.02]",
                    )}
                  >
                    <div
                      className={cn(
                        "grid grid-cols-1 sm:grid-cols-2 gap-2 items-start",
                        readOnly
                          ? "lg:grid-cols-[minmax(155px,1.2fr)_minmax(170px,1.35fr)_minmax(135px,1fr)_minmax(96px,0.75fr)_minmax(115px,0.9fr)]"
                          : "lg:grid-cols-[minmax(155px,1.2fr)_minmax(170px,1.35fr)_minmax(135px,1fr)_minmax(96px,0.75fr)_minmax(115px,0.9fr)_34px]",
                      )}
                    >
                      <FormField label="ประเภท" required hint={typeDef?.hint}>
                        <PillSelect
                          value={line.type}
                          onChange={(e) => {
                            const v = e.target.value as SellingCostType;
                            if (v) handleTypeChange(line.id, v);
                          }}
                          disabled={readOnly}
                          aria-label="ประเภทค่าใช้จ่ายการขาย"
                          className="w-full h-8 text-white"
                        >
                          {!line.type && <option value="">เลือกประเภท...</option>}
                          {SELLING_COST_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </PillSelect>
                      </FormField>

                      {line.type === "STAFF_COMMISSION" && (
                        <FormField label="ผู้รับ" required>
                          <SmartSelect
                            value={line.payeeId}
                            onChange={(uid) =>
                              updateLine(line.id, {
                                payeeId: uid,
                                payeeName: staffLabelById.get(uid) || "",
                              })
                            }
                            options={staffOptions}
                            placeholder={usersLoading ? "กำลังโหลดรายชื่อพนักงาน..." : "เลือกพนักงาน..."}
                            allowCustom={false}
                            searchable={true}
                            disabled={readOnly}
                            className="w-full"
                            inputClassName="h-8 text-[14px] font-medium"
                          />
                        </FormField>
                      )}

                      {external && (
                        <FormField label="ชื่อผู้รับ" required>
                          <PillInput
                            type="text"
                            value={line.payeeName}
                            onChange={(e) => updateLine(line.id, { payeeName: e.target.value })}
                            placeholder="ชื่อบุคคลหรือบริษัทผู้รับ"
                            disabled={readOnly}
                            className="w-full h-8 text-white"
                          />
                        </FormField>
                      )}

                      {line.type === "CUSTOMER_REBATE" && (
                        <FormField label="ผู้รับ">
                          <ReadonlyFieldValue
                            tone={customer.name ? "default" : "muted"}
                            title={customer.name || "ยังไม่ได้เลือกลูกค้าในใบเสนอราคา"}
                          >
                            {customer.name || "ยังไม่ได้เลือกลูกค้า"}
                          </ReadonlyFieldValue>
                        </FormField>
                      )}

                      {!line.type && (
                        <FormField label="ผู้รับ">
                          <ReadonlyFieldValue tone="muted">เลือกประเภทก่อน</ReadonlyFieldValue>
                        </FormField>
                      )}

                      <FormField label="คิดจาก">
                        <PillSelect
                          value={line.basis}
                          onChange={(e) => updateLine(line.id, { basis: e.target.value as SellingCostBasis })}
                          disabled={readOnly}
                          aria-label="ฐานการคำนวณ"
                          className="w-full h-8 text-white"
                        >
                          {SELLING_COST_BASES.map((b) => (
                            <option key={b.value} value={b.value}>
                              {b.label}
                            </option>
                          ))}
                        </PillSelect>
                      </FormField>

                      <FormField
                        label="จำนวน"
                        unit={line.basis === "AMOUNT" ? "(บาท)" : "(%)"}
                        required
                      >
                        <SellingCostValueInput
                          value={line.value}
                          basis={line.basis}
                          locale={settings.locale}
                          disabled={readOnly}
                          invalid={Boolean(lineErr && (!(line.value > 0) || (line.basis !== "AMOUNT" && line.value > 100)))}
                          onChange={(n) => updateLine(line.id, { value: n })}
                        />
                      </FormField>

                      <FormField
                        label="ยอดเงิน"
                        unit="(บาท)"
                        hint={
                          computed && computed.whtAmount > 0
                            ? `หัก ${line.whtRate}% · สุทธิ ${formatAmount(computed.netPay, settings.locale)}`
                            : undefined
                        }
                      >
                        <ReadonlyFieldValue align="right" mono tone="teal">
                          {formatAmount(computed?.amount ?? 0, settings.locale)}
                        </ReadonlyFieldValue>
                      </FormField>

                      {!readOnly && (
                        <div data-field-action-align="" className="pt-[22px] flex justify-end">
                          <PillButton
                            type="button"
                            variant="ghost"
                            onClick={() => removeLine(line.id)}
                            title="ลบรายการ"
                            aria-label="ลบรายการค่าใช้จ่ายการขาย"
                            className="h-8 w-8 p-0 text-white/45 hover:text-danger justify-center"
                          >
                            <Trash2 size={14} />
                          </PillButton>
                        </div>
                      )}
                    </div>

                    {external && (
                      <div className="space-y-2 pt-1 border-t border-white/5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-start">
                          <FormField label="เลขผู้เสียภาษี" unit="(13 หลัก)" required className="lg:col-span-3">
                            <PillInput
                              type="text"
                              value={line.payeeTaxId}
                              onChange={(e) =>
                                updateLine(line.id, {
                                  payeeTaxId: e.target.value.replace(/\D/g, "").slice(0, 13),
                                })
                              }
                              placeholder="เลขผู้เสียภาษี 13 หลัก"
                              disabled={readOnly}
                              className="w-full h-8 font-mono text-white"
                            />
                          </FormField>

                          <FormField label="หัก ณ ที่จ่าย" className="lg:col-span-2">
                            <PillSelect
                              noUsageSort
                              value={String(line.whtRate)}
                              onChange={(e) => updateLine(line.id, { whtRate: Number(e.target.value) || 0 })}
                              disabled={readOnly}
                              aria-label="อัตราหัก ณ ที่จ่าย"
                              className="w-full h-8 font-mono text-white"
                            >
                              {whtOptions.map((r) => (
                                <option key={r} value={String(r)}>
                                  {r === 0 ? "ไม่หัก (0%)" : `${r}%`}
                                </option>
                              ))}
                            </PillSelect>
                          </FormField>

                          <FormField label="เลขที่ข้อตกลง" required className="lg:col-span-3">
                            <PillInput
                              type="text"
                              value={line.agreementRef}
                              onChange={(e) => updateLine(line.id, { agreementRef: e.target.value })}
                              placeholder="เลขที่สัญญาหรือข้อตกลง"
                              disabled={readOnly}
                              className="w-full h-8 font-mono text-white"
                            />
                          </FormField>

                          <FormField label="หมายเหตุ" className="lg:col-span-4">
                            <PillInput
                              type="text"
                              value={line.note}
                              onChange={(e) => updateLine(line.id, { note: e.target.value })}
                              placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)"
                              disabled={readOnly}
                              className="w-full h-8 text-white"
                            />
                          </FormField>
                        </div>

                        <div className="pl-1 pt-0.5">
                          <PillCheckbox
                            label={SELLING_COST_DECLARATION}
                            checked={line.declared}
                            onChange={(e) => updateLine(line.id, { declared: e.target.checked })}
                            disabled={readOnly}
                            className="text-[12px] text-white/80"
                          />
                        </div>
                      </div>
                    )}

                    {line.type === "CUSTOMER_REBATE" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-start pt-1 border-t border-white/5">
                        <FormField label="เลขที่ข้อตกลง" required className="lg:col-span-5">
                          <PillInput
                            type="text"
                            value={line.agreementRef}
                            onChange={(e) => updateLine(line.id, { agreementRef: e.target.value })}
                            placeholder="เลขที่สัญญาหรือข้อตกลงคืนเงิน"
                            disabled={readOnly}
                            className="w-full h-8 font-mono text-white"
                          />
                        </FormField>
                        <FormField label="หมายเหตุ" className="lg:col-span-7">
                          <PillInput
                            type="text"
                            value={line.note}
                            onChange={(e) => updateLine(line.id, { note: e.target.value })}
                            placeholder="เงื่อนไขการคืนเงิน (ออกเป็นใบลดหนี้)"
                            disabled={readOnly}
                            className="w-full h-8 text-white"
                          />
                        </FormField>
                      </div>
                    )}

                    {line.type === "STAFF_COMMISSION" && (
                      <div className="pt-1 border-t border-white/5">
                        <FormField label="หมายเหตุ">
                          <PillInput
                            type="text"
                            value={line.note}
                            onChange={(e) => updateLine(line.id, { note: e.target.value })}
                            placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)"
                            disabled={readOnly}
                            className="w-full h-8 text-white"
                          />
                        </FormField>
                      </div>
                    )}

                    {lineErr && (
                      <p className="flex items-center gap-1.5 text-[12px] font-semibold text-rose-400 pt-0.5 break-words">
                        <AlertTriangle size={13} className="shrink-0" />
                        <span>{lineErr}</span>
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {summary.warning && (
            <div className="p-3 rounded-2xl border border-danger/35 bg-danger/10 text-danger text-xs font-bold flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" />
              <span className="break-words">{summary.warning}</span>
            </div>
          )}

          {/* ท้ายการ์ด: กำไรขั้นต้น → หักค่าใช้จ่ายการขาย → กำไรหลังหัก */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
            <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/10 min-w-0">
              <p className="text-[11px] font-semibold text-white/55">กำไรขั้นต้น</p>
              <p className="text-[15px] font-mono font-bold text-white truncate">
                {formatCurrency(summary.grossProfit, settings)}{" "}
                <span className="text-xs text-white/65">({summary.grossProfitPercent}%)</span>
              </p>
              <p className="text-[11px] text-white/45 font-mono truncate">
                ขายก่อน VAT {formatAmount(summary.revenue, settings.locale)} · ทุน {formatAmount(summary.cost, settings.locale)}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/10 min-w-0">
              <p className="text-[11px] font-semibold text-white/55">หักค่าใช้จ่ายการขาย</p>
              <p className="text-[15px] font-mono font-bold text-amber-300 truncate">
                {summary.total > 0 ? `-${formatCurrency(summary.total, settings)}` : formatCurrency(0, settings)}
              </p>
              <p className="text-[11px] text-white/45 truncate">{lines.length} รายการ</p>
            </div>

            <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/10 min-w-0">
              <p className="text-[11px] font-semibold text-white/55">กำไรหลังหักค่าใช้จ่ายการขาย</p>
              <p
                className={cn(
                  "text-[15px] font-mono font-bold truncate",
                  summary.netProfit < 0
                    ? "text-danger"
                    : summary.netProfit > 0
                      ? "text-emerald-400"
                      : "text-white/80",
                )}
              >
                {formatCurrency(summary.netProfit, settings)}{" "}
                <span className="text-xs opacity-80">({summary.netProfitPercent}%)</span>
              </p>
              <p className="text-[11px] text-white/45 truncate">ไม่รวมรายการทางเลือก</p>
            </div>
          </div>

          {summary.byPayee.length > 0 && (
            <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/10 space-y-1.5">
              <p className="text-[12px] font-semibold text-white/60">ยอดรวมต่อผู้รับ</p>
              <div className="divide-y divide-white/5">
                {summary.byPayee.map((g, idx) => (
                  <div
                    key={g.key || `payee-${idx}`}
                    className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-white/90 truncate min-w-0 max-w-full">
                      {g.payeeName || "ยังไม่ระบุผู้รับ"}
                    </span>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-right shrink-0">
                      <span className="font-bold text-white">
                        {formatAmount(g.amount, settings.locale)} บาท
                      </span>
                      {g.whtAmount > 0 && (
                        <span className="text-white/60">
                          หัก ณ ที่จ่าย {formatAmount(g.whtAmount, settings.locale)} · สุทธิ{" "}
                          {formatAmount(g.netPay, settings.locale)} บาท
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!readOnly && (standaloneSave || (canApprove && status === "PENDING")) && (
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-white/10">
              {hasUnsavedChanges && (
                <span className="text-[12px] text-warning/80 mr-auto">
                  {canApprove && status === "PENDING"
                    ? "มีรายการแก้ไขค้าง — บันทึกก่อนอนุมัติ"
                    : "มีการแก้ไขที่ยังไม่ได้บันทึก"}
                </span>
              )}

              {standaloneSave && onSaveStandalone && (
                <PillButton
                  type="button"
                  variant="save"
                  onClick={handleStandaloneSaveClick}
                  disabled={savingStandalone || !hasUnsavedChanges}
                  className="h-8 px-4 text-xs font-bold"
                >
                  <Save size={13} className="mr-1.5" />
                  {savingStandalone ? "กำลังบันทึก..." : "บันทึกค่าใช้จ่ายการขาย"}
                </PillButton>
              )}

              {canClickApprove && (
                <PillButton
                  type="button"
                  variant="confirm"
                  onClick={handleApproveClick}
                  disabled={approving}
                  className="h-8 px-4 text-xs font-bold"
                >
                  <CheckCircle2 size={13} className="mr-1.5" />
                  {approving ? "กำลังอนุมัติ..." : "อนุมัติ"}
                </PillButton>
              )}
            </div>
          )}

          {history.length > 0 && (
            <div className="pt-1 border-t border-white/10">
              <PillButton
                type="button"
                variant="ghost"
                onClick={() => setShowHistory((v) => !v)}
                className="h-8 px-2.5 text-xs text-white/60 hover:text-white"
              >
                <History size={13} className="mr-1.5" />
                ประวัติการแก้ไขและอนุมัติ ({history.length})
                {showHistory ? <ChevronUp size={13} className="ml-1" /> : <ChevronDown size={13} className="ml-1" />}
              </PillButton>
              {showHistory && (
                <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {[...history].reverse().map((entry, idx) => (
                    <div
                      key={`${entry.at}-${idx}`}
                      className="px-3 py-2 rounded-xl bg-white/[0.02] border border-white/5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-bold text-white/85">
                          {HISTORY_ACTION_LABEL[entry.action] || entry.action}
                        </span>
                        <span className="text-white/55 truncate">{entry.byName || entry.by}</span>
                        {entry.at && (
                          <span className="text-white/40 font-mono text-[11px]">
                            {new Date(entry.at).toLocaleString(settings.locale)}
                          </span>
                        )}
                      </div>
                      <span className="font-mono font-bold text-white/80 shrink-0">
                        {formatCurrency(entry.total, settings)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </FormCard>
  );
}
