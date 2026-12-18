"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, Copy, Loader2, RefreshCw, RotateCcw, X } from "lucide-react";
import { cn, PillButton, pillButtonClass } from "./Base";
import {
  useBump,
  useCopy,
  useHoldToConfirm,
  usePullToRefresh,
  useSwipeActions,
  useUndoItems,
} from "@/hooks/useMicroInteractions";
import { MOTION, passwordStrength, undoQueue, type UndoItem } from "@/lib/micro-interactions";

/* ============================================================================
 * 1. ToggleSwitch — สวิตช์เปิด-ปิดมาตรฐาน (role="switch", ใช้คีย์บอร์ดได้)
 * ============================================================================ */

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  /** แสดงสถานะกำลังบันทึก (เช่น ใช้คู่กับ useOptimisticSave) */
  pending?: boolean;
  size?: "sm" | "md";
  id?: string;
  className?: string;
  "aria-label"?: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  pending = false,
  size = "md",
  id,
  className,
  "aria-label": ariaLabel,
}: ToggleSwitchProps) {
  const autoId = useId();
  const switchId = id ?? autoId;
  const isSm = size === "sm";

  return (
    <div className={cn("inline-flex items-center gap-2.5 min-w-0", disabled && "opacity-50", className)}>
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-busy={pending || undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        className={cn(
          "mi-press mi-focus relative inline-flex shrink-0 items-center rounded-full border p-0.5 cursor-pointer disabled:cursor-not-allowed",
          isSm ? "w-9 h-5" : "w-11 h-6",
          checked
            ? "bg-nexus-teal/25 border-nexus-teal/60"
            : "bg-white/10 border-white/15 hover:border-white/25",
          pending && "opacity-80"
        )}
      >
        <span
          aria-hidden="true"
          data-checked={checked ? "true" : "false"}
          className={cn(
            "mi-toggle-thumb block rounded-full shadow-sm",
            isSm ? "w-3.5 h-3.5" : "w-4 h-4",
            checked
              ? cn("bg-nexus-teal", isSm ? "translate-x-4" : "translate-x-5")
              : "bg-white/75 translate-x-0.5"
          )}
        />
      </button>
      {(label !== undefined || description !== undefined) && (
        <label
          htmlFor={switchId}
          className={cn("min-w-0 select-none", disabled ? "cursor-not-allowed" : "cursor-pointer")}
        >
          {label !== undefined && (
            <span className="block text-[14px] font-medium text-white/90 leading-snug">{label}</span>
          )}
          {description !== undefined && (
            <span className="block text-[11px] text-white/50 leading-snug">{description}</span>
          )}
        </label>
      )}
    </div>
  );
}

/* ============================================================================
 * 2. Skeleton & SkeletonRows — โครงร่างขณะโหลด (animate เฉพาะ transform)
 * ============================================================================ */

const SKELETON_ROUNDED = {
  sm: "rounded",
  md: "rounded-md",
  lg: "rounded-xl",
  xl: "rounded-2xl",
  full: "rounded-full",
} as const;

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  width?: string | number;
  height?: string | number;
  rounded?: keyof typeof SKELETON_ROUNDED;
}

export function Skeleton({
  width,
  height,
  rounded = "md",
  className,
  style,
  ...rest
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn("mi-skeleton h-4", SKELETON_ROUNDED[rounded], className)}
      style={{ width, height, ...style }}
      {...rest}
    />
  );
}

const ROW_WIDTHS = ["72%", "54%", "86%", "62%", "48%", "78%"] as const;

export interface SkeletonRowsProps {
  rows?: number;
  columns?: number;
  /** "list" = แถวรายการทั่วไป, "table" = แถว <tr>/<td> สำหรับใส่ใน <tbody> */
  variant?: "list" | "table";
  className?: string;
}

