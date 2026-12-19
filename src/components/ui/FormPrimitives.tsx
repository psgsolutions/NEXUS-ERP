"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { PillButton, cn, nodeText } from "./Base";
import { CopyButton } from "./MicroInteractions";
import { OverflowTip, useOverflowTip } from "./OverflowTip";

export type FormCardAccent = "teal" | "blue" | "purple" | "emerald" | "amber" | "warning" | "rose";

const ACCENT_BORDER: Record<FormCardAccent, string> = {
  teal: "border-l-nexus-teal",
  blue: "border-l-nexus-blue",
  purple: "border-l-purple-500",
  emerald: "border-l-emerald-500",
  amber: "border-l-amber-500",
  warning: "border-l-warning",
  rose: "border-l-rose-500",
};

export interface FormCardProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  /** ชื่อหัวการ์ด — ถ้าส่งจะแสดงแถบหัวการ์ดมาตรฐานพร้อมเส้นคั่น */
  title?: React.ReactNode;
  /** ไอคอนหน้าชื่อการ์ด */
  icon?: React.ReactNode;
  /** ป้ายสถานะ รหัส หรือปุ่มย่อยฝั่งขวาของหัวการ์ด */
  headerRight?: React.ReactNode;
  /** สีแถบขอบซ้าย 4px ตามหมวดข้อมูล (ค่าเริ่มต้น teal) */
  accent?: FormCardAccent;
  /** เปิดโหมดฟอร์มไร้กรอบ + ลาเบล 11px / ข้อมูล 15px (ปิดเมื่อใช้ห่อตารางรายการ) */
  cleanForm?: boolean;
  /** เปิดให้พับเก็บเนื้อหาการ์ดได้ (opt-in · ค่าเริ่มต้น false) */
  collapsible?: boolean;
  /** เริ่มต้นแบบพับเก็บเมื่อใช้ collapsible (uncontrolled) */
  defaultCollapsed?: boolean;
  /** ควบคุมสถานะพับเก็บจากภายนอก (controlled) */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** ข้อความสรุปสั้น ๆ บนหัวการ์ดเมื่อพับเก็บอยู่ */
  collapsedSummary?: React.ReactNode;
  headerClassName?: string;
}

/**
 * การ์ดฟอร์มมาตรฐานของ NEXUS ERP (ต้นแบบจากหน้าสร้างใบเสนอราคา)
 * - โหมด cleanForm เปิดเป็นค่าเริ่มต้น: ช่องที่มีค่าแล้วไร้กรอบ 3 ด้าน + เส้นใต้บาง, ช่องว่างกรอบแคปซูลจาง, ชี้/โฟกัสกรอบเต็ม
 * - ข้อมูลในการ์ด 15px font-semibold สูง 32px คงที่ทั้งโหมดอ่านและแก้
 * - รองรับ collapsible แบบ opt-in พร้อมสรุปสั้น ๆ บนหัวการ์ดตอนพับ
 */
