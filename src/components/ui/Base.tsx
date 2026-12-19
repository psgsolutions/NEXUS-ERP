"use client";

import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { X, Sparkles, ChevronLeft, ChevronRight, ChevronDown, Plus, Check, ArrowUp, ArrowDown, ArrowUpDown, Loader2, AlertCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import { FloatingLayer } from "./FloatingLayer";
import { OverflowTip, useOverflowTip } from "./OverflowTip";
import { useChoiceUsage } from "@/hooks/useChoiceUsage";
import type { ActionState } from "@/hooks/useMicroInteractions";

/** ข้อความล้วนของ label (string/ตัวเลข/องค์ประกอบซ้อน) — ใช้ tooltip ข้อความเต็ม */
export function nodeText(n: React.ReactNode): string {
  if (n === null || n === undefined || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(nodeText).join("");
  if (React.isValidElement(n)) return nodeText((n.props as any)?.children);
  return "";
}
export { cn };

/** 
 * [PSG-STANDARD-V2.9] 
 * - Height: h-8 (32px) (LOCKED for ALL Action Elements)
 * - Radius: rounded-full (LOCKED for Strategic Precision)
 * - Density: Compact Layout (Zero-Scroll Intent)
 * - Aesthetics: Neon-Glass Glassmorphism
 */

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "save" | "confirm" | "warning" | "danger" | "glass" | "ghost";
  size?: number | string;
  /** สถานะการทำงานแบบรอผล (จาก useAsyncAction): หมุน / ✓ / ผิดพลาด โดยความกว้างปุ่มไม่กระโดดและกดซ้ำไม่ได้ */
  state?: ActionState;
}

/**
 * ความสูงปุ่ม/ช่องกรอก: ค่ากลางอยู่ที่ globals.css (--control-h-sm / -md / -lg)
 * หน้าต่าง ๆ ใส่ h-8 (ตาราง/แถบเครื่องมือ) h-9 (ฟอร์ม) h-12 (POS/มือถือ) ตามเดิม — แปลงเป็นค่ากลางที่นี่
 * แก้ความสูงทั้งระบบได้ที่เดียว (ปุ่มไอคอนสี่เหลี่ยม w-8/w-9/w-12 ปรับตามด้วย)
 */
const CONTROL_SIZE: [RegExp, string][] = [
  [/(?<![\w-])h-8(?![\w-])/g, "h-[var(--control-h-sm)]"],
  [/(?<![\w-])h-9(?![\w-])/g, "h-[var(--control-h-md)]"],
  [/(?<![\w-])h-12(?![\w-])/g, "h-[var(--control-h-lg)]"],
  [/(?<![\w-])w-8(?![\w-])/g, "w-[var(--control-h-sm)]"],
  [/(?<![\w-])w-9(?![\w-])/g, "w-[var(--control-h-md)]"],
  [/(?<![\w-])w-12(?![\w-])/g, "w-[var(--control-h-lg)]"],
];
export const controlSize = (className?: string) =>
  className ? CONTROL_SIZE.reduce((c, [re, to]) => c.replace(re, to), className) : className;
/** ช่องกรอกใช้ความสูงชุดเดียวกับปุ่มในบริบทเดียวกัน (32/36/44px อิสระ · 28/32/40px กะทัดรัด · 32px FormCard) */
export const inputSize = (className?: string) => controlSize(className);

const BUTTON_VARIANTS = {
  primary: "bg-nexus-teal/20 text-nexus-teal border border-nexus-teal/40 font-bold backdrop-blur-md glow-accent-hover hover:bg-nexus-teal/35 hover:text-white hover:border-nexus-teal/60",
  save: "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-bold backdrop-blur-md shadow-[0_0_15px_rgba(16,185,129,0.15)] hover:bg-emerald-500/35 hover:text-white",
  confirm: "bg-nexus-blue/20 text-nexus-blue border border-nexus-blue/40 font-bold backdrop-blur-md shadow-[0_0_15px_rgba(0,195,255,0.15)] hover:bg-nexus-blue/35 hover:text-white",
  warning: "bg-warning/20 text-warning border border-warning/40 font-bold backdrop-blur-md shadow-[0_0_15px_rgba(255,193,7,0.15)] hover:bg-warning/35 hover:text-white",
  danger: "bg-danger/20 text-danger border border-danger/40 font-bold backdrop-blur-md shadow-[0_0_15px_rgba(244,67,54,0.15)] hover:bg-danger/35 hover:text-white",
  glass: "bg-white/10 text-white font-semibold border border-white/20 hover:bg-white/20 backdrop-blur-md",
  ghost: "bg-white/5 text-white/80 font-semibold hover:text-white hover:bg-white/10 border border-transparent backdrop-blur-sm"
};

const H_LG_RE = /(?<![\w-])h-12(?![\w-])/;
const H_MD_RE = /(?<![\w-])h-9(?![\w-])/;
const ICON_ONLY_W_RE = /(?<![\w-])w-(8|9|12)(?![\w-])/;
const ICON_ONLY_P_RE = /(?<![\w-])(p-0|px-0)(?![\w-])/;

/** คลาสกลางของปุ่ม: PillButton และ PillLink ใช้ชุดเดียวกัน (ความสูง padding ตามขนาด และปุ่มไอคอนวงกลม w = h เสมอ) */
export const pillButtonClass = (variant: NonNullable<ButtonProps["variant"]> = "glass", className?: string) => {
  const isLg = Boolean(className && H_LG_RE.test(className));
  const isMd = !isLg && Boolean(className && H_MD_RE.test(className));
  const sizePx = isLg ? "px-[var(--btn-px-lg)] text-[14px]" : isMd ? "px-[var(--btn-px-md)] text-[12px]" : "px-[var(--btn-px-sm)] text-[12px]";
  const isIconOnly = Boolean(className && ICON_ONLY_W_RE.test(className) && ICON_ONLY_P_RE.test(className));
  const normalizedClass = isIconOnly && className
    ? className.replace(ICON_ONLY_W_RE, isLg ? "w-12" : isMd ? "w-9" : "w-8")
    : className;
  return cn(
    "nexus-btn mi-press mi-focus h-[var(--control-h-sm)] rounded-full font-semibold flex items-center justify-center gap-1.5 tracking-normal whitespace-nowrap flex-shrink-0",
    sizePx,
    BUTTON_VARIANTS[variant],
    isIconOnly && "aspect-square px-0",
    controlSize(normalizedClass)
  );
};

export function PillButton({ className, variant = "glass", state, disabled, onClick, children, ...props }: ButtonProps) {
  const isPending = state === "pending";
  if (state === undefined) {
    return (
      <button
        className={pillButtonClass(variant, className)}
        disabled={disabled}
        onClick={onClick}
        {...props}
      >
        {children}
      </button>
    );
  }
  return (
    <button
      className={pillButtonClass(
        variant,
        cn(isPending && "cursor-wait opacity-85", state === "error" && "mi-shake", className)
      )}
      disabled={disabled || isPending}
      aria-busy={isPending || undefined}
      data-action-state={state}
      onClick={(e) => {
        if (isPending) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
      {...props}
    >
      <span className="inline-grid items-center justify-items-center">
        <span
          className={cn(
            "col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5",
            state !== "idle" && "invisible"
          )}
        >
          {children}
        </span>
        {state !== "idle" && (
          <span
            className="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5"
            aria-live="polite"
          >
            {state === "pending" && (
              <>
                <Loader2 size={14} className="mi-spin shrink-0" aria-hidden="true" />
                <span className="sr-only">กำลังดำเนินการ</span>
              </>
            )}
            {state === "success" && (
              <>
                <Check size={15} strokeWidth={2.5} className="mi-check text-emerald-400 shrink-0" aria-hidden="true" />
                <span className="sr-only">สำเร็จ</span>
              </>
            )}
            {state === "error" && (
              <>
                <AlertCircle size={15} className="text-danger shrink-0" aria-hidden="true" />
                <span className="sr-only">ไม่สำเร็จ</span>
              </>
            )}
          </span>
        )}
      </span>
    </button>
  );
}

/** ลิงก์ที่หน้าตาเป็นปุ่ม — ใช้แทนการแต่ง <Link>/<a> เอง จะได้สูงเท่าปุ่มข้าง ๆ */
export function PillLink({ className, variant = "glass", ...props }: React.ComponentProps<typeof Link> & { variant?: ButtonProps["variant"] }) {
  return <Link className={pillButtonClass(variant, cn("inline-flex", className))} {...props} />;
}

export const PillInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, title, onMouseEnter, ...props }, ref) => {
    const filled = props.value !== undefined ? (String(props.value).trim() !== "" ? "true" : "false") : undefined;
    return (
      <input
        ref={ref}
        title={title}
        data-filled={filled}
        onMouseEnter={(e) => {
          // ข้อมูลยาวเกินช่อง: ชี้แล้วเห็นข้อความเต็ม (ช่องที่กำหนด title เองหรือช่องรหัสผ่านไม่แตะ · ช่องค้นเลือกมีป้ายของตัวเอง)
          const el = e.currentTarget;
          if (title === undefined && el.type !== "password" && !el.closest("[data-has-tooltip]")) {
            el.title = el.scrollWidth > el.clientWidth + 1 ? el.value : "";
          }
          onMouseEnter?.(e);
        }}
        className={cn(
          "nexus-input h-[var(--control-h-sm)] px-3.5 py-0 leading-[1.9] rounded-full bg-white/[0.03] border border-white/10 text-white text-[14px] font-medium focus:outline-none focus:border-nexus-teal/40 focus:bg-white/[0.06] transition-all backdrop-blur-sm truncate w-full",
          inputSize(className)
        )}
        {...props}
      />
    );
  }
);
PillInput.displayName = "PillInput";

/** ช่องกรอกหลายบรรทัดมาตรฐาน (ขอบเขตงาน เงื่อนไข หมายเหตุ) — line-height 1.9 กันวรรณยุกต์ไทยโดนตัด */
export const PillTextarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => {
    const filled = props.value !== undefined ? (String(props.value).trim() !== "" ? "true" : "false") : undefined;
    return (
      <textarea
        ref={ref}
        data-filled={filled}
        className={cn(
          "w-full rounded-xl px-3 py-2 leading-[1.9] bg-white/[0.03] border border-white/10 text-white text-[12px] font-medium focus:outline-none focus:border-nexus-teal/40 focus:bg-white/[0.06] transition-all resize-y disabled:opacity-60",
          className
        )}
        {...props}
      />
    );
  }
);
PillTextarea.displayName = "PillTextarea";

export function NexusSearchInput({ 
  placeholder = "ค้นหาข้อมูล...", 
  value, 
  onChange, 
  className,
  kbd
}: { 
  placeholder?: string, 
  value?: string, 
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void, 
  className?: string,
  kbd?: string
}) {
  return (
    <div className={cn("relative group", className)}>
      <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/20 group-focus-within:text-nexus-teal transition-colors duration-300 pointer-events-none">
        <Sparkles size={18} className="animate-pulse" />
      </div>
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        className={cn(
          "nexus-input w-full h-[var(--control-h-sm)] pl-11 py-0 leading-[1.9] rounded-full bg-white/[0.02] border border-white/5",
          kbd ? (kbd.length > 2 ? "pr-[104px]" : "pr-[68px]") : "pr-10",
          "text-white text-[12px] font-semibold tracking-normal",
          "focus:outline-none focus:border-nexus-teal/30 focus:bg-white/[0.05] focus:shadow-[0_0_30px_rgb(var(--nexus-teal-rgb)/0.05)]",
          "transition-all duration-500",
          "backdrop-blur-xl"
        )}
      />
      <div className="absolute right-5 top-1/2 -translate-y-1/2 flex items-center gap-2 pointer-events-none">
        {kbd && (
          <div className="px-2 py-0.5 rounded border border-white/10 bg-white/5 text-[11px] font-semibold text-white/20 uppercase tracking-tighter">
            {kbd}
          </div>
        )}
        <div className="w-1.5 h-1.5 rounded-full bg-white/5 group-focus-within:bg-nexus-teal group-focus-within:shadow-neon-teal transition-all duration-500" />
      </div>
    </div>
  );
}