export function SkeletonRows({
  rows = 5,
  columns = 4,
  variant = "list",
  className,
}: SkeletonRowsProps) {
  if (variant === "table") {
    return (
      <>
        {Array.from({ length: rows }).map((_, r) => (
          <tr key={r} aria-hidden="true" className={className}>
            {Array.from({ length: columns }).map((__, c) => (
              <td key={c} className="px-4 py-3">
                <Skeleton className="h-3.5" width={ROW_WIDTHS[(r + c) % ROW_WIDTHS.length]} />
              </td>
            ))}
          </tr>
        ))}
      </>
    );
  }

  return (
    <div role="status" aria-label="กำลังโหลดข้อมูล" className={cn("space-y-2.5", className)}>
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          aria-hidden="true"
          className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3"
        >
          <Skeleton rounded="full" className="h-8 w-8 shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <Skeleton className="h-3.5" width={ROW_WIDTHS[r % ROW_WIDTHS.length]} />
            <Skeleton className="h-2.5" width={ROW_WIDTHS[(r + 2) % ROW_WIDTHS.length]} />
          </div>
          {columns > 2 && <Skeleton rounded="full" className="h-5 w-16 shrink-0" />}
        </div>
      ))}
      <span className="sr-only">กำลังโหลดข้อมูล</span>
    </div>
  );
}

/* ============================================================================
 * 3. BumpBadge — ป้ายตัวเลขที่เด้งสั้น ๆ เมื่อค่าเปลี่ยนหลังโหลดเสร็จ
 * ============================================================================ */

const BADGE_VARIANTS = {
  teal: "bg-nexus-teal/20 text-nexus-teal border-nexus-teal/40",
  warning: "bg-warning/20 text-warning border-warning/40",
  danger: "bg-danger/20 text-danger border-danger/40",
  neutral: "bg-white/10 text-white/80 border-white/15",
} as const;

export interface BumpBadgeProps {
  value: number | string;
  /** false ระหว่างโหลดครั้งแรกเพื่อไม่ให้เด้งตอนเปิดหน้า */
  ready?: boolean;
  hideZero?: boolean;
  max?: number;
  variant?: keyof typeof BADGE_VARIANTS;
  className?: string;
}

export function BumpBadge({
  value,
  ready = true,
  hideZero = false,
  max,
  variant = "teal",
  className,
}: BumpBadgeProps) {
  const bumped = useBump(value, ready);
  if (hideZero && Number(value) === 0) return null;
  const shown = typeof value === "number" && max !== undefined && value > max ? `${max}+` : value;

  return (
    <span
      aria-live="polite"
      className={cn(
        "inline-flex items-center justify-center rounded-full border px-1.5 min-w-[18px] h-[18px] text-[11px] font-bold font-mono leading-none whitespace-nowrap",
        BADGE_VARIANTS[variant],
        bumped && "mi-bump",
        className
      )}
    >
      {shown}
    </span>
  );
}

/* ============================================================================
 * 4. CopyButton — ปุ่มคัดลอกพร้อมสถานะ "คัดลอกแล้ว ✓" (รองรับทั้งข้อความและ async)
 * ============================================================================ */

export interface CopyButtonProps {
  /** ข้อความที่จะคัดลอก หรือฟังก์ชันคืนข้อความ/Promise<string | null> */
  text: string | (() => string | null | Promise<string | null>);
  label?: string;
  copiedLabel?: string;
  icon?: React.ReactNode;
  variant?: "primary" | "save" | "confirm" | "warning" | "danger" | "glass" | "ghost";
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
  className?: string;
  /** เรียกหลังพยายามคัดลอก (ok = false เมื่อเบราว์เซอร์ไม่อนุญาต) */
  onCopied?: (ok: boolean, copiedText: string) => void;
}

