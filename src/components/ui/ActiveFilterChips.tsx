"use client";

import React from "react";
import { RotateCcw, X } from "lucide-react";
import { cn, PillButton } from "./Base";

export interface FilterChip {
  key: string;
  /** ชื่อหัวข้อตัวกรอง เช่น "คำค้น", "สถานะ" */
  label: string;
  /** ค่าที่เลือกอยู่ เช่น "อนุมัติแล้ว" */
  value: string;
  onRemove: () => void;
}

export interface ActiveFilterChipsProps {
  chips: readonly FilterChip[];
  /** ปุ่มล้างตัวกรองทั้งหมด (แสดงเมื่อมีอย่างน้อย 2 ตัวกรอง หรือบังคับด้วย showClearAll) */
  onClearAll?: () => void;
  clearAllLabel?: string;
  showClearAll?: boolean;
  className?: string;
}

/**
 * แถบป้ายตัวกรองที่กำลังใช้งาน (Active Filter Chips)
 * - แสดงตัวกรองแต่ละเงื่อนไขเป็นแคปซูลพร้อมปุ่ม × ลบทีละตัว
 * - ไม่แสดงอะไรเลยเมื่อไม่มีตัวกรองเปิดอยู่
 * - รองรับธีมมืด 5 โทน และสว่าง 5 โทน
 */
export function ActiveFilterChips({
  chips,
  onClearAll,
  clearAllLabel = "ล้างทั้งหมด",
  showClearAll = false,
  className,
}: ActiveFilterChipsProps) {
  if (!chips.length) return null;

  return (
    <div
      role="region"
      aria-label="ตัวกรองที่ใช้งานอยู่"
      data-active-filter-chips=""
      className={cn("flex flex-wrap items-center gap-1.5", className)}
    >
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="inline-flex items-center gap-1.5 max-w-full rounded-full border border-nexus-teal/30 bg-nexus-teal/10 pl-3 pr-1 py-0.5 text-[12px] leading-snug text-nexus-teal"
        >
          <span className="text-white/60 font-medium shrink-0">{chip.label}:</span>
          <span className="font-bold truncate max-w-[200px]" title={chip.value}>
            {chip.value}
          </span>
          <button
            type="button"
            onClick={chip.onRemove}
            aria-label={`ลบตัวกรอง ${chip.label} ${chip.value}`}
            title={`ลบตัวกรอง ${chip.label}`}
            className="mi-press mi-focus inline-flex items-center justify-center w-5 h-5 rounded-full text-nexus-teal/80 hover:text-nexus-teal hover:bg-nexus-teal/20 transition-colors shrink-0"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </span>
      ))}
      {onClearAll && (showClearAll || chips.length >= 2) && (
        <PillButton
          type="button"
          variant="ghost"
          className="h-8 px-2.5 text-[12px] text-white/60 hover:text-white"
          onClick={onClearAll}
        >
          <RotateCcw size={12} aria-hidden="true" />
          {clearAllLabel}
        </PillButton>
      )}
    </div>
  );
}