export function PillSelect({ className, children, value, onChange, placeholder = "เลือกรายการ...", usageKey, noUsageSort, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & {
  placeholder?: string;
  /** ชื่อช่องสำหรับจำรายการที่เลือกบ่อย (ไม่ใส่ = ใช้ name / aria-label / placeholder) */
  usageKey?: string;
  /** ไม่ยกรายการที่เลือกบ่อยขึ้นบน (รายการที่ลำดับมีความหมาย เช่น เดือน ขนาด) */
  noUsageSort?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLDivElement>(null);
  const floatingRef = React.useRef<HTMLDivElement>(null);
  const optionRefs = React.useRef<(HTMLDivElement | null)[]>([]);
  const labelRef = React.useRef<HTMLSpanElement>(null);
  const tip = useOverflowTip(labelRef);

  const usage = useChoiceUsage(usageKey || props.name || (props as any)["aria-label"] || placeholder, noUsageSort);
  // Parse children to get labels and values
  const parsedOptions = React.Children.map(children, (child) => {
    if (React.isValidElement(child) && child.type === "option") {
      return {
        value: child.props.value !== undefined ? child.props.value : child.props.children,
        label: child.props.children,
        className: child.props.className
      };
    }
    return null;
  })?.filter(Boolean) || [];
  // รายการที่ผู้ใช้คนนี้เลือกบ่อยขึ้นบนสุด (src/lib/choice-usage.ts)
  const { items: options, frequentEnd } = usage.rank(parsedOptions as any[], (o: any) => String(o?.value ?? ""));

  // เทียบแบบข้อความ (ตัวเลือกตัวเลข 1 ต้องตรงกับค่า "1") และแสดงตัวเลือกค่าว่างได้ (เช่น "ไม่ระบุ" / "ตามค่าตั้งต้น")
  const selectedOption = options.find(opt => String(opt.value ?? "") === String(value ?? "") && (opt.value !== "" || opt.label !== undefined));

  useEffect(() => {
    setHighlightedIndex(-1);
    // เปิดเมนูแล้วเลื่อนไปที่ค่าที่เลือกอยู่ (รายการยาว เช่น ขนาดตัวอักษร)
    if (!isOpen) return;
    const i = options.findIndex((o: any) => String(o.value ?? "") === String(value ?? ""));
    if (i >= 0) requestAnimationFrame(() => optionRefs.current[i]?.scrollIntoView({ block: "center" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- เลื่อนเฉพาะตอนเปิด
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && optionRefs.current[highlightedIndex]) {
      optionRefs.current[highlightedIndex]?.scrollIntoView({
        block: "nearest",
      });
    }
  }, [highlightedIndex, isOpen]);

  useEffect(() => {
    // เมนูอยู่ในชั้นลอย (นอก container) จึงนับคลิกในชั้นลอยเป็นข้างในด้วย
    const handleClickOutside = (event: MouseEvent) => {
      const t = event.target as Node;
      if (containerRef.current?.contains(t) || floatingRef.current?.contains(t)) return;
      setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelectOption = (optValue: any) => {
    if (String(optValue ?? "") !== String(value ?? "")) usage.record(optValue);
    if (onChange) {
      const event = { target: { value: optValue } } as any;
      onChange(event);
    }
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (props.disabled) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(0);
      } else {
        setHighlightedIndex((prev) => {
          if (options.length <= 0) return -1;
          if (prev < 0 || prev >= options.length - 1) return 0;
          return prev + 1;
        });
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(options.length - 1);
      } else {
        setHighlightedIndex((prev) => {
          if (options.length <= 0) return -1;
          if (prev <= 0) return options.length - 1;
          return prev - 1;
        });
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(-1);
      } else if (highlightedIndex >= 0 && highlightedIndex < options.length) {
        handleSelectOption(options[highlightedIndex].value);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      setHighlightedIndex(-1);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <div
        ref={triggerRef}
        role="combobox"
        aria-expanded={isOpen}
        aria-label={(props as any)["aria-label"]}
        aria-disabled={props.disabled || undefined}
        data-filled={value && selectedOption ? "true" : "false"}
        tabIndex={props.disabled ? -1 : 0}
        onKeyDown={handleKeyDown}
        onClick={() => { tip.hide(); setIsOpen(!isOpen); }}
        onMouseEnter={tip.onMouseEnter}
        onMouseLeave={tip.onMouseLeave}
        className={cn(
          "nexus-input h-[var(--control-h-sm)] w-full px-3.5 pr-8 py-0 leading-[1.9] rounded-full bg-white/[0.03] border border-white/10 text-white text-[14px] font-semibold focus:outline-none focus:border-nexus-teal/60 focus:ring-1 focus:ring-nexus-teal/40 transition-all cursor-pointer flex items-center justify-between group backdrop-blur-sm",
          (!value || !selectedOption) && "text-[color:var(--placeholder)] font-normal",
          value && selectedOption && "text-white font-semibold",
          isOpen && "border-nexus-teal/40 bg-white/[0.06]",
          inputSize(className)
        )}
      >
        <span ref={labelRef} className="truncate min-w-0 flex-1 pr-2">{selectedOption?.label || placeholder}</span>
        <ChevronDown 
          className={cn(
            "absolute right-3 top-1/2 -translate-y-1/2 text-white/20 transition-all pointer-events-none",
            isOpen ? "rotate-180 text-nexus-teal" : "group-hover:text-nexus-teal"
          )} 
          size={14} 
        />
      </div>

      <FloatingLayer
        ref={floatingRef}
        anchorRef={triggerRef}
        open={isOpen}
        fit
        maxHeight={300}
        className="bg-surface-2 border border-white/10 rounded-2xl shadow-[0_20px_50px_-15px_rgba(0,0,0,0.9)] p-1.5"
      >
          {options.map((opt: any, idx: number) => (
            <div
              key={idx}
              role="option"
              aria-selected={String(opt.value) === String(value ?? "")}
              ref={(el) => { optionRefs.current[idx] = el; }}
              onClick={() => handleSelectOption(opt.value)}
              className={cn(
                "w-full px-4 py-2.5 rounded-xl text-left text-[14px] font-medium transition-all cursor-pointer flex items-center justify-between group border",
                highlightedIndex === idx
                  ? "bg-white/15 border-nexus-teal/60 text-white font-bold ring-1 ring-nexus-teal/40 shadow-neon-teal"
                  : String(opt.value) === String(value ?? "")
                    ? "bg-nexus-teal/20 border-nexus-teal/30 text-nexus-teal font-black" 
                    : "border-transparent text-white/90 hover:bg-white/10 hover:text-white",
                idx === frequentEnd && idx < options.length - 1 && "mb-1.5 after:content-[''] after:absolute after:left-3 after:right-3 after:-bottom-1 after:h-px after:bg-white/15 relative"
              )}
            >
              <span className="truncate pr-2" title={nodeText(opt.label) || undefined}>{opt.label}</span>
              {String(opt.value) === String(value ?? "") && <div className="w-1.5 h-1.5 rounded-full bg-nexus-teal shadow-neon-teal shrink-0" />}
            </div>
          ))}
      </FloatingLayer>
      <OverflowTip anchorRef={triggerRef} open={tip.show && !isOpen} text={nodeText(selectedOption?.label)} />
    </div>
  );
}

export function PillCheckbox({ label, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <label className={cn("flex items-center gap-3 cursor-pointer group select-none", className)}>
      <div className="relative flex items-center justify-center">
        <input 
          type="checkbox" 
          className="peer sr-only" 
          {...props} 
        />
        <div className="w-5 h-5 rounded-lg bg-white/[0.03] border border-white/10 transition-all peer-checked:bg-nexus-teal peer-checked:border-nexus-teal peer-checked:shadow-neon-teal" />
        <svg 
          className="absolute w-3.5 h-3.5 text-black opacity-0 peer-checked:opacity-100 transition-opacity" 
          viewBox="0 0 24 24" 
          fill="none" 
          stroke="currentColor" 
          strokeWidth="4" 
          strokeLinecap="round" 
          strokeLinejoin="round"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </div>
      {label && <span className="text-[12px] font-semibold text-white/40 uppercase tracking-widest group-hover:text-white transition-colors">{label}</span>}
    </label>
  );
}

export function GlassCard({ 
  id,
  className, 
  children,
  accentColor,
  ...rest
}: {
  id?: string;
  className?: string;
  children: React.ReactNode;
  accentColor?: "teal" | "blue" | "purple" | "emerald" | "amber" | "rose";
  /** data-* (ตัวชี้สำหรับเลื่อนหน้า/ทดสอบ) ส่งต่อไปที่การ์ด */
  [data: `data-${string}`]: string | number | boolean | undefined;
}) {
  const dataAttrs = Object.fromEntries(Object.entries(rest).filter(([k]) => k.startsWith("data-")));
  const accentBorders = {
    teal: "border-l-4 border-l-nexus-teal",
    blue: "border-l-4 border-l-nexus-blue",
    purple: "border-l-4 border-l-purple-500",
    emerald: "border-l-4 border-l-emerald-500",
    amber: "border-l-4 border-l-amber-500",
    rose: "border-l-4 border-l-rose-500"
  };

  return (
    <div
      id={id}
      {...dataAttrs}
      className={cn(
        "bg-neutral-900/90 backdrop-blur-3xl border border-white/15 rounded-3xl shadow-2xl overflow-hidden relative group/card",
        "before:absolute before:inset-0 before:bg-gradient-to-br before:from-white/[0.05] before:to-transparent before:pointer-events-none",
        "hover:border-white/25 transition-all duration-300",
        accentColor && accentBorders[accentColor],
        className
      )}
    >
      {children}
    </div>
  );
}


export type DocumentStatus = "ร่าง" | "รออนุมัติ" | "รอชำระเงิน" | "ผ่านการอนุมัติ" | "บันทึกบัญชีแล้ว" | "ยกเลิกเอกสาร";

export function DocumentStatusBadge({ status }: { status: DocumentStatus | string }) {
  const styles: Record<string, string> = {
    "ร่าง": "bg-zinc-800 text-zinc-400 border-zinc-700/50",
    "รออนุมัติ": "bg-amber-950/40 text-amber-400 border-amber-900/50",
    "รอชำระเงิน": "bg-yellow-950/40 text-yellow-400 border-yellow-900/50",
    "ผ่านการอนุมัติ": "bg-blue-950/40 text-blue-400 border-blue-900/50",
    "บันทึกบัญชีแล้ว": "bg-emerald-950/40 text-emerald-400 border-emerald-900/50",
    "ยกเลิกเอกสาร": "bg-red-950/40 text-red-400 border-red-900/50",
  };

  const defaultStyle = "bg-white/5 text-white/40 border-white/10";

  return (
    <span className={cn(
      "px-3 py-1 rounded-full text-[11px] font-black uppercase border tracking-widest whitespace-nowrap",
      styles[status] || defaultStyle
    )}>
      {status}
    </span>
  );
}

export function StatusBadge({ status, label, className }: { status: "active" | "inactive" | "pending" | "danger" | "warning", label: string, className?: string }) {
  const styles = {
    active: "bg-nexus-teal/20 text-nexus-teal border border-nexus-teal/40 backdrop-blur-md glow-accent shadow-[0_0_15px_rgb(var(--nexus-teal-rgb)/0.25)]",
    inactive: "bg-white/5 text-white/40 border-white/10",
    pending: "bg-warning/10 text-warning border-warning/20 shadow-[0_0_12px_rgba(255,193,7,0.15)]",
    warning: "bg-warning/10 text-warning border-warning/20 shadow-[0_0_12px_rgba(255,193,7,0.15)]",
    danger: "bg-danger/10 text-danger border-danger/20 shadow-[0_0_12px_rgba(255,59,48,0.15)]",
  };

  return (
    <span className={cn(
      "px-3 py-0.5 rounded-full text-[11px] font-bold uppercase border tracking-widest whitespace-nowrap",
      styles[status],
      className
    )}>
      {label}
    </span>
  );
}

const EN_TO_TH_MAP: Record<string, { th: string; desc: string }> = {
  // Purely English Tab Labels
  "NEXUS BRAIN": { th: "ระบบปัญญาประดิษฐ์", desc: "Nexus Brain - Quantum AI Layer" },
  "MILESTONES": { th: "งวดสัญญา", desc: "Milestones & Key Contract Phases" },
  "SERVICE REPORTS": { th: "รายงานการบริการ", desc: "Customer Service & Action Reports" },
  "BETA": { th: "ทดลองใช้งาน", desc: "Beta Features Under Active Development" },
  "OVERVIEW": { th: "สรุปภาพรวม", desc: "General System Overview" },
  "REPORTS": { th: "รายงานระบบ", desc: "System Analytical Reports" },
  "SETTINGS": { th: "ตั้งค่าระบบ", desc: "System Configurations" },
  "TIMELINE": { th: "ตารางเวลา", desc: "Timeline & Scheduling" },

  // Parenthesized English Terms / Abbreviations
  "ITEMS": { th: "รายการสินค้า", desc: "Product & Inventory Items Ledger" },
  "ASSETS": { th: "สินทรัพย์ถาวร", desc: "Fixed Assets & Register" },
  "SERIALS": { th: "เลขซีเรียล", desc: "Serial Number Traceability" },
  "BOM KITS": { th: "ชุดอุปกรณ์", desc: "BOM Kits & Configurations" },
  "LOGS": { th: "บันทึกการทำงาน", desc: "System Activity & Audit Logs" },
  "INFO": { th: "รายละเอียดข้อมูล", desc: "Product Information" },
  "PRICING": { th: "โครงสร้างราคา", desc: "Pricing & Cost Structure" },
  "STOCK": { th: "คลังสินค้า", desc: "Stock Levels & Warehouse Management" },
  "WARRANTY": { th: "การรับประกัน", desc: "Warranty & Guarantee Periods" },
  "DATA": { th: "ชุดข้อมูล", desc: "Detailed Payload Data Schema" },
  "CONTEXT": { th: "สถานะระบบ", desc: "System Execution Context" },
  "VENDORS": { th: "ผู้จำหน่าย", desc: "Supplier & Vendor Directory" },
  "REQUISITION": { th: "ใบขอจัดซื้อ", desc: "Purchase Requisition (PR)" },
  "RECEIVING": { th: "บันทึกรับสินค้า", desc: "Goods Receiving Ledger" },
  "CRM": { th: "ข้อมูลลูกค้าสัมพันธ์", desc: "Customer Relationship Management (CRM)" },
  "SO": { th: "ใบสั่งขาย", desc: "Sales Orders (SO)" },
  "LEGAL": { th: "ข้อมูลนิติบุคคล", desc: "Legal Profile & Tax Details" },
  "GEO": { th: "ข้อมูลไซต์งาน", desc: "Geographic Location & Sites" },
  "CONTACTS": { th: "สมุดรายชื่อผู้ติดต่อ", desc: "Contact Directory" },
  "HEADER": { th: "หัวเอกสาร", desc: "Document Header details" },
  "TERMS": { th: "เงื่อนไขการค้า", desc: "Terms & Conditions" },
  "LOGISTICS": { th: "การขนส่ง", desc: "Logistics & Delivery Site details" },
  "PROFILE": { th: "ข้อมูลทั่วไป", desc: "Profile Information" },
  "FINANCIAL": { th: "ข้อมูลการเงิน", desc: "Financial Profile & Bank Accounts" },
  "DIRECT ENTRY": { th: "บันทึกโดยตรง", desc: "Direct Manual Entry" },
  "RECEIVE FROM PO": { th: "รับสินค้าจากใบสั่งซื้อ", desc: "Receive Items from Purchase Order" },

  // Abbreviated modules
  "AR": { th: "ลูกหนี้การค้า", desc: "Accounts Receivable (AR)" },
  "AP": { th: "เจ้าหนี้การค้า", desc: "Accounts Payable (AP)" },
  "GL": { th: "บัญชีแยกประเภท", desc: "General Ledger (GL)" },
  "TAX HUB": { th: "ระบบภาษี", desc: "Tax Hub & Compliance" },
  "TAX": { th: "ภาษีอากร", desc: "Tax Hub & Compliance" },
  "AI": { th: "วิเคราะห์โอกาสขาย", desc: "AI-Powered Opportunities" },
  "GPS": { th: "ลงเวลาปฏิบัติงาน", desc: "GPS Location Attendance Checking" },
  "PAYROLL": { th: "การจ่ายเงินเดือน", desc: "Payroll Management" },
  "LEDGER": { th: "บัญชีแยกประเภท", desc: "General Ledger / Sub-ledger Details" },
  "FILES": { th: "เอกสารแนบ", desc: "Attached Files & Documents" },
  "ORDERS": { th: "ใบสั่งซื้อ", desc: "Purchase Orders (PO)" },
  "PROJECTS": { th: "โครงการ", desc: "All Projects Ledger" },
  "BUDGET": { th: "งบประมาณโครงการ", desc: "Project Budget & Equipment" },
  "DETAIL": { th: "รายละเอียด", desc: "Detailed Information" },
  "SITE": { th: "ข้อมูลไซต์งาน", desc: "Site Location & Details" },
  "TEAM": { th: "ทีมงานโครงการ", desc: "Project Team & Members" },
  "WORK": { th: "บันทึกการทำงาน", desc: "Work Log & Activity Details" },
  "MATERIALS": { th: "รายการวัสดุ", desc: "Materials or Parts Used" },
  "DELIVERY": { th: "การส่งมอบ", desc: "Delivery & Customer Acceptance" },
  "PREDICTION": { th: "การพยากรณ์", desc: "Predictive Analytics & Forecasting" },
  "INSIGHTS": { th: "การวิเคราะห์เชิงลึก", desc: "System Insights & Metrics" },
  "PROFILES": { th: "ทะเบียนบุคลากร", desc: "Employee Directory & Profiles" },
  "SKILLS": { th: "ทักษะและคุณวุฒิ", desc: "Skills & Certificates" },
  "AUDIT": { th: "บันทึกการแก้ไข", desc: "Audit Trail and Change History" },
  "CHECK": { th: "ตรวจสอบความถูกต้อง", desc: "Audit Verification Chain" },
  
  // Mixed labels
  "แบบจำลอง 3D LAYOUT (BETA)": { th: "จำลอง 3D", desc: "3D Layout Simulator (Beta)" },
  "แบบจำลอง 3D LAYOUT": { th: "จำลอง 3D", desc: "3D Layout Simulator" },
};

function parseTabLabel(label: string): { th: string; desc: string } {
  const clean = label.trim();
  const upper = clean.toUpperCase();
  
  if (EN_TO_TH_MAP[upper]) {
    return EN_TO_TH_MAP[upper];
  }
  
  // Handles parenthesized English/Descriptions, e.g., "ข้อมูลคู่ค้า" or "ลูกหนี้"
  const parenMatch = clean.match(/^([^(]+)\s*\(([^)]+)\)$/);
  if (parenMatch) {
    const mainText = parenMatch[1].trim();
    const subText = parenMatch[2].trim();
    const subTextUpper = subText.toUpperCase();
    
    // Check if the subText has a translation / desc in mapping
    if (EN_TO_TH_MAP[subTextUpper]) {
      return {
        th: EN_TO_TH_MAP[subTextUpper].th,
        desc: `${subText} - ${EN_TO_TH_MAP[subTextUpper].desc}`
      };
    }
    
    return {
      th: mainText,
      desc: subText
    };
  }
  
  // If purely English and not mapped, keep as is
  if (/^[A-Za-z\s&/_-]+$/.test(clean)) {
    return {
      th: clean,
      desc: ""
    };
  }
  
  return {
    th: clean,
    desc: ""
  };
}

export function PillTabs({ 
  tabs, 
  activeTab, 
  onTabChange, 
  className 
}: { 
  tabs: { id: string, label: string, icon?: any }[], 
  activeTab: string, 
  onTabChange: (id: string) => void,
  className?: string
}) {
  return (
    <div className={cn(
      // แท็บที่ไม่พอแถวจะขึ้นบรรทัดใหม่ (ไม่ซ่อนไว้นอกจอ)
      "flex items-center gap-1.5 2xl:gap-2 p-0 bg-transparent w-full flex-wrap",
      className
    )}>
      {tabs.map((tab) => {
        const { th, desc } = parseTabLabel(tab.label);
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            title={desc ? desc : undefined}
            className={cn(
              "mi-press mi-focus h-[var(--control-h-md)] px-3.5 2xl:px-4 rounded-full text-[12px] font-semibold flex items-center gap-1.5 2xl:gap-2 tracking-normal whitespace-nowrap flex-shrink-0",
              activeTab === tab.id 
                ? "bg-nexus-teal/15 text-nexus-teal shadow-[0_0_10px_rgb(var(--nexus-teal-rgb)/0.1)] border border-nexus-teal/30" 
                : "bg-white/5 text-white/50 hover:text-white hover:bg-white/10 border border-transparent"
            )}
          >
            {tab.icon && React.cloneElement(tab.icon, { 
              size: 16, 
              className: cn(
                "transition-colors duration-300",
                activeTab === tab.id ? "text-nexus-teal drop-shadow-sm" : "text-white/40"
              ) 
            })}
            <span>{th}</span>
          </button>
        );
      })}
    </div>
  );
}

/* Master Table Structure */

export type NexusColumnAlign = "left" | "center" | "right";
export type NexusColumnKind = "primary" | "secondary" | "code" | "compact" | "numeric" | "action";

/**
 * จัดตำแหน่งคอลัมน์ตามชนิดข้อมูลจากชื่อหัวคอลัมน์ (หัวและข้อมูลใช้ค่าเดียวกันเสมอ)
 * - ขวา: จำนวนเงิน / ปริมาณ / ราคา / เปอร์เซ็นต์ / กำไร / ส่วนต่าง
 * - กลาง: วันที่ / สถานะ / ประเภท / หน่วย / รูปภาพ / การจัดการ
 * - ซ้าย: ชื่อ คำอธิบาย รหัส เลขที่เอกสาร หมวดหมู่ และข้อความทั่วไป
 */
export function nexusColumnAlign(header: string): NexusColumnAlign {
  const h = header || "";
  const l = h.toLowerCase();
  if (
    /มูลค่า|ยอด|ราคา|ทุน|จำนวน|คงเหลือ|รวม|ภาษี|ส่วนลด|เปอร์เซ็นต์|เงิน|งบประมาณ|ค่าเสื่อม|เดบิต|เครดิต|ปริมาณ|อัตรา|กำไร|ส่วนต่าง|ผลต่าง|สุทธิ|%/.test(h) ||
    /debit|credit|total|amount|value|qty|price|cost|balance|wac/.test(l)
  ) {
    // ยกเว้นคอลัมน์ข้อความที่มีคำเหล่านี้ปน เช่น "วิธีชำระเงิน", "ประเภทภาษี"
    if (!/ประเภท|วิธี|ผู้|ชื่อ|รหัส|เลขที่|เลขประจำตัว/.test(h)) return "right";
  }
  if (
    (!/^ผู้/.test(h) && /สถานะ|วัน|เวลา|งวด|กำหนด|ติดตาม|ประเภท|หน่วย|รูป|จัดการ|การกระทำ|แอคชั่น|ความคืบหน้า|ระดับ|ลำดับ|^ที่$|สต็อก|การอนุมัติ|^เอกสาร$/.test(h)) ||
    /status|date|type|action|unit/.test(l) || h.trim() === ""
  ) {
    return "center";
  }
  return "left";
}

const NT_ACTION_HEADER = /^(|#|ลำดับ|ที่|แถว|เลือก|จัดการ|การกระทำ|การดำเนินการ|แอคชั่น|เครื่องมือ|action|actions)$/i;
const NT_CODE_HEADER = /รหัส|เลขที่|หมายเลข|อ้างอิง|เลขประจำตัว|เลขผู้เสียภาษี|เลข\s*13\s*หลัก|เบอร์|โทร|sku|code|no\./i;
const NT_SECONDARY_OVERRIDE = /^(คลัง|หมวด|กลุ่ม|สาขา|แผนก|ตำแหน่ง|สถานที่|หมายเหตุ|พิกัด)/;
const NT_PRIMARY_HEADER = /ชื่อ|รายการ|รายละเอียด|คำอธิบาย|ลูกค้า|ลูกหนี้|ผู้ขาย|เจ้าหนี้|คู่ค้า|สินค้า|โครงการ|อาการ|รุ่นที่ซื้อ|^งาน$|^บัญชี$|^พนักงาน$|ผู้ถูกหัก|ผู้รับ\/ผู้จ่าย|name|item|description|customer|vendor|product|project/i;

/**
 * จำแนกชนิดคอลัมน์เพื่อกำหนดสัดส่วนความกว้างใน NexusTable:
 * - primary (ชื่อ/รายการ/ลูกค้า/ผู้ขาย/รายละเอียด): ได้พื้นที่เหลือเป็นลำดับแรก · ต่ำสุด ~160px
 * - secondary (หมวดหมู่/คลัง/หมายเหตุ ฯลฯ): ย่อก่อน primary เมื่อพื้นที่ไม่พอ · ต่ำสุด ~96px
 * - code / compact / numeric / action: กว้างเท่าเนื้อหา ไม่ขยายเกิน และไม่ตัดข้อความ
 */
export function nexusColumnKind(header: string): NexusColumnKind {
  const h = (header || "").trim();
  if (NT_ACTION_HEADER.test(h)) return "action";
  const align = nexusColumnAlign(h);
  if (align === "right") return "numeric";
  if (align === "center") return "compact";
  if (NT_CODE_HEADER.test(h)) return "code";
  if (NT_SECONDARY_OVERRIDE.test(h)) return "secondary";
  if (NT_PRIMARY_HEADER.test(h)) return "primary";
  return "secondary";
}

/** คอลัมน์ข้อความที่ย่อได้เมื่อพื้นที่ไม่พอ (รหัส / เลขที่เอกสาร / หมายเลข ไม่ย่อ) */
export function nexusColumnShrinkable(header: string): boolean {
  const kind = nexusColumnKind(header);
  return kind === "primary" || kind === "secondary";
}

const FLEX_JUSTIFY: Record<NexusColumnAlign, string> = { left: "flex-start", center: "center", right: "flex-end" };

// ---------- เรียงข้อมูลจากหัวตาราง + ดูรายละเอียดแถว (ใช้กับทุกตาราง NexusTable) ----------
const NtCtx = React.createContext<{ open: (tr: HTMLTableRowElement) => void } | null>(null);
/** ข้อความของช่อง (ช่องกรอกใช้ค่าที่กรอก) */
const ntCellText = (td: Element | undefined): string => {
  if (!td) return "";
  const field = td.querySelector("input:not([type=checkbox]):not([type=radio]), select, textarea") as HTMLInputElement | null;
  const txt = (td.textContent || "").replace(/\s+/g, " ").trim();
  return txt || (field ? String(field.value || "").trim() : "");
};
/** ค่าที่ใช้เรียง: วันที่ (พ.ศ./ค.ศ.) → ตัวเลข · เงิน/จำนวน/% → ตัวเลข · อื่น ๆ → ข้อความ · ว่าง/"-" อยู่ท้ายเสมอ */
const ntSortValue = (raw: string): { empty: boolean; n: number | null; s: string } => {
  const t = raw.trim();
  if (!t || t === "-" || t === "—" || t === "–") return { empty: true, n: null, s: "" };
  const dm = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dm) { let y = Number(dm[3]); if (y > 2400) y -= 543; return { empty: false, n: y * 10000 + Number(dm[2]) * 100 + Number(dm[1]), s: t }; }
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return { empty: false, n: Number(iso[1]) * 10000 + Number(iso[2]) * 100 + Number(iso[3]), s: t };
  const num = t.replace(/[฿,%\s]|บาท/g, "").replace(/^\+/, "");
  if (/^-?\d+(\.\d+)?$/.test(num)) return { empty: false, n: Number(num), s: t };
  return { empty: false, n: null, s: t };
};
const NT_UNSORTABLE = /^(|จัดการ|การดำเนินการ|เครื่องมือ|#)$/;
const ntPinned = (tr: Element) => !!tr.querySelector("td[colspan]") || (tr as HTMLElement).dataset.ntPin === "1" ||
  /^(รวม|รวมทั้งสิ้น|ยอดรวม|รวมทั้งหมด)$/.test(Array.from(tr.children).map((c) => ntCellText(c)).find(Boolean) || "");
const ntPinnedElement = (el: unknown): boolean => {
  if (!React.isValidElement(el)) return false;
  const props = el.props as { pin?: boolean; "data-nt-pin"?: string; colSpan?: number } | null;
  if (!props) return false;
  return Boolean(props.pin || props["data-nt-pin"] === "1" || (typeof props.colSpan === "number" && props.colSpan > 1));
};

export function NexusTable({
  headers,
  children,
  className,
  minWidth = "min-w-[700px]",
  itemCount,
  totalCount,
  pageSize,
  pageSizeOptions = [25, 50, 100],
  stickyMaxHeight,
}: {
  headers: string[],
  children: React.ReactNode,
  className?: string,
  minWidth?: string,
  itemCount?: number,
  totalCount?: number,
  /** แบ่งหน้าแสดงทีละกี่แถว (opt-in · ไม่ส่ง = แสดงครบเหมือนเดิม · เรียงทั้งตารางก่อนแบ่งหน้า) */
  pageSize?: number,
  /** ตัวเลือกจำนวนแถวต่อหน้าเมื่อเปิด pageSize */
  pageSizeOptions?: number[],
  /** คลาสจำกัดความสูงเพื่อให้หัวตาราง sticky เกาะด้านบนได้จริง เช่น "max-h-[68vh]" */
  stickyMaxHeight?: string,
}) {
  // [Responsive Table] ตารางพอดีพื้นที่ 13"-27" เสมอ:
  // - ทุกช่องเป็นบรรทัดเดียว คอลัมน์กว้างตามข้อมูล (table-layout auto)
  // - หัวคอลัมน์และข้อมูลจัดตำแหน่งเดียวกันตามชนิดข้อมูล (nexusColumnAlign)
  // - ถ้ากว้างเกินพื้นที่ จะย่อเฉพาะคอลัมน์ข้อความยาว (ชิดซ้าย) ให้พอดี แสดง "…" และ tooltip ข้อความเต็ม
  //   ตัวเลข รหัส วันที่ สถานะ ไม่ถูกย่อ และไม่มี scrollbar ย่อยในตาราง
  // - minWidth เก็บไว้เพื่อความเข้ากันได้ของ props เดิม แต่ไม่บังคับใช้แล้ว
  void minWidth;
  const tableId = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const aligns = React.useMemo(() => headers.map(nexusColumnAlign), [headers]);
  const kinds = React.useMemo(() => headers.map(nexusColumnKind), [headers]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  // เรียงข้อมูล: อ่านค่าจากช่องที่แสดงจริง แล้วให้ React จัดลำดับแถวใหม่ (ไม่แก้ DOM เอง)
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [order, setOrder] = useState<string[] | null>(null);
  const [sortable, setSortable] = useState(true);
  const [detail, setDetail] = useState<{ title: string; href: string; items: { label: string; value: string }[] } | null>(null);
  const [activePageSize, setActivePageSize] = useState<number>(pageSize ?? 0);
  const [extraPinnedSig, setExtraPinnedSig] = useState("");
  const extraPinnedSet = React.useMemo(
    () => new Set(extraPinnedSig ? extraPinnedSig.split("\0") : []),
    [extraPinnedSig]
  );
  const items = React.Children.toArray(children) as React.ReactElement[];
  const byKey = new Map(items.map((c) => [String(c.key), c]));
  const shown = order ? [...order.filter((k) => byKey.has(k)).map((k) => byKey.get(k)!), ...items.filter((c) => !order.includes(String(c.key)))] : items;
  const shownKeys = shown.map((c) => String(c.key));
  const shownSig = shownKeys.join("|");
  // แยกแถวข้อมูลออกจากแถว pin (ไม่นับแถว pin ใน pageSize และข้อความ "แสดง X–Y จาก N")
  const dataRowDomIndices: number[] = [];
  const dataRowKeys: string[] = [];
  for (let i = 0; i < shown.length; i++) {
    const key = shownKeys[i];
    if (!ntPinnedElement(shown[i]) && !extraPinnedSet.has(key)) {
      dataRowDomIndices.push(i + 1);
      dataRowKeys.push(key);
    }
  }
  const dataCount = dataRowDomIndices.length;
  const dataRowDomSig = dataRowDomIndices.join(",");
  // ลายเซ็น "ชุด" key ของแถวข้อมูล (เรียงคีย์เพื่อไม่ให้การสลับลำดับหรืออัปเดตค่าในแถวเดิมรีเซ็ตหน้า)
  const keySetSig = Array.from(new Set(dataRowKeys)).sort().join("\0");
  const [pageState, setPageState] = useState<{ sig: string; page: number }>({ sig: keySetSig, page: 0 });
  const page = pageState.sig === keySetSig ? pageState.page : 0;
  const setPage = React.useCallback(
    (next: number | ((prev: number) => number)) => {
      setPageState((cur) => {
        const base = cur.sig === keySetSig ? cur.page : 0;
        const value = typeof next === "function" ? next(base) : next;
        return { sig: keySetSig, page: value };
      });
    },
    [keySetSig]
  );
  useEffect(() => {
    setPageState((cur) => (cur.sig === keySetSig ? cur : { sig: keySetSig, page: 0 }));
  }, [keySetSig]);
  useEffect(() => {
    setActivePageSize(pageSize ?? 0);
    setPageState((cur) => (cur.page === 0 ? cur : { sig: cur.sig, page: 0 }));
  }, [pageSize]);
  const normalizedSizes = React.useMemo(() => {
    if (!pageSize || pageSize <= 0) return [] as number[];
    const set = new Set<number>([pageSize, ...pageSizeOptions.filter((n) => n > 0)]);
    return Array.from(set).sort((a, b) => a - b);
  }, [pageSize, pageSizeOptions]);
  const minPagerRows = normalizedSizes[0] || activePageSize;
  const showPager = Boolean(pageSize && pageSize > 0 && dataCount > minPagerRows);
  const paginationActive = activePageSize > 0 && dataCount > activePageSize;
  const totalPages = activePageSize > 0 ? Math.max(1, Math.ceil(dataCount / activePageSize)) : 1;
  const safePage = Math.min(page, totalPages - 1);
  const pageStart = dataCount === 0 ? 0 : safePage * activePageSize + 1;
  const pageEnd = Math.min(dataCount, (safePage + 1) * activePageSize);
  React.useLayoutEffect(() => {
    if (!pageSize || pageSize <= 0) {
      if (extraPinnedSig) setExtraPinnedSig("");
      return;
    }
    const tbody = tableRef.current?.tBodies[0];
    if (!tbody) return;
    const trs = Array.from(tbody.rows);
    if (trs.length !== shownKeys.length) {
      if (extraPinnedSig) setExtraPinnedSig("");
      return;
    }
    const extra: string[] = [];
    for (let i = 0; i < trs.length; i++) {
      if (!ntPinnedElement(shown[i]) && ntPinned(trs[i])) extra.push(shownKeys[i]);
    }
    const nextSig = extra.join("\0");
    if (nextSig !== extraPinnedSig) setExtraPinnedSig(nextSig);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageSize, shownSig, children, extraPinnedSig]);
  React.useLayoutEffect(() => {
    if (!sort) { if (order) setOrder(null); return; }
    const tbody = tableRef.current?.tBodies[0];
    if (!tbody) return;
    const trs = Array.from(tbody.rows);
    // แถวที่แสดงไม่ตรงกับรายการ (เช่น หนึ่งรายการมีหลายแถว) → ตารางนี้เรียงไม่ได้
    if (trs.length !== shownKeys.length) { setSortable(false); setSort(null); return; }
    const entries = trs.map((tr, i) => ({ key: shownKeys[i], pin: ntPinned(tr), v: ntSortValue(ntCellText(tr.cells[sort.col])), i }));
    const firstRow = entries.findIndex((e) => !e.pin);
    const lead = firstRow < 0 ? entries : entries.slice(0, firstRow);
    const rows = entries.filter((e) => !e.pin);
    const tail = firstRow < 0 ? [] : entries.slice(firstRow).filter((e) => e.pin);
    rows.sort((a, b) => {
      if (a.v.empty !== b.v.empty) return a.v.empty ? 1 : -1;
      const d = a.v.n !== null && b.v.n !== null ? a.v.n - b.v.n : a.v.s.localeCompare(b.v.s, "th", { numeric: true, sensitivity: "base" });
      return d ? d * sort.dir : a.i - b.i;
    });
    const next = [...lead, ...rows, ...tail].map((e) => e.key);
    if (next.join("|") !== shownSig) setOrder(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, shownSig, children]);
  const clickHeader = (i: number) => {
    if (!sortable || NT_UNSORTABLE.test(String(headers[i] || "").trim())) return;
    setPage(0);
    setSort((cur) => (!cur || cur.col !== i ? { col: i, dir: 1 } : cur.dir === 1 ? { col: i, dir: -1 } : null));
  };
  const ctx = React.useMemo(() => ({
    open: (tr: HTMLTableRowElement) => {
      if (ntPinned(tr)) return;
      const list = headers.map((h, i) => ({ label: String(h || "").trim(), value: ntCellText(tr.cells[i]) })).filter((x) => x.label && !NT_UNSORTABLE.test(x.label));
      if (!list.some((x) => x.value)) return;
      // หัวข้อ: คอลัมน์ "ชื่อ…" ก่อน → ข้อความแรกที่ไม่ใช่ตัวเลข · ลิงก์ในแถว (ถ้ามี) = ปุ่มเปิดหน้ารายละเอียด
      const title = list.find((x) => /ชื่อ|รายการ|สินค้า|ลูกค้า|ผู้ขาย/.test(x.label) && x.value)?.value
        || list.find((x) => x.value && !/^[\d.,\s฿%-]+$/.test(x.value) && x.value.length > 2)?.value || list[0].value;
      const href = tr.querySelector<HTMLAnchorElement>("a[href^='/']")?.getAttribute("href") || "";
      setDetail({ title, href, items: list });
    },
  }), [headers]);
  useEffect(() => {
    if (!detail) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setDetail(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [detail]);

  const alignCss = React.useMemo(() => {
    const tSel = `table[data-nt="${tableId}"]`;
    const tdBase = `${tSel}>tbody>tr>td:not([colspan])`;
    const thBase = `${tSel}>thead>tr>th`;
    const hasPrimary = kinds.includes("primary");
    const hasText = kinds.some((k) => k === "primary" || k === "secondary");
    const colCss = aligns.map((a, i) => {
      const td = `${tdBase}:nth-child(${i + 1})`;
      const th = `${thBase}:nth-child(${i + 1})`;
      const kind = kinds[i];
      const rules = [
        `${td}{text-align:${a}}`,
        `${td}>.nt-cell>.flex,${td}>.nt-cell>.inline-flex{justify-content:${FLEX_JUSTIFY[a]}}`,
        `${td}>.nt-cell>.flex-col{align-items:${FLEX_JUSTIFY[a]}}`,
      ];
      if (kind === "primary" || kind === "secondary") {
        // คอลัมน์ข้อความ: ย่อได้แยกต่อคอลัมน์เมื่อพื้นที่ไม่พอ (primary ได้พื้นที่ก่อน secondary)
        rules.push(`${td}>.nt-cell{max-width:var(--nt-c${i},none);overflow:hidden;text-overflow:ellipsis}`);
        rules.push(`${td}>.nt-cell>*{max-width:100%;overflow:hidden;text-overflow:ellipsis}`);
        if (kind === "secondary" && hasPrimary) {
          rules.push(`${th},${td}{width:1%}`);
        }
      } else if (hasText || kind === "action") {
        // คอลัมน์รหัส/วันที่/สถานะ/หน่วย/ตัวเลข/จัดการ: กว้างเท่าเนื้อหา ไม่ขยายโล่งบนจอกว้าง
        rules.push(`${th},${td}{width:1%}`);
      }
      return rules.join("");
    }).join("");
    if (!paginationActive || !dataRowDomSig) return colCss;
    // แบ่งหน้าด้วย CSS เพื่อคง DOM แถวทั้งหมดให้ระบบเรียงอัตโนมัติ (auto-sort) เรียงครบทั้งตาราง และข้ามแถว pin
    const domIdx = dataRowDomSig.split(",").map(Number);
    const hidden = [...domIdx.slice(0, safePage * activePageSize), ...domIdx.slice(pageEnd)];
    if (hidden.length === 0) return colCss;
    const rowSel = `table[data-nt="${tableId}"]>tbody>tr:not([data-nt-pin="1"])`;
    const pageRules: string[] = [];
    for (let i = 0; i < hidden.length; ) {
      const start = hidden[i];
      let end = start;
      while (i + 1 < hidden.length && hidden[i + 1] === end + 1) {
        i++;
        end = hidden[i];
      }
      i++;
      if (start === end) pageRules.push(`${rowSel}:nth-child(${start}){display:none}`);
      else if (start === 1) pageRules.push(`${rowSel}:nth-child(-n+${end}){display:none}`);
      else if (end === shown.length) pageRules.push(`${rowSel}:nth-child(n+${start}){display:none}`);
      else pageRules.push(`${rowSel}:nth-child(n+${start}):nth-child(-n+${end}){display:none}`);
    }
    return colCss + pageRules.join("");
  }, [aligns, kinds, tableId, paginationActive, dataRowDomSig, safePage, activePageSize, pageEnd, shown.length]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const table = tableRef.current;
    if (!wrap || !table) return;
    let frame = 0;
    let lastAvail = -1;
    let fitting = false;

    const PRIMARY_MIN = 160;
    const SECONDARY_MIN = 96;
    const SECONDARY_FLOOR = 64;
    const PRIMARY_FLOOR = 96;

    const hasPrimary = kinds.includes("primary");
    const primaryCols = kinds
      .map((k, i) => (k === "primary" || (!hasPrimary && k === "secondary") ? i : -1))
      .filter((i) => i >= 0);
    const secondaryCols = hasPrimary
      ? kinds.map((k, i) => (k === "secondary" ? i : -1)).filter((i) => i >= 0)
      : [];
    const allTextCols = [...secondaryCols, ...primaryCols];

    const waterFill = (cols: number[], widths: number[], minW: number, overflow: number): number => {
      if (overflow <= 0 || cols.length === 0) return overflow;
      const sorted = [...cols].sort((a, b) => widths[b] - widths[a]);
      let rem = overflow;
      let cap = widths[sorted[0]];
      if (cap <= minW) return rem;
      for (let k = 0; k < sorted.length && rem > 0; k++) {
        const next = k + 1 < sorted.length ? Math.max(widths[sorted[k + 1]], minW) : minW;
        if (cap <= next) {
          cap = next;
          continue;
        }
        const room = (cap - next) * (k + 1);
        if (room >= rem) {
          cap -= rem / (k + 1);
          rem = 0;
        } else {
          rem -= room;
          cap = next;
        }
      }
      const finalCap = Math.max(minW, cap);
      for (const i of sorted) {
        if (widths[i] > finalCap) widths[i] = finalCap;
      }
      return rem;
    };

    const fitColumns = (force = false) => {
      if (fitting) return;
      const avail = wrap.clientWidth;
      if (avail <= 0) return;
      if (!force && Math.abs(avail - lastAvail) < 1) return;
      fitting = true;
      lastAvail = avail;
      try {
        for (let i = 0; i < kinds.length; i++) table.style.removeProperty(`--nt-c${i}`);
        const need = table.scrollWidth;
        const ths = Array.from(table.querySelectorAll<HTMLTableCellElement>("thead th"));
        const firstRow = Array.from(table.tBodies[0]?.rows || []).find((r) => !r.querySelector("td[colspan]"));

        if (need > avail + 1 && allTextCols.length > 0) {
          const natural = ths.map((th) => th.getBoundingClientRect().width || 0);
          const pads = ths.map((th, i) => {
            const refEl = firstRow?.cells[i] || th;
            const cs = getComputedStyle(refEl);
            return (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) || 20;
          });
          const target = [...natural];
          let overflow = need - avail + 2;

          // ขั้นที่ 1: ย่อคอลัมน์ข้อความรองก่อน (ลงถึง 96px) โดยคงคอลัมน์ชื่อ/รายการไว้เต็มที่
          overflow = waterFill(secondaryCols, target, SECONDARY_MIN, overflow);
          // ขั้นที่ 2: ถ้ายังไม่พอ ย่อคอลัมน์ชื่อ/รายการ (ลงถึง 160px)
          overflow = waterFill(primaryCols, target, PRIMARY_MIN, overflow);

          // ขั้นที่ 3 (เฉพาะจอเดสก์ท็อป >= 768px · มือถือให้เลื่อนแนวนอนได้โดยไม่บีบจนอ่านไม่ออก)
          if (avail >= 768 && overflow > 0) {
            overflow = waterFill(secondaryCols, target, SECONDARY_FLOOR, overflow);
            if (overflow > 0) overflow = waterFill(primaryCols, target, PRIMARY_FLOOR, overflow);
            if (overflow > 0) waterFill(primaryCols, target, SECONDARY_FLOOR, overflow);
          }

          const applyTargets = () => {
            for (const i of allTextCols) {
              if (target[i] < natural[i] - 0.5) {
                const inner = Math.max(36, Math.floor(target[i] - pads[i]));
                table.style.setProperty(`--nt-c${i}`, `${inner}px`);
              } else {
                table.style.removeProperty(`--nt-c${i}`);
              }
            }
          };
          applyTargets();

          // วัดซ้ำให้พอดีจริงบนเดสก์ท็อป (เผื่อความต่าง padding/ฟอนต์เล็กน้อย โดยย่อคอลัมน์รองก่อน)
          if (avail >= 768) {
            for (let pass = 0; pass < 4 && table.scrollWidth > avail + 1; pass++) {
              let delta = table.scrollWidth - avail + 2;
              delta = waterFill(secondaryCols, target, SECONDARY_FLOOR, delta);
              if (delta > 0) delta = waterFill(primaryCols, target, PRIMARY_FLOOR, delta);
              if (delta > 0) waterFill(primaryCols, target, SECONDARY_FLOOR, delta);
              applyTargets();
            }
          }
        }

        // tooltip ข้อความเต็มเฉพาะช่องที่ถูกย่อ (ข้ามช่องคงที่ เช่น ป้ายสถานะที่มี glow ::before)
        const textColSet = new Set(allTextCols);
        table.querySelectorAll<HTMLTableCellElement>("tbody td:not([colspan])").forEach((td) => {
          const cell = td.querySelector<HTMLElement>(":scope > .nt-cell");
          if (!cell) return;
          const isTextCol = textColSet.has(td.cellIndex);
          const truncated = isTextCol && (
            cell.scrollWidth > cell.clientWidth + 1 ||
            Array.from(cell.children).some((c) => (c as HTMLElement).scrollWidth > (c as HTMLElement).clientWidth + 1)
          );
          if (truncated) cell.setAttribute("title", (cell.textContent || "").trim());
          else if (cell.dataset.ntTitle !== "1") cell.removeAttribute("title");
        });
      } finally {
        fitting = false;
      }
    };

    const schedule = (force = false) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitColumns(force));
    };
    schedule(true);
    const ro = new ResizeObserver(() => schedule(false));
    ro.observe(wrap);
    const mo = new MutationObserver(() => schedule(true));
    const tbody = table.querySelector("tbody");
    if (tbody) mo.observe(tbody, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
    };
  }, [kinds, safePage, activePageSize]);

  // จอมือถือ (< 768px): ตารางกว้างกว่าจอเลื่อนแนวนอนในกรอบได้ — ไม่เช่นนั้นคอลัมน์ขวาถูกตัดหายโดยเลื่อนดูไม่ได้ (จอ 13"-27" ยังพอดีพื้นที่แบบเดิม)
  return (
    <div ref={wrapRef} className={cn("nexus-table-wrap w-full rounded-2xl border border-white/5 bg-black/[0.15] backdrop-blur-md relative max-md:overflow-x-auto", stickyMaxHeight && "overflow-y-auto custom-scrollbar", stickyMaxHeight)}>
      <style dangerouslySetInnerHTML={{ __html: alignCss }} />
      <table ref={tableRef} data-nt={tableId} className={cn("nexus-table w-full table-auto border-collapse", className)}>
        <thead className="sticky top-0 z-20">
          <tr className="bg-surface-0/95 border-b border-white/5 shadow-sm">
            {headers.map((header, i) => {
              const canSort = sortable && !NT_UNSORTABLE.test(String(header || "").trim());
              const on = sort?.col === i;
              return (
                <th
                  key={i}
                  onClick={canSort ? () => clickHeader(i) : undefined}
                  aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}
                  title={canSort ? "คลิกเพื่อเรียงข้อมูล" : undefined}
                  className={cn(
                    "px-2.5 2xl:px-4 py-2.5 text-[12px] 2xl:text-[12px] font-medium text-white/60 tracking-wide leading-tight whitespace-nowrap align-middle",
                    "first:rounded-tl-2xl last:rounded-tr-2xl first:pl-4 last:pr-4",
                    aligns[i] === "right" ? "text-right" : aligns[i] === "center" ? "text-center" : "text-left",
                    canSort && "cursor-pointer select-none hover:text-white group/th",
                    on && "text-nexus-teal"
                  )}
                >
                  <span className="inline-flex items-center gap-1">
                    {header}
                    {canSort && (on
                      ? (sort!.dir === 1 ? <ArrowUp size={11} className="shrink-0" /> : <ArrowDown size={11} className="shrink-0" />)
                      : <ArrowUpDown size={11} className="shrink-0 opacity-0 group-hover/th:opacity-50 transition-opacity" />)}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          <NtCtx.Provider value={ctx}>{shown}</NtCtx.Provider>
        </tbody>
      </table>
      {detail && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="รายละเอียด" data-nt-detail>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDetail(null)} />
          <div className="relative w-[min(560px,94vw)] max-h-[80vh] flex flex-col rounded-2xl border border-white/10 bg-surface-1 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3 px-5 py-4 border-b border-white/10">
              <p className="flex-1 text-[14px] font-bold text-white leading-snug break-words">{detail.title}</p>
              <PillButton variant="ghost" className="h-8 w-8 px-0 shrink-0" aria-label="ปิด" onClick={() => setDetail(null)}><X size={16} /></PillButton>
            </div>
            <dl className="overflow-y-auto custom-scrollbar px-5 py-3 divide-y divide-white/5">
              {detail.items.map((x, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,38%)_1fr] gap-3 py-2">
                  <dt className="text-[12px] text-white/50">{x.label}</dt>
                  <dd className="text-[14px] text-white break-words whitespace-pre-wrap">{x.value || "-"}</dd>
                </div>
              ))}
            </dl>
            {detail.href && (
              <div className="px-5 py-3 border-t border-white/10 flex justify-end">
                <a href={detail.href} className="text-[12px] font-bold text-nexus-teal hover:underline">เปิดหน้ารายละเอียด</a>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
      {showPager ? (
        <div
          data-nt-pager=""
          className={cn(
            "px-4 py-2.5 border-t border-white/5 flex flex-wrap items-center justify-between gap-2 bg-surface-0/85",
            stickyMaxHeight && "sticky bottom-0 z-20 backdrop-blur-md"
          )}
        >
          <p className="text-[12px] text-white/60 font-medium mono-numbers">
            แสดง {pageStart.toLocaleString("th-TH")}–{pageEnd.toLocaleString("th-TH")} จาก {dataCount.toLocaleString("th-TH")} รายการ
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {normalizedSizes.length > 1 && (
              <div className="inline-flex items-center gap-1 text-[12px] text-white/50">
                <span>แสดง</span>
                {normalizedSizes.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setActivePageSize(n);
                      setPage(0);
                    }}
                    className={cn(
                      "mi-focus px-2 py-0.5 rounded-full font-mono text-[12px] font-bold transition-colors",
                      activePageSize === n
                        ? "bg-nexus-teal/15 text-nexus-teal border border-nexus-teal/35"
                        : "text-white/55 hover:text-white border border-transparent"
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
            )}
            <div className="inline-flex items-center gap-1.5">
              <PillButton
                type="button"
                variant="glass"
                className="h-8 px-2.5"
                disabled={safePage <= 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                aria-label="หน้าก่อนหน้า"
              >
                <ChevronLeft size={14} aria-hidden="true" />
                ก่อนหน้า
              </PillButton>
              <span className="px-2 text-[12px] font-mono font-semibold text-white/75 whitespace-nowrap">
                {safePage + 1} / {totalPages}
              </span>
              <PillButton
                type="button"
                variant="glass"
                className="h-8 px-2.5"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                aria-label="หน้าถัดไป"
              >
                ถัดไป
                <ChevronRight size={14} aria-hidden="true" />
              </PillButton>
            </div>
          </div>
        </div>
      ) : (itemCount !== undefined || totalCount !== undefined) && (
        <div className="px-4 py-2.5 border-t border-white/5 flex items-center justify-between">
          <p className="text-xs text-slate-400 font-medium">
            แสดง 1-{itemCount || 0} จาก {totalCount || itemCount || 0} รายการ
          </p>
        </div>
      )}
    </div>
  );
}

export function NexusTableRow({ children, onClick, className, title, pin }: { children: React.ReactNode, onClick?: () => void, className?: string, title?: string, pin?: boolean }) {
  // แถวที่ไม่มีปลายทางให้กด: กดแล้วเปิดรายละเอียดทุกคอลัมน์ (ยกเว้นกดปุ่ม/ช่องกรอก/ลิงก์ในแถว หรือกำลังเลือกข้อความ)
  const nt = React.useContext(NtCtx);
  const openDetail = !onClick && nt ? (e: React.MouseEvent<HTMLTableRowElement>) => {
    // คลิกในชั้นลอย (dropdown/เมนูที่ portal ไป body) ส่งผ่าน React มาถึงแถว แต่ไม่ได้อยู่ในแถวจริง → ไม่เปิดรายละเอียด
    if (!e.currentTarget.contains(e.target as Node)) return;
    if ((e.target as HTMLElement).closest("button,a,input,select,textarea,label,[role=button],[role=checkbox],[role=combobox],[role=option],[data-no-detail]")) return;
    if (window.getSelection()?.toString()) return;
    nt.open(e.currentTarget);
  } : undefined;
  return (
    <tr
      onClick={onClick || openDetail}
      title={title}
      data-nt-pin={pin ? "1" : undefined}
      className={cn(
        "group cursor-pointer transition-all duration-300 h-12 hover:bg-white/[0.03]",
        className
      )}
    >
      {children}
    </tr>
  );
}

export function NexusTableCell({
  children,
  className,
  mono = false,
  wrap = false,
  colSpan,
  align,
  variant,
  title,
  maxWidth,
  onClick
}: {
  children: React.ReactNode,
  className?: string,
  mono?: boolean,
  wrap?: boolean,
  colSpan?: number,
  align?: "left" | "center" | "right",
  variant?: "text" | "code" | "numeric",
  title?: string,
  maxWidth?: string,
  onClick?: React.MouseEventHandler<HTMLTableCellElement>
}) {
  // ตำแหน่งซ้าย/กลาง/ขวา กำหนดจากหัวคอลัมน์ใน NexusTable (align/className ของช่องใช้เฉพาะแถวที่ colSpan)

  return (
    <td
      colSpan={colSpan}
      onClick={onClick}
      className={cn(
        "px-2.5 2xl:px-4 py-2 first:pl-4 last:pr-4 text-[12px] 2xl:text-[14px] font-normal text-white/80 transition-colors duration-300 align-middle",
        // ทุกช่องบรรทัดเดียว (ยกเว้นแถวข้อความที่ต้องการตัดบรรทัด เช่น ข้อความว่าง/คำอธิบาย ที่ระบุ wrap)
        wrap || colSpan ? "whitespace-normal leading-relaxed" : "whitespace-nowrap",
        mono && "font-mono text-nexus-teal tracking-normal font-bold [font-style:normal!important]",
        variant === "code" && "font-mono text-nexus-teal",
        variant === "numeric" && "font-mono",
        maxWidth && maxWidth,
        align === "center" && "text-center",
        align === "right" && "text-right",
        align === "left" && "text-left",
        className
      )}
    >
      <div className="nt-cell" data-nt-title={title ? "1" : undefined} title={title || undefined}>
        {children}
      </div>
    </td>
  );
}

/* 
 * Strategic Table V3.1 Standard (Scientific Aesthetic)
 * Used as the primary data listing core for the entire system.
 */
export function StrategicTable({ 
  headers, 
  children, 
  className 
}: { 
  headers: string[], 
  children: React.ReactNode, 
  className?: string 
}) {
  return (
    <div className={cn("w-full overflow-x-auto no-scrollbar", className)}>
      <table className="w-full border-separate border-spacing-y-3">
        <thead>
          <tr>
            {headers.map((header, i) => (
              <th 
                key={i} 
                className={cn(
                  "px-8 py-2 text-[12px] font-medium text-white/50 tracking-wider whitespace-nowrap",
                  (header.includes("มูลค่า") || header.includes("ยอด") || header.toLowerCase().includes("amount") || header.includes("รหัส") || header.toLowerCase().includes("sku") || header.toLowerCase().includes("code")) ? "text-right" : 
                  (header.includes("สถานะ") || header.includes("วันที่") || header.toLowerCase().includes("date") || header.toLowerCase().includes("status")) ? "text-center" : 
                  "text-left"
                )}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function StrategicRow({ children, onClick, className }: { children: React.ReactNode, onClick?: () => void, className?: string }) {
  return (
    <tr 
      onClick={onClick}
      className={cn(
        "group cursor-pointer transition-all duration-500",
        "bg-surface-0/60 hover:bg-white/[0.04] border border-white/5",
        className
      )}
    >
      {children}
    </tr>
  );
}

export function StrategicCell({ 
  children, 
  className, 
  isId = false,
  isAmount = false,
  isStatus = false
}: { 
  children: React.ReactNode, 
  className?: string, 
  isId?: boolean,
  isAmount?: boolean,
  isStatus?: boolean
}) {
  return (
    <td 
      className={cn(
        "px-8 py-5 text-[14px] font-bold text-white/80 first:rounded-l-[2rem] last:rounded-r-[2rem] border-t border-b border-white/5 first:border-l last:border-r transition-all duration-500",
        isId && "font-mono text-nexus-teal tracking-normal font-black",
        isAmount && "text-right font-mono text-white",
        isStatus && "text-right",
        className
      )}
    >
      {children}
    </td>
  );
}

export function StrategicStatus({ status, label }: { status: "pending" | "success" | "danger" | "warning", label: string }) {
  const styles = {
    pending: "bg-warning/10 text-warning border-warning/20 shadow-[0_0_15px_rgba(255,197,61,0.1)]",
    warning: "bg-warning/10 text-warning border-warning/20 shadow-[0_0_15px_rgba(255,197,61,0.1)]",
    success: "bg-nexus-teal/10 text-nexus-teal border-nexus-teal/20 shadow-[0_0_15px_rgb(var(--nexus-teal-rgb)/0.1)]",
    danger: "bg-danger/10 text-danger border-danger/20 shadow-[0_0_15px_rgba(255,77,79,0.1)]",
  };

  return (
    <span className={cn(
      "px-6 py-1.5 rounded-full text-[11px] font-black uppercase border tracking-[0.2em] whitespace-nowrap",
      styles[status]
    )}>
      {label}
    </span>
  );
}

/* Signature Ambient Background Glow - Shared System Identity */
export function SignatureGlow({ 
  color = "teal", 
  size = "md",
  className 
}: { 
  color?: "teal" | "blue" | "emerald" | "amber" | "rose" | "purple" | string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizeClasses = 
    size === "sm" ? "w-16 h-16 blur-[30px]" :
    size === "lg" ? "w-32 h-32 blur-[60px]" :
    "w-20 h-20 blur-[40px]";

  const colorClasses = 
    color === "teal" ? "bg-nexus-teal" :
    color === "blue" ? "bg-nexus-blue" :
    color === "emerald" ? "bg-emerald-500" :
    color === "amber" ? "bg-amber-500" :
    color === "rose" ? "bg-rose-500" :
    color === "purple" ? "bg-purple-500" :
    color.startsWith("bg-") ? color : `bg-${color}`;

  return (
    <div 
      className={cn(
        "absolute -right-4 -top-4 rounded-full opacity-0 group-hover:opacity-15 transition-all duration-1000 pointer-events-none z-0",
        sizeClasses,
        colorClasses,
        className
      )} 
    />
  );
}

/* Master Metric Card - Shared across all pages */
export function MasterMetricCard({ 
  icon, 
  label, 
  value, 
  color, 
  neon, 
  onClick,
  compact = true,
  className
}: { 
  icon: any, 
  label: string, 
  value: string, 
  color: string, 
  neon?: string, 
  onClick?: () => void,
  compact?: boolean,
  className?: string
}) {
  const isEmerald = color.includes("emerald");
  const isCyan = color.includes("cyan");
  const isAmber = color.includes("amber");
  const isRose = color.includes("rose");
  const isTeal = color.includes("nexus-teal");
  const isBlue = color.includes("nexus-blue");
  const isDanger = color.includes("danger");
  const isWarning = color.includes("warning");
  
  const theme = {
    border: isEmerald ? "border-emerald-500/10 hover:border-emerald-500/30" :
            isCyan ? "border-cyan-500/10 hover:border-cyan-500/30" :
            isAmber ? "border-amber-500/10 hover:border-amber-500/30" :
            isRose ? "border-rose-500/10 hover:border-rose-500/30" :
            isTeal ? "border-nexus-teal/10 hover:border-nexus-teal/30" :
            isBlue ? "border-nexus-blue/10 hover:border-nexus-blue/30" :
            isDanger ? "border-danger/10 hover:border-danger/30" :
            isWarning ? "border-warning/10 hover:border-warning/30" :
            "border-white/5 hover:border-white/20",
    bgIcon: isEmerald ? "bg-emerald-500/20 text-emerald-400" :
            isCyan ? "bg-cyan-500/20 text-cyan-400" :
            isAmber ? "bg-amber-500/20 text-amber-400" :
            isRose ? "bg-rose-500/20 text-rose-400" :
            isTeal ? "bg-nexus-teal/20 text-nexus-teal" :
            isBlue ? "bg-nexus-blue/20 text-nexus-blue" :
            isDanger ? "bg-danger/20 text-danger" :
            isWarning ? "bg-warning/20 text-warning" :
            "bg-white/10 text-white/60",
    shadow: isEmerald ? "shadow-[0_0_20px_rgba(16,185,129,0.02)]" :
            isCyan ? "shadow-[0_0_20px_rgba(6,182,212,0.02)]" :
            isAmber ? "shadow-[0_0_20px_rgba(245,158,11,0.02)]" :
            isRose ? "shadow-[0_0_20px_rgba(244,63,94,0.02)]" :
            isTeal ? "shadow-[0_0_20px_rgb(var(--nexus-teal-rgb)/0.02)]" :
            isBlue ? "shadow-[0_0_20px_rgba(0,102,255,0.02)]" :
            isDanger ? "shadow-[0_0_20px_rgba(255,77,79,0.02)]" :
            isWarning ? "shadow-[0_0_20px_rgba(255,197,61,0.02)]" :
            "shadow-none"
  };

  if (compact) {
    return (
      <div 
        className={cn(
          "group relative flex items-center gap-3 2xl:gap-5 p-4 2xl:p-5 rounded-2xl bg-surface-0/60 backdrop-blur-xl border overflow-hidden transition-all duration-500",
          "hover:bg-white/[0.04] shadow-lg",
          onClick && "cursor-pointer active:scale-95",
          theme.border,
          theme.shadow,
          neon ? neon.replace("shadow-neon-", "shadow-[0_0_15px_rgb(var(--nexus-teal-rgb)/0.08)]_") : "",
          className
        )}
        onClick={onClick}
      >
        {/* Dynamic Background Glow */}
        <SignatureGlow color={color.replace('text-', '')} size="md" />

        <div className={cn(
          "w-9 h-9 rounded-full flex items-center justify-center transition-all flex-shrink-0 border border-white/5",
          theme.bgIcon
        )}>
          {React.cloneElement(icon as React.ReactElement, { size: 18 })}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold text-white/20 uppercase tracking-[0.1em] leading-tight break-words group-hover:text-white/40 transition-colors">{label}</p>
          <p className="text-xl 2xl:text-2xl font-black text-white mt-2 leading-none tracking-tight mono-numbers whitespace-nowrap">{value}</p>
        </div>
        
        {onClick && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-all duration-500 pointer-events-none">
             <div className={cn("w-6 h-6 rounded-full flex items-center justify-center bg-white/5 text-white/20", color.replace('text-', 'hover:text-'))}>
                <ChevronLeft className="rotate-180" size={12} />
             </div>
          </div>
        )}
        
        {/* Scanline */}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/[0.02] to-transparent h-[1px] w-full -translate-y-full group-hover:animate-[scanline_2.5s_linear_infinite] pointer-events-none" />
      </div>
    );
  }

  return (
    <div className={cn(
      "group relative p-8 rounded-[2rem] bg-surface-0/60 backdrop-blur-xl border border-white/5 overflow-hidden transition-all duration-700",
      "hover:bg-white/[0.04] hover:border-white/20 hover:-translate-y-1 shadow-2xl",
      onClick && "cursor-pointer active:scale-95",
      neon,
      className
    )} onClick={onClick}>
      {/* Dynamic Background Glow */}
      <SignatureGlow color={color.replace('text-', '')} size="lg" />
      
      <div className="relative z-10 flex items-start justify-between">
        <div className="space-y-6">
          <div className={cn(
          "w-9 h-9 rounded-full flex items-center justify-center transition-all mb-6 border border-white/5",
          theme.bgIcon
        )}>
          {React.cloneElement(icon as React.ReactElement, { size: 18 })}
        </div>
          <div className="space-y-1">
             <p className="text-[11px] font-semibold text-white/20 uppercase tracking-[0.2em] group-hover:text-white/40 transition-colors">{label}</p>
             <div className="text-3xl font-black text-white tracking-tighter flex items-baseline gap-1 mono-numbers">
               {value}
             </div>
          </div>
        </div>
        
        {onClick && (
          <div className="opacity-0 group-hover:opacity-100 transition-all duration-700 translate-x-4 group-hover:translate-x-0">
             <div className={cn("w-8 h-8 rounded-full flex items-center justify-center bg-white/5 text-white/20", color.replace('text-', 'hover:text-'))}>
                <ChevronLeft className="rotate-180" size={16} />
             </div>
          </div>
        )}
      </div>
      
      {/* Subtle Tactical Scanline */}
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/[0.03] to-transparent h-[2px] w-full -translate-y-full group-hover:animate-[scanline_3s_linear_infinite] pointer-events-none" />
    </div>
  );
}


export function Modal({ isOpen, onClose, title, children, maxWidth = "max-w-[1600px]" }: { isOpen: boolean, onClose: () => void, title: string, children: React.ReactNode, maxWidth?: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!isOpen || !mounted || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[100000] flex items-center justify-center p-6 animate-in fade-in duration-300 backdrop-blur-[2px]">
      {/* Absolute root backdrop covering EVERYTHING */}
      <div className="fixed inset-0 bg-black/95 backdrop-blur-3xl" onClick={onClose} />
      
      <div className={cn(
        "relative w-full max-w-[95vw] h-[85vh] bg-surface-0 overflow-hidden shadow-[0_0_150px_rgba(0,0,0,1)] rounded-2xl border border-white/10 flex flex-col z-[100001] animate-in zoom-in-95 slide-in-from-bottom-2 duration-300 ease-out",
        maxWidth
      )}>
        {/* Tactical Header */}
        <div className="h-20 flex items-center justify-between px-10 bg-surface-0/90 border-b border-white/10 flex-shrink-0">
          <div className="flex items-center gap-6">
             <div className="w-12 h-12 rounded-xl bg-nexus-teal/10 flex items-center justify-center text-nexus-teal border border-nexus-teal/20 shadow-neon-teal/20">
                <Sparkles size={24} />
             </div>
             <div>
                <h3 className="text-xl font-bold text-white uppercase tracking-tight leading-none">{title}</h3>
                <p className="text-[12px] font-semibold text-nexus-teal/60 uppercase mt-2 tracking-[0.3em] leading-none">MASTER.STRATEGIC.V3.1_STRICT</p>
             </div>
          </div>
          <button 
            onClick={onClose} 
            className={controlSize("w-12 h-12 flex items-center justify-center rounded-full bg-nexus-teal/15 text-nexus-teal border border-nexus-teal/20 hover:bg-nexus-teal/30 hover:text-white transition-all shadow-[0_0_15px_rgb(var(--nexus-teal-rgb)/0.1)]")}
          >
            <X size={22} />
          </button>
        </div>

        {/* Operational Content Container - Ensures internal scrolling */}
        <div className="flex-1 overflow-y-auto relative custom-scrollbar">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function SlideOver({ isOpen, onClose, title, children }: { isOpen: boolean, onClose: () => void, title: string, children: React.ReactNode }) {
  return (
    <>
      <div 
        className={cn(
          "fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm transition-opacity duration-300",
          isOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        )} 
        onClick={onClose} 
      />
      <div 
        className={cn(
          "fixed inset-y-0 right-0 z-[101] w-full max-w-md bg-surface-2 border-l border-white/10 shadow-2xl transform transition-transform duration-300 ease-in-out",
          isOpen ? "translate-x-0" : "translate-x-full"
        )}
      >
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between p-6 border-b border-white/5">
             <h3 className="tactical-label !text-white">{title}</h3>
             <button onClick={onClose} className="p-2 hover:bg-white/5 rounded-full text-white/40 hover:text-white transition-colors">
               <X size={20} />
             </button>
          </div>
          <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
             {children}
          </div>
        </div>
      </div>
    </>
  );
}

export function Toast({ message, isVisible, onClose, type = "success" }: { message: string, isVisible: boolean, onClose: () => void, type?: "success" | "error" | "warning" }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (isVisible) {
      const timer = setTimeout(onClose, 5000);
      return () => clearTimeout(timer);
    }
  }, [isVisible, onClose]);

  if (!isVisible || !mounted || typeof document === "undefined") return null;

  return createPortal(
    <div className={cn(
      "fixed bottom-10 right-10 z-[200000] flex items-center gap-4 px-8 py-5 rounded-2xl border backdrop-blur-3xl shadow-[0_20px_50px_-12px_rgba(0,0,0,0.5)] animate-in slide-in-from-right-10 zoom-in-95 duration-500 ease-out",
      type === "success" ? "bg-nexus-teal/20 border-nexus-teal/30 text-nexus-teal shadow-neon-teal/20" : 
      type === "error" ? "bg-danger/20 border-danger/30 text-danger" : 
      "bg-warning/20 border-warning/30 text-warning"
    )}>
      <div className="w-2 h-2 rounded-full bg-current animate-pulse" />
      <span className="text-[14px] font-semibold uppercase tracking-widest">{message}</span>
      <button onClick={onClose} className="ml-4 p-1 bg-nexus-teal/15 text-nexus-teal border border-nexus-teal/20 hover:bg-nexus-teal/30 hover:text-white rounded-full transition-all">
        <X size={14} />
      </button>
    </div>,
    document.body
  );
}
export function PillBackButton({ onClick }: { onClick: () => void }) {
  return (
    <button 
      onClick={onClick}
      className={controlSize("nexus-btn w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-white/40 hover:text-white hover:bg-white/10 transition-all active:scale-95 group")}
    >
      <ChevronLeft size={18} className="group-hover:-translate-x-0.5 transition-transform" />
    </button>
  );
}

export function NexusDataField({ label, value, highlight = false, className, color }: { label: string, value: string, highlight?: boolean, className?: string, color?: string }) {
  return (
    <div className={cn("flex justify-between items-center py-3 border-b border-white/5 last:border-0", className)}>
       <span className="text-[12px] font-semibold text-white/20 uppercase tracking-widest">{label}</span>
       <span className={cn("text-[14px] font-black", highlight ? "text-nexus-teal drop-shadow-neon" : "text-white/80", color)}>{value}</span>
    </div>
  );
}



// --- CREATABLE COMBOBOX ---
export interface CreatableComboboxProps {
  value: string;
  onChange: (val: string) => void;
  options?: { value: string; label: string }[];
  allowCustom?: boolean;
  className?: string;
  placeholder?: string;
}

export function CreatableCombobox({
  value,
  onChange,
  options = [],
  allowCustom = false,
  className,
  placeholder = "Select or type..."
}: CreatableComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const floatingRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const tip = useOverflowTip(labelRef);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const t = event.target as Node;
      if (containerRef.current?.contains(t) || floatingRef.current?.contains(t)) return;
      setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedLabel = options.find(o => o.value === value)?.label || value || placeholder;

  const filteredOptions = options.filter(o => 
    o.label.toLowerCase().includes(search.toLowerCase()) || 
    o.value.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="relative w-full" ref={containerRef}>
      <div
        onClick={() => {
          tip.hide();
          setIsOpen(!isOpen);
          setSearch("");
        }}
        onMouseEnter={tip.onMouseEnter}
        onMouseLeave={tip.onMouseLeave}
        className={cn(
          "nexus-input h-[var(--control-h-md)] w-full px-3.5 pr-8 rounded-full bg-white/[0.03] border border-white/10 text-white text-[12px] font-semibold focus-within:border-nexus-teal/40 focus-within:bg-white/[0.06] transition-all cursor-pointer flex items-center justify-between group backdrop-blur-sm",
          isOpen && "border-nexus-teal/40 bg-white/[0.06]",
          inputSize(className)
        )}
      >
        <span ref={labelRef} className={cn("truncate min-w-0 flex-1 pr-2", !value && "text-white/40")}>{selectedLabel}</span>
        <ChevronDown 
          className={cn(
            "absolute right-3 top-1/2 -translate-y-1/2 text-white/20 transition-all pointer-events-none",
            isOpen ? "rotate-180 text-nexus-teal" : "group-hover:text-nexus-teal"
          )} 
          size={14} 
        />
      </div>

      <FloatingLayer
        ref={floatingRef}
        anchorRef={containerRef}
        open={isOpen}
        fit
        maxHeight={300}
        className="bg-surface-0/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-[0_20px_50px_-15px_rgba(0,0,0,0.9)] p-1.5 flex flex-col gap-1"
      >
          <input 
            autoFocus
            type="text"
            className="w-full bg-black/40 border border-white/10 rounded-xl h-10 px-4 text-[12px] text-white focus:outline-none focus:border-nexus-teal/50 mb-1"
            placeholder="Search or type new..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClick={(e) => e.stopPropagation()}
          />
          {filteredOptions.length === 0 && search && allowCustom && (
            <div
              className="px-4 py-2.5 rounded-xl text-[12px] text-nexus-teal font-bold hover:bg-nexus-teal/10 cursor-pointer flex items-center gap-2"
              onClick={() => {
                onChange(search);
                setIsOpen(false);
              }}
            >
              <Plus size={14} /> Add "{search}"
            </div>
          )}
          {filteredOptions.map((opt, idx) => (
            <div
              key={idx}
              className={cn(
                "px-4 py-2.5 rounded-xl text-[12px] text-white/70 hover:text-white hover:bg-white/5 cursor-pointer transition-all",
                value === opt.value && "bg-nexus-teal/10 text-nexus-teal font-bold"
              )}
              onClick={() => {
                onChange(opt.value);
                setIsOpen(false);
              }}
            >
              {opt.label}
            </div>
          ))}
          {filteredOptions.length === 0 && (!search || !allowCustom) && (
            <div className="px-4 py-3 text-[12px] text-white/30 text-center">
              No results found
            </div>
          )}
      </FloatingLayer>
      <OverflowTip anchorRef={containerRef} open={tip.show && !isOpen} text={String(selectedLabel || "")} />
    </div>
  );
}

// --- NEXUS DATE PICKER ---
export function NexusDatePicker({ 
  className, 
  value, 
  onChange, 
  disabled,
  ...props 
}: { 
  className?: string, 
  value?: string, 
  onChange?: (e: { target: { value: string } }) => void,
  disabled?: boolean
} & Record<string, any>) {
  return (
    <input 
      type="date"
      value={value || ""}
      disabled={disabled}
      data-filled={value ? "true" : "false"}
      onChange={(e) => onChange?.({ target: { value: e.target.value } })}
      className={cn(
        "nexus-input h-[var(--control-h-sm)] px-3 py-0 leading-[1.9] rounded-full bg-white/[0.03] border border-white/10 text-white text-[12px] font-semibold focus:border-nexus-teal/40 focus:bg-white/[0.06] focus:outline-none transition-all",
        disabled && "opacity-50 cursor-not-allowed",
        inputSize(className)
      )}
      {...props as any}
    />
  );
}


// [PSG-STANDARD-V3] Full Page Layout — ใช้ layout กลางตัวเดียวกับทุกหน้า (แผงขวาอยู่กับที่บนจอใหญ่)
export { default as NexusPageLayout } from "@/components/layout/NexusPageLayout";
// คอมโพเนนต์ฟอร์มกลาง (การ์ด ช่องกรอก ค่าอ่านอย่างเดียว หัวหน้าเอกสาร) — ใช้มาตรฐานเดียวกับหน้าสร้างใบเสนอราคา
export {
  FormCard,
  FormField,
  ReadonlyFieldValue,
  DocumentPageHeader,
  type FormCardAccent,
  type FormCardProps,
  type FormFieldProps,
  type ReadonlyFieldValueProps,
  type DocumentPageHeaderProps,
} from "./FormPrimitives";
export {
  EmptyState,
  EmptyTableRow,
  type EmptyStateProps,
  type EmptyTableRowProps,
} from "./EmptyState";
export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from "./SegmentedControl";
export {
  ActiveFilterChips,
  type ActiveFilterChipsProps,
  type FilterChip,
} from "./ActiveFilterChips";
export {
  RowActionMenu,
  type RowActionItem,
  type RowActionMenuProps,
} from "./RowActionMenu";
export {
  QuickPreviewSheet,
  type QuickPreviewField,
  type QuickPreviewSheetProps,
} from "./QuickPreviewSheet";
export {
  FileDropzone,
  type FileDropzoneProps,
} from "./FileDropzone";
