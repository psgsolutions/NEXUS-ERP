"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "./Base";

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  /** ตัวเลขสรุปท้ายป้าย เช่น จำนวนเอกสารในสถานะนั้น */
  count?: number;
  icon?: React.ReactNode;
  disabled?: boolean;
  title?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** "sm" = แถบตัวกรอง/หัวตาราง · "md" = ฟอร์ม/การ์ดหลัก */
  size?: "sm" | "md";
  /** แบ่งความกว้างแต่ละช่องเท่ากันเต็มกรอบ */
  fullWidth?: boolean;
  "aria-label"?: string;
  className?: string;
}

/**
 * กลุ่มปุ่มสลับโหมดทรงแคปซูลพร้อมแถบพื้นหลังเลื่อนนุ่ม (Sliding Pill Indicator)
 * - ใช้ role="radiogroup" / role="radio" รองรับคีย์บอร์ดซ้าย/ขวา/Home/End
 * - เคลื่อนเฉพาะ transform/width และหยุดแอนิเมชันเมื่อ prefers-reduced-motion: reduce
 * - พื้นโปร่งตามมาตรฐาน UI_STANDARD_TH.md ข้อ 6 รองรับธีมมืด 5 โทน และสว่าง 5 โทน
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  size = "sm",
  fullWidth = false,
  "aria-label": ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const mountedRef = useRef(false);
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean; animate: boolean }>({
    left: 0,
    width: 0,
    ready: false,
    animate: false,
  });

  const measure = useCallback(
    (animate: boolean) => {
      const track = trackRef.current;
      const btn = btnRefs.current[value];
      if (!track || !btn) {
        setThumb((prev) => (prev.ready ? { ...prev, ready: false } : prev));
        return;
      }
      const nextLeft = btn.offsetLeft;
      const nextWidth = btn.offsetWidth;
      if (nextWidth <= 0) return;
      setThumb((prev) => {
        if (prev.ready && prev.left === nextLeft && prev.width === nextWidth && prev.animate === animate) {
          return prev;
        }
        return { left: nextLeft, width: nextWidth, ready: true, animate };
      });
    },
    [value]
  );

  // วัดตำแหน่งทุกครั้งที่ค่าหรือรายการตัวเลือกเปลี่ยน (ครั้งแรก snap ทันทีไม่กระโดดจากซ้ายสุด)
  const optionsSig = options.map((o) => `${o.value}:${o.label}:${o.count ?? ""}`).join("|");
  useLayoutEffect(() => {
    measure(mountedRef.current);
    mountedRef.current = true;
  }, [measure, optionsSig]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(track);
    return () => ro.disconnect();
  }, [measure]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    const enabledIndices = options
      .map((opt, idx) => (!opt.disabled ? idx : -1))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length <= 1) return;

    const pos = enabledIndices.indexOf(currentIdx);
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = enabledIndices[(pos + 1) % enabledIndices.length];
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (e.key === "Home") {
      nextIdx = enabledIndices[0];
    } else if (e.key === "End") {
      nextIdx = enabledIndices[enabledIndices.length - 1];
    }
    if (nextIdx === null) return;

    e.preventDefault();
    const target = options[nextIdx];
    if (target) {
      onChange(target.value);
      btnRefs.current[target.value]?.focus();
    }
  };

  const btnHeightClass = size === "md" ? "h-[var(--control-h-md)] px-4" : "h-[var(--control-h-sm)] px-3";

  return (
    <div
      ref={trackRef}
      role="radiogroup"
      aria-label={ariaLabel}
      data-segmented-control=""
      className={cn(
        "relative inline-flex items-center p-1 rounded-full bg-white/[0.04] border border-white/10 max-w-full overflow-x-auto no-scrollbar",
        fullWidth && "flex w-full",
        className
      )}
    >
      {thumb.ready && (
        <span
          aria-hidden="true"
          data-animate={thumb.animate ? "true" : "false"}
          className="mi-seg-thumb pointer-events-none absolute top-1 bottom-1 left-0 rounded-full bg-nexus-teal/15 border border-nexus-teal/35 shadow-[0_0_12px_rgb(var(--nexus-teal-rgb)/0.14)]"
          style={{
            width: `${thumb.width}px`,
            transform: `translate3d(${thumb.left}px, 0, 0)`,
          }}
        />
      )}
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[opt.value] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            disabled={opt.disabled}
            title={opt.title}
            onClick={() => {
              if (!opt.disabled && !active) onChange(opt.value);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "mi-focus relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full text-[12px] font-bold whitespace-nowrap transition-colors duration-150 select-none shrink-0",
              btnHeightClass,
              fullWidth && "flex-1",
              active
                ? cn("text-nexus-teal", !thumb.ready && "bg-nexus-teal/15 border border-nexus-teal/35")
                : "text-white/60 hover:text-white",
              opt.disabled && "opacity-40 cursor-not-allowed"
            )}
          >
            {opt.icon && <span className="shrink-0 inline-flex items-center">{opt.icon}</span>}
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={cn(
                  "font-mono text-[11px] leading-none px-1.5 py-0.5 rounded-full",
                  active
                    ? "bg-nexus-teal/20 text-nexus-teal"
                    : "bg-white/[0.06] text-white/55"
                )}
              >
                {opt.count.toLocaleString("th-TH")}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