export function CopyButton({
  text,
  label = "คัดลอก",
  copiedLabel = "คัดลอกแล้ว",
  icon,
  variant = "glass",
  disabled = false,
  title,
  "aria-label": ariaLabel,
  className,
  onCopied,
}: CopyButtonProps) {
  const { copied, copy } = useCopy();
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (disabled || busy) return;
    let resolved: string | null = null;
    if (typeof text === "function") {
      const out = text();
      if (out && typeof (out as Promise<string | null>).then === "function") {
        setBusy(true);
        try {
          resolved = await out;
        } finally {
          setBusy(false);
        }
      } else {
        resolved = out as string | null;
      }
    } else {
      resolved = text;
    }
    if (!resolved) return;
    const ok = await copy(resolved);
    onCopied?.(ok, resolved);
  };

  return (
    <PillButton
      type="button"
      variant={variant}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-label={ariaLabel}
      title={title}
      onClick={handleClick}
      className={className}
    >
      <span className="inline-grid items-center justify-items-center">
        <span
          className={cn(
            "col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5",
            (copied || busy) && "invisible"
          )}
        >
          {icon ?? <Copy size={14} className="shrink-0" aria-hidden="true" />}
          {label && <span>{label}</span>}
        </span>
        {busy && (
          <span className="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5" aria-live="polite">
            <Loader2 size={14} className="mi-spin shrink-0" aria-hidden="true" />
            <span className="sr-only">กำลังเตรียมข้อมูลคัดลอก</span>
          </span>
        )}
        {!busy && copied && (
          <span className="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5" aria-live="polite">
            <Check size={14} strokeWidth={2.5} className="mi-check text-emerald-400 shrink-0" aria-hidden="true" />
            {copiedLabel && <span>{copiedLabel}</span>}
          </span>
        )}
      </span>
    </PillButton>
  );
}

/* ============================================================================
 * 5. HoldToConfirmButton — ปุ่มกดค้างเพื่อยืนยันงานสำคัญ (เมาส์/นิ้ว/Enter/Space)
 * ============================================================================ */

const HOLD_FILL = {
  danger: "bg-danger/35",
  warning: "bg-warning/35",
  confirm: "bg-nexus-blue/35",
  primary: "bg-nexus-teal/35",
  glass: "bg-white/25",
} as const;

export interface HoldToConfirmButtonProps {
  onConfirm: () => void;
  label?: React.ReactNode;
  holdingLabel?: React.ReactNode;
  ms?: number;
  variant?: keyof typeof HOLD_FILL;
  disabled?: boolean;
  className?: string;
  title?: string;
}

export function HoldToConfirmButton({
  onConfirm,
  label = "กดค้างเพื่อยืนยัน",
  holdingLabel = "กดค้างเพื่อยืนยัน",
  ms = MOTION.hold,
  variant = "danger",
  disabled = false,
  className,
  title = "กดค้างเพื่อยืนยัน",
}: HoldToConfirmButtonProps) {
  const { holding, ms: holdMs, bind } = useHoldToConfirm(onConfirm, { ms, disabled });

  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-label={typeof label === "string" ? `${label} — กดค้างเพื่อยืนยัน` : "กดค้างเพื่อยืนยัน"}
      data-holding={holding ? "true" : "false"}
      className={pillButtonClass(
        variant,
        cn("relative select-none touch-none", disabled && "opacity-50 cursor-not-allowed", className)
      )}
      {...bind}
    >
      <span aria-hidden="true" className="absolute inset-0 rounded-full overflow-hidden pointer-events-none">
        <span
          data-holding={holding ? "true" : "false"}
          style={{ "--mi-hold-ms": `${holdMs}ms` } as React.CSSProperties}
          className={cn("mi-hold-bar block h-full w-full", HOLD_FILL[variant])}
        />
      </span>
      <span className="relative z-10 inline-grid items-center justify-items-center">
        <span className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5", holding && "invisible")}>
          {label}
        </span>
        <span
          aria-live="polite"
          className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5", !holding && "invisible")}
        >
          {holdingLabel}
        </span>
      </span>
    </button>
  );
}

/* ============================================================================
 * 6. PasswordStrengthMeter — แถบวัดความแข็งแรงรหัสผ่าน (ใช้ตรรกะกลาง)
 * ============================================================================ */

const STRENGTH_BAR_COLOR: Record<1 | 2 | 3 | 4, string> = {
  1: "bg-danger",
  2: "bg-warning",
  3: "bg-nexus-blue",
  4: "bg-nexus-teal",
};

