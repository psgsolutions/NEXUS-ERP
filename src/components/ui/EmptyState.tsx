"use client";

import React from "react";
import { Inbox, RotateCcw, SearchX } from "lucide-react";
import { cn, NexusTableCell, NexusTableRow, PillButton } from "./Base";

export interface EmptyStateProps {
  /** หัวข้อหลักเมื่อไม่มีข้อมูล */
  title: string;
  /** คำอธิบายสั้น ๆ ใต้หัวข้อ */
  description?: string;
  /** ไอคอนที่สื่อถึงโมดูล (ค่าเริ่มต้น: Inbox หรือ SearchX เมื่อ filtered=true) */
  icon?: React.ReactNode;
  /** true เมื่อว่างเพราะค้นหาหรือกรองไม่พบ (สลับไอคอนเป็น SearchX และโชว์ปุ่มล้างตัวกรอง) */
  filtered?: boolean;
  /** คำค้นหาปัจจุบัน (แสดงประกอบอัตโนมัติในโหมด filtered) */
  searchQuery?: string;
  /** เรียกเมื่อผู้ใช้กดปุ่มล้างคำค้น/ตัวกรอง */
  onClearFilter?: () => void;
  clearLabel?: string;
  /** ปุ่มหลักสำหรับสร้างรายการแรก (แสดงเมื่อยังไม่มีข้อมูลและไม่ได้อยู่ในโหมด filtered) */
  actionLabel?: string;
  onAction?: () => void;
  actionIcon?: React.ReactNode;
  /** ปุ่มกำหนดเองเพิ่มเติม */
  actions?: React.ReactNode;
  /** ขนาดกะทัดรัดสำหรับใช้ในตารางหรือการ์ดย่อย */
  compact?: boolean;
  className?: string;
}

/**
 * หน้าว่างมาตรฐานกลาง (EmptyState)
 * - แยกชัดระหว่าง "ยังไม่มีข้อมูลในระบบ" (มีปุ่มสร้างรายการแรก) กับ "ค้นหา/กรองไม่พบ" (มีปุ่มล้างตัวกรองคลิกเดียว)
 * - รองรับธีมมืด 5 โทน และธีมสว่าง 5 โทน โดยใช้ token กลางของระบบ
 */
export function EmptyState({
  title,
  description,
  icon,
  filtered = false,
  searchQuery,
  onClearFilter,
  clearLabel = "ล้างตัวกรอง",
  actionLabel,
  onAction,
  actionIcon,
  actions,
  compact = false,
  className,
}: EmptyStateProps) {
  const trimmedQuery = (searchQuery || "").trim();
  const resolvedDescription =
    description ??
    (filtered && trimmedQuery
      ? `ไม่พบรายการที่ตรงกับ "${trimmedQuery}" ลองเปลี่ยนคำค้นหรือล้างตัวกรอง`
      : filtered
        ? "ไม่พบรายการตามเงื่อนไขที่เลือก ลองล้างตัวกรองเพื่อดูทั้งหมด"
        : undefined);

  const resolvedIcon =
    icon ??
    (filtered ? (
      <SearchX size={compact ? 20 : 24} aria-hidden="true" />
    ) : (
      <Inbox size={compact ? 20 : 24} aria-hidden="true" />
    ));

  return (
    <div
      role="status"
      data-empty-state={filtered ? "filtered" : "empty"}
      className={cn(
        "flex flex-col items-center justify-center text-center mx-auto",
        compact ? "py-7 px-4 gap-2.5 max-w-md" : "py-11 px-6 gap-3 max-w-lg",
        className
      )}
    >
      <div
        className={cn(
          "flex items-center justify-center rounded-2xl border shrink-0",
          compact ? "w-10 h-10" : "w-12 h-12",
          filtered
            ? "bg-white/[0.04] border-white/10 text-white/50"
            : "bg-nexus-teal/10 border-nexus-teal/25 text-nexus-teal"
        )}
      >
        {resolvedIcon}
      </div>

      <div className="space-y-1 min-w-0 max-w-full">
        <p className={cn("font-bold text-white/90 leading-snug", compact ? "text-[14px]" : "text-[15px]")}>
          {title}
        </p>
        {resolvedDescription && (
          <p className="text-[12px] text-white/55 leading-relaxed break-words">
            {resolvedDescription}
          </p>
        )}
      </div>

      {(actions || (filtered && onClearFilter) || (!filtered && actionLabel && onAction)) && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {filtered && onClearFilter && (
            <PillButton
              type="button"
              variant="glass"
              className="h-8 px-4"
              onClick={onClearFilter}
            >
              <RotateCcw size={14} className="shrink-0" aria-hidden="true" />
              {clearLabel}
            </PillButton>
          )}
          {!filtered && actionLabel && onAction && (
            <PillButton
              type="button"
              variant="primary"
              className="h-8 px-4"
              onClick={onAction}
            >
              {actionIcon}
              {actionLabel}
            </PillButton>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

export interface EmptyTableRowProps extends EmptyStateProps {
  colSpan: number;
}

/**
 * แถวหน้าว่างสำหรับวางใน <NexusTable> โดยไม่กระทบ auto-sort / auto-detail
 * - ตั้ง pin + colSpan ให้ NexusTable ข้ามจากการเรียงและไม่เปิดหน้าต่างรายละเอียดแถว
 */
export function EmptyTableRow({ colSpan, compact = true, ...rest }: EmptyTableRowProps) {
  return (
    <NexusTableRow pin onClick={() => {}} className="cursor-default hover:bg-transparent">
      <NexusTableCell colSpan={colSpan} wrap className="py-2 text-center">
        <EmptyState compact={compact} {...rest} />
      </NexusTableCell>
    </NexusTableRow>
  );
}