export function FormCard({
  title,
  icon,
  headerRight,
  accent = "teal",
  cleanForm = true,
  collapsible = false,
  defaultCollapsed = false,
  collapsed: collapsedProp,
  onCollapsedChange,
  collapsedSummary,
  className,
  headerClassName,
  children,
  ...rest
}: FormCardProps) {
  const isWarning = accent === "warning";
  const [innerCollapsed, setInnerCollapsed] = useState(defaultCollapsed);
  const isCollapsed = collapsible ? (collapsedProp ?? innerCollapsed) : false;
  const toggleCollapsed = () => {
    if (!collapsible) return;
    const next = !isCollapsed;
    if (collapsedProp === undefined) setInnerCollapsed(next);
    onCollapsedChange?.(next);
  };
  return (
    <div
      {...rest}
      data-collapsed={collapsible ? (isCollapsed ? "true" : "false") : undefined}
      className={cn(
        cleanForm && "nexus-clean-form",
        "min-w-0 bg-neutral-900/90 border rounded-3xl overflow-visible shadow-2xl p-4 border-l-4 transition-colors",
        !isCollapsed && "space-y-3",
        isWarning
          ? "border-warning/25 hover:border-warning/40"
          : "border-white/15 hover:border-white/25",
        ACCENT_BORDER[accent],
        className
      )}
    >
      {(title !== undefined || headerRight !== undefined || collapsible) && (
        <div
          className={cn(
            "flex items-center justify-between gap-2",
            !isCollapsed && cn("border-b pb-2", isWarning ? "border-warning/20" : "border-white/10"),
            headerClassName
          )}
        >
          {collapsible ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-expanded={!isCollapsed}
              className="mi-focus flex items-center gap-2 min-w-0 flex-1 text-left rounded-lg py-0.5 -mx-1 px-1 hover:bg-white/[0.03] transition-colors"
            >
              <ChevronDown
                size={16}
                aria-hidden="true"
                className={cn(
                  "shrink-0 text-white/55 transition-transform duration-150",
                  isCollapsed && "-rotate-90"
                )}
              />
              {icon && <span className={cn("shrink-0 flex items-center", isWarning ? "text-warning" : "text-white/75")}>{icon}</span>}
              {title !== undefined && (
                <span className={cn("text-base font-semibold truncate", isWarning ? "text-warning" : "text-white/85")}>
                  {title}
                </span>
              )}
              {isCollapsed && collapsedSummary !== undefined && (
                <span className="text-[12px] font-medium text-white/50 truncate ml-1">
                  {collapsedSummary}
                </span>
              )}
            </button>
          ) : title !== undefined ? (
            <h3
              className={cn(
                "text-base font-semibold flex items-center gap-2 min-w-0 truncate",
                isWarning ? "text-warning" : "text-white/85"
              )}
            >
              {icon && <span className="shrink-0 flex items-center">{icon}</span>}
              <span className="truncate">{title}</span>
            </h3>
          ) : (
            <span />
          )}
          {headerRight !== undefined && (
            <div data-compact-controls="" className="flex items-center gap-1.5 shrink-0 max-w-full min-w-0">
              {headerRight}
            </div>
          )}
        </div>
      )}
      {!isCollapsed && children}
    </div>
  );
}