const STRENGTH_TEXT_COLOR: Record<1 | 2 | 3 | 4, string> = {
  1: "text-danger",
  2: "text-warning",
  3: "text-nexus-blue",
  4: "text-nexus-teal",
};

export interface PasswordStrengthMeterProps {
  password: string;
  className?: string;
}

export function PasswordStrengthMeter({ password, className }: PasswordStrengthMeterProps) {
  const res = passwordStrength(password);
  if (res.score === 0) return null;

  const barColor = STRENGTH_BAR_COLOR[res.score];
  const textColor = STRENGTH_TEXT_COLOR[res.score];

  return (
    <div role="status" aria-live="polite" className={cn("space-y-1.5 min-w-0", className)}>
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => {
          const active = res.score >= step;
          return (
            <div key={step} className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className={cn(
                  "mi-strength-fill h-full w-full rounded-full",
                  active ? cn(barColor, "scale-x-100 opacity-100") : "scale-x-0 opacity-0"
                )}
              />
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] leading-snug min-w-0">
        <span className="text-white/60 shrink-0">
          ความแข็งแรง: <strong className={cn("font-semibold", textColor)}>{res.label}</strong>
        </span>
        {res.hint && (
          <span className="text-white/55 truncate min-w-0 text-right" title={res.hint}>
            {res.hint}
          </span>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 7. FieldState — กรอบสถานะตรวจช่องกรอก (ใช้กับ useInlineValidation / FormField)
 *    ไม่เปลี่ยนความสูงหรือแนวแถวช่องกรอก
 * ============================================================================ */

export type FieldValidationState = "idle" | "valid" | "error";

export interface FieldStateProps {
  state?: FieldValidationState;
  /** ข้อความผิดพลาด (ถ้าส่งให้ FormField error={...} แล้ว ให้ตั้ง showMessage={false}) */
  message?: React.ReactNode;
  showMessage?: boolean;
  /** จองบรรทัดข้อความด้านล่างไว้ล่วงหน้าเพื่อไม่ให้แถวถัดไปขยับ */
  reserveSpace?: boolean;
  /** แสดงไอคอน ✓ / ! มุมขวาในช่อง (ปิดเมื่อช่องมีปุ่มขวาอยู่แล้ว เช่น SmartSelect) */
  showIcon?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function FieldState({
  state,
  message,
  showMessage = true,
  reserveSpace = false,
  showIcon = true,
  className,
  children,
}: FieldStateProps) {
  const resolved: FieldValidationState = state ?? (message ? "error" : "idle");
  const iconVisible = showIcon && resolved !== "idle";

  return (
    <div className={cn("min-w-0", className)}>
      <div
        data-field-state={resolved}
        className={cn("relative min-w-0", iconVisible && "[&>input]:pr-8 [&>textarea]:pr-8")}
      >
        {children}
        {iconVisible && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center justify-center"
          >
            {resolved === "valid" ? (
              <Check size={14} strokeWidth={2.5} className="mi-check text-emerald-400" />
            ) : (
              <AlertCircle size={14} className="mi-shake text-danger" />
            )}
          </span>
        )}
      </div>
      {showMessage && (message || reserveSpace) && (
        <p
          role={message ? "alert" : undefined}
          data-field-message={message ? "error" : undefined}
          className={cn(
            "text-[11px] font-semibold text-rose-400 px-2.5 pt-1 leading-snug break-words",
            reserveSpace && "min-h-[20px]"
          )}
        >
          {message || "\u00A0"}
        </p>
      )}
    </div>
  );
}

/* ============================================================================
 * 8. UndoToastHost — แถบแจ้ง "เลิกทำ" ระดับทั้งแอป (ไม่ทับ Toast มุมขวาล่าง)
 * ============================================================================ */

function UndoToastCard({ item }: { item: UndoItem }) {
  const [durationMs] = useState(() => Math.max(0, item.expiresAt - Date.now()));
  const ms = durationMs > 0 ? durationMs : MOTION.undo;

  return (
    <div
      role="status"
      className="mi-toast-in pointer-events-auto w-full rounded-2xl border border-white/15 bg-surface-2 shadow-2xl overflow-hidden"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="flex-1 min-w-0 text-[14px] font-medium text-white leading-snug break-words">
          {item.message}
        </span>
        <button
          type="button"
          onClick={() => undoQueue.undo(item.id)}
          className="mi-press mi-focus inline-flex shrink-0 items-center gap-1 rounded-full border border-nexus-teal/40 bg-nexus-teal/15 px-3 py-1 text-[12px] font-bold text-nexus-teal hover:bg-nexus-teal/25"
        >
          <RotateCcw size={12} aria-hidden="true" />
          <span>เลิกทำ</span>
        </button>
        <button
          type="button"
          onClick={() => void undoQueue.commit(item.id)}
          aria-label="ปิดและยืนยัน"
          title="ปิดและยืนยันทันที"
          className="mi-press mi-focus shrink-0 rounded-full p-1 text-white/50 hover:bg-white/10 hover:text-white"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="h-0.5 w-full bg-white/5" aria-hidden="true">
        <div
          className="mi-undo-bar h-full w-full bg-nexus-teal/70"
          style={{ "--mi-undo-ms": `${ms}ms` } as React.CSSProperties}
        />
      </div>
    </div>
  );
}

export function UndoToastHost({ onError }: { onError?: (message: string) => void }) {
  const items = useUndoItems();
  const [mounted, setMounted] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    undoQueue.setErrorHandler((msg) => {
      if (onError) onError(msg);
      else setErrorMsg(msg);
    });
    return () => {
      undoQueue.setErrorHandler(() => {});
    };
  }, [onError]);

  if (!mounted || (items.length === 0 && !errorMsg)) return null;

  return createPortal(
    <div
      role="region"
      aria-label="การแจ้งเตือนแบบเลิกทำได้"
      aria-live="polite"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[199000] flex flex-col items-center gap-2 pointer-events-none w-[min(440px,calc(100vw-2rem))]"
    >
      {errorMsg && (
        <div
          role="alert"
          className="mi-toast-in pointer-events-auto w-full rounded-2xl border border-danger/35 bg-surface-2 shadow-2xl px-4 py-3 flex items-center gap-3"
        >
          <AlertCircle size={15} className="text-danger shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0 text-[14px] font-medium text-danger leading-snug break-words">
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg("")}
            aria-label="ปิดข้อความผิดพลาด"
            className="mi-press mi-focus shrink-0 rounded-full p-1 text-white/50 hover:bg-white/10 hover:text-white"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      {items.map((item) => (
        <UndoToastCard key={item.id} item={item} />
      ))}
    </div>,
    document.body
  );
}

/* ============================================================================
 * 9. SwipeRow — ปัดแถวบนจอสัมผัสเพื่อเปิดปุ่ม (ไม่สั่งงานเอง)
 *    ต้องมีปุ่มเดียวกันให้กดแบบปกติบนจอเดสก์ท็อป/คีย์บอร์ดเสมอ
 * ============================================================================ */

const SWIPE_TONE = {
  teal: "bg-nexus-teal/20 text-nexus-teal hover:bg-nexus-teal/30",
  blue: "bg-nexus-blue/20 text-nexus-blue hover:bg-nexus-blue/30",
  warning: "bg-warning/20 text-warning hover:bg-warning/30",
  danger: "bg-danger/20 text-danger hover:bg-danger/30",
  neutral: "bg-white/10 text-white hover:bg-white/20",
} as const;

export interface SwipeAction {
  label: string;
  icon?: React.ReactNode;
  tone?: keyof typeof SWIPE_TONE;
  onClick: () => void;
  disabled?: boolean;
}

export interface SwipeRowProps {
  leftAction?: SwipeAction;
  rightAction?: SwipeAction;
  className?: string;
  contentClassName?: string;
  children: React.ReactNode;
}

export function SwipeRow({
  leftAction,
  rightAction,
  className,
  contentClassName,
  children,
}: SwipeRowProps) {
  const { offset, dragging, close, bind } = useSwipeActions({
    left: Boolean(leftAction),
    right: Boolean(rightAction),
  });
  const suppressClickRef = useRef(false);
  useEffect(() => {
    if (dragging) suppressClickRef.current = true;
  }, [dragging]);

  const renderAction = (action: SwipeAction, side: "left" | "right", open: boolean) => (
    <button
      type="button"
      tabIndex={open ? 0 : -1}
      disabled={action.disabled}
      aria-hidden={!open}
      onClick={() => {
        if (action.disabled) return;
        close();
        action.onClick();
      }}
      className={cn(
        "mi-press mi-focus absolute inset-y-0 w-[72px] flex flex-col items-center justify-center gap-1 px-1 text-[11px] font-bold disabled:opacity-40",
        side === "left" ? "left-0" : "right-0",
        SWIPE_TONE[action.tone ?? "neutral"]
      )}
    >
      {action.icon}
      <span className="truncate max-w-full">{action.label}</span>
    </button>
  );

  return (
    <div
      className={cn("relative overflow-hidden", className)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && offset !== 0) close();
      }}
    >
      {leftAction && renderAction(leftAction, "left", offset > 0)}
      {rightAction && renderAction(rightAction, "right", offset < 0)}
      <div
        {...bind}
        onPointerDown={(e) => {
          suppressClickRef.current = false;
          bind.onPointerDown(e);
        }}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (offset !== 0) {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}
        style={{
          touchAction: "pan-y",
          transform: offset ? `translateX(${offset}px)` : undefined,
          transition: dragging ? "none" : "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className={cn("relative z-10 bg-surface-1", contentClassName)}
      >
        {children}
      </div>
    </div>
  );
}

/* ============================================================================
 * 10. PullToRefresh — ดึงลงเพื่อโหลดใหม่ (จอสัมผัส, จำกัดความถี่ 30 วินาที)
 *     ใช้เฉพาะหน้าที่โหลดผ่าน API ครั้งเดียว (ห้ามใช้กับหน้าที่ข้อมูลสดอยู่แล้ว)
 * ============================================================================ */

export interface PullToRefreshProps {
  onRefresh: () => Promise<unknown>;
  scrollerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
  children: React.ReactNode;
}

export function PullToRefresh({
  onRefresh,
  scrollerRef,
  className,
  children,
}: PullToRefreshProps) {
  const ownRef = useRef<HTMLDivElement>(null);
  const targetRef = scrollerRef ?? ownRef;
  const { distance, refreshing, ready } = usePullToRefresh(targetRef, onRefresh);
  const visible = distance > 0 || refreshing;
  const indicatorY = refreshing ? 12 : Math.min(48, distance);

  const indicator = (
    <div
      role="status"
      aria-live="polite"
      aria-hidden={!visible}
      style={{
        transform: `translate(-50%, ${visible ? indicatorY : -40}px)`,
        opacity: visible ? 1 : 0,
        transition: distance > 0 ? "none" : "transform 180ms ease-out, opacity 180ms ease-out",
      }}
      className="pointer-events-none fixed sm:absolute top-0 left-1/2 z-30 inline-flex items-center gap-2 rounded-full border border-white/15 bg-surface-2 px-3.5 py-1.5 text-[12px] font-semibold text-white shadow-lg whitespace-nowrap"
    >
      <RefreshCw
        size={14}
        aria-hidden="true"
        className={cn(
          "text-nexus-teal transition-transform duration-150",
          refreshing ? "mi-spin" : ready && "rotate-180"
        )}
      />
      <span>
        {refreshing ? "กำลังโหลดข้อมูลใหม่..." : ready ? "ปล่อยเพื่อโหลดใหม่" : "ดึงลงเพื่อโหลดใหม่"}
      </span>
    </div>
  );

  if (scrollerRef) {
    return (
      <div className={cn("relative", className)}>
        {indicator}
        {children}
      </div>
    );
  }

  return (
    <div ref={ownRef} className={cn("relative overflow-y-auto", className)}>
      {indicator}
      {children}
    </div>
  );
}