export interface FormFieldProps {
  /** ป้ายชื่อช่อง (11px สีจาง เยื้องให้ตรงแนวข้อมูล 15px) — รองรับเครื่องหมาย * ท้ายข้อความหรือ prop required */
  label: React.ReactNode;
  /** หน่วยต่อท้ายป้าย เช่น "(บาท/ขด)" — ไม่ถูกตัดหายเมื่อช่องแคบ (ถ้าไม่ส่ง จะแยกวงเล็บหน่วยท้าย label ให้อัตโนมัติ) */
  unit?: React.ReactNode;
  required?: boolean;
  /** ไอคอนคำอธิบายเพิ่มเติมข้างลาเบล เช่น <InfoTip text="..." /> */
  tip?: React.ReactNode;
  /** ปุ่มย่อยหรือสถานะขวาบนของลาเบล เช่น "กำลังโหลด..." หรือ "ใช้ที่อยู่เปิดบิล" */
  action?: React.ReactNode;
  /** ข้อความอธิบายเสริมใต้ช่อง (ซ่อนอัตโนมัติเมื่อมี error) */
  hint?: React.ReactNode;
  /** ข้อความผิดพลาดใต้ช่อง (แสดงแทน hint) */
  error?: React.ReactNode;
  htmlFor?: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

/** แยกวงเล็บหน่วยท้ายชื่อช่อง เช่น "ราคาขาย (บาท/ขด)" เพื่อให้ชื่อช่องตัดด้วย … แทนที่จะตัดหน่วยหาย */
export function splitLabelUnit(label: string): { text: string; unit: string | null } {
  const trimmed = label.trim();
  const match = trimmed.match(/^(.+?)\s*(\([^(),·]{1,24}\))$/);
  if (!match) return { text: trimmed, unit: null };
  return { text: match[1].trimEnd(), unit: match[2] };
}

/**
 * ช่องกรอกมาตรฐานภายใน FormCard (กฎแยกสายตา 1ก + 2ก + แนวแถวคงที่)
 * - แถวหัวช่องสูงคงที่ h-5 (20px) ทั้งแบบมีและไม่มี action/tip เพื่อให้ช่องในแถว items-start ตรงระดับเดียวกันเสมอ
 * - ลาเบลบรรทัดเดียว ตัดด้วย … พร้อมชี้ดูข้อความเต็มผ่าน OverflowTip และแยกหน่วยท้ายป้ายไม่ให้ถูกตัดหาย
 * - ใต้ช่องแสดงอย่างเดียว: มี error แสดง error แทน hint ด้วยขนาดและระยะเท่ากัน
 */
export function FormField({
  label,
  unit,
  required,
  tip,
  action,
  hint,
  error,
  htmlFor,
  className,
  style,
  children,
}: FormFieldProps) {
  const labelAnchorRef = useRef<HTMLLabelElement>(null);
  const labelTextRef = useRef<HTMLSpanElement>(null);
  const labelTip = useOverflowTip(labelTextRef);
  const [overflowText, setOverflowText] = useState("");

  let renderedLabel: React.ReactNode = label;
  let renderedUnit: React.ReactNode = unit;
  let showRequired = Boolean(required);

  if (typeof label === "string") {
    let working = label.trim();
    if (working.endsWith("*")) {
      showRequired = true;
      working = working.slice(0, -1).trimEnd();
    }
    if (renderedUnit === undefined) {
      const split = splitLabelUnit(working);
      renderedLabel = split.text;
      renderedUnit = split.unit ?? undefined;
    } else {
      renderedLabel = working;
    }
  }

  const handleLabelEnter = () => {
    labelTip.onMouseEnter();
    const el = labelTextRef.current;
    if (el && el.scrollWidth > el.clientWidth + 1) {
      const full = [nodeText(renderedLabel).trim(), renderedUnit ? nodeText(renderedUnit).trim() : ""]
        .filter(Boolean)
        .join(" ");
      setOverflowText(full);
    }
  };

  return (
    <div data-form-field="" className={cn("flex flex-col gap-0.5 min-w-0", className)} style={style}>
      <div
        data-form-field-header=""
        data-compact-controls=""
        className="h-5 flex items-center justify-between gap-2 min-w-0"
      >
        <label
          ref={labelAnchorRef}
          htmlFor={htmlFor}
          onMouseEnter={handleLabelEnter}
          onMouseLeave={labelTip.onMouseLeave}
          className="text-[11px] font-medium text-white/50 pl-2.5 leading-none flex items-center gap-1 min-w-0 flex-1 thai-clip"
        >
          <span ref={labelTextRef} className="truncate min-w-0">
            {renderedLabel}
          </span>
          {renderedUnit && (
            <span data-field-unit="" className="shrink-0 whitespace-nowrap text-white/60">
              {renderedUnit}
            </span>
          )}
          {showRequired && <span className="text-danger shrink-0">*</span>}
          {tip && <span className="shrink-0 inline-flex items-center">{tip}</span>}
        </label>
        {action !== undefined && (
          <div className="shrink-0 flex items-center gap-1.5">{action}</div>
        )}
      </div>
      <div data-field-control="" className="min-w-0">
        {children}
      </div>
      {error ? (
        <p
          data-field-message="error"
          className="text-[11px] font-semibold text-rose-400 px-2.5 pt-1 leading-snug break-words"
        >
          {error}
        </p>
      ) : hint ? (
        <div
          data-field-message="hint"
          className="text-[11px] font-medium text-white/65 px-2.5 pt-1 leading-snug break-words"
        >
          {hint}
        </div>
      ) : null}
      <OverflowTip anchorRef={labelAnchorRef} open={labelTip.show} text={overflowText} />
    </div>
  );
}

export interface ReadonlyFieldValueProps {
  children: React.ReactNode;
  align?: "left" | "center" | "right";
  mono?: boolean;
  tone?: "default" | "teal" | "muted";
  title?: string;
  className?: string;
}

/**
 * ช่องแสดงค่าอ่านอย่างเดียวภายใน FormCard (สูง 32px เส้นใต้บาง ไม่มีกรอบ/ไอคอนที่ดูกดได้)
 * - ชี้ดูข้อความเต็มได้เมื่อข้อความถูกตัด (…) ผ่าน OverflowTip หรือ title และเลือกคัดลอกข้อความได้ (select-text)
 */
export function ReadonlyFieldValue({
  children,
  align = "left",
  mono = false,
  tone = "default",
  title,
  className,
}: ReadonlyFieldValueProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const tip = useOverflowTip(textRef);
  const [overflowText, setOverflowText] = useState("");

  const handleMouseEnter = () => {
    tip.onMouseEnter();
    const el = textRef.current;
    if (el && el.scrollWidth > el.clientWidth + 1) {
      setOverflowText((el.textContent || "").trim());
    }
  };

  return (
    <>
      <div
        ref={anchorRef}
        data-readonly-value=""
        title={title}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={tip.onMouseLeave}
        className={cn(
          "w-full px-2.5 flex items-center font-semibold whitespace-nowrap thai-clip select-text cursor-text",
          align === "center" && "justify-center text-center",
          align === "right" && "justify-end text-right",
          align === "left" && "justify-start text-left",
          mono && "font-mono",
          tone === "teal" && "text-nexus-teal",
          tone === "muted" && "text-white/55",
          tone === "default" && "text-white/90",
          className
        )}
      >
        <span ref={textRef} className="truncate min-w-0">
          {children}
        </span>
      </div>
      <OverflowTip anchorRef={anchorRef} open={tip.show && !title} text={overflowText} />
    </>
  );
}

export interface DocumentPageHeaderProps {
  title: React.ReactNode;
  /** เลขที่เอกสาร (แสดงเป็นป้ายแคปซูลอ่านอย่างเดียว) */
  docNumber?: React.ReactNode;
  /** แสดงปุ่มคัดลอกคลิกเดียวข้างเลขที่เอกสาร (opt-in เมื่อมีเลขที่เอกสารจริง ไม่ใช่ข้อความชั่วคราว) */
  copyDocNumber?: boolean;
  /** ป้ายเสริมข้างเลขที่เอกสาร เช่น Rev. 2, สถานะพิเศษ */
  badges?: React.ReactNode;
  /** คำอธิบายย่อยใต้หัวข้อ */
  subtitle?: React.ReactNode;
  /** ฟังก์ชันปุ่มย้อนกลับ (ไม่ส่ง = router.back()) */
  onBack?: () => void;
  showBack?: boolean;
  /** แถบขั้นตอนเอกสาร (DocumentStepper) */
  stepper?: React.ReactNode;
  /** ปุ่มคำสั่งฝั่งขวา */
  actions?: React.ReactNode;
  className?: string;
}

/**
 * แถบหัวหน้าเอกสาร/ฟอร์มมาตรฐานที่ใช้คู่กับ NexusPageLayout
 */
export function DocumentPageHeader({
  title,
  docNumber,
  copyDocNumber = false,
  badges,
  subtitle,
  onBack,
  showBack = true,
  stepper,
  actions,
  className,
}: DocumentPageHeaderProps) {
  const router = useRouter();
  const docNoStr = typeof docNumber === "string" ? docNumber.trim() : "";
  const canCopyDocNo = Boolean(copyDocNumber) && docNoStr.length > 0;
  return (
    <div
      className={cn(
        "flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/[0.02] border border-white/5 p-4 sm:p-6 rounded-3xl backdrop-blur-xl",
        className
      )}
    >
      <div className="flex items-center gap-4 min-w-0">
        {showBack && (
          <PillButton
            type="button"
            variant="glass"
            onClick={onBack ?? (() => router.back())}
            className="w-9 h-9 p-0 flex items-center justify-center rounded-full shrink-0"
            aria-label="ย้อนกลับ"
          >
            <ArrowLeft size={20} />
          </PillButton>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-semibold text-white tracking-tight truncate">{title}</h1>
            {docNumber !== undefined && docNumber !== null && docNumber !== "" && (
              <span className="inline-flex items-center gap-1">
                <span className="font-mono text-sm font-bold text-nexus-teal bg-nexus-teal/10 px-3 py-1 rounded-full border border-nexus-teal/30 whitespace-nowrap select-text cursor-text">
                  {docNumber}
                </span>
                {canCopyDocNo && (
                  <CopyButton
                    text={docNoStr}
                    label=""
                    copiedLabel=""
                    variant="ghost"
                    title={`คัดลอกเลขที่ ${docNoStr}`}
                    aria-label={`คัดลอกเลขที่ ${docNoStr}`}
                    className="h-8 w-8 px-0 rounded-full text-white/55 hover:text-nexus-teal"
                  />
                )}
              </span>
            )}
            {badges}
          </div>
          {subtitle && (
            <p className="text-sm text-white/60 font-medium mt-1 leading-snug">{subtitle}</p>
          )}
        </div>
      </div>

      {(stepper || actions) && (
        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end flex-wrap">
          {stepper}
          {actions}
        </div>
      )}
    </div>
  );
}
