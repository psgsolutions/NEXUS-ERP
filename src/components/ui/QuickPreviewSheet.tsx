"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn, PillButton } from "./Base";

export interface QuickPreviewField {
  label: string;
  value: React.ReactNode;
  /** เน้นข้อความเป็นรหัส/ตัวเลขชิดขวาแบบ tabular-nums */
  mono?: boolean;
  /** กว้างเต็ม 2 คอลัมน์ */
  full?: boolean;
}

export interface QuickPreviewSheetProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** ข้อความรอง เช่น เลขที่เอกสาร หรือชื่อลูกค้า */
  subtitle?: React.ReactNode;
  /** ป้ายสถานะข้างหัวเรื่อง */
  badges?: React.ReactNode;
  /** รายการสรุปแบบอ่านเร็ว (optional — ใส่ children เพิ่มเติมได้) */
  items?: readonly QuickPreviewField[];
  /** ปุ่มคำสั่งลัดท้ายแผง (เช่น อนุมัติ / พิมพ์ PDF / เปิดหน้ารายละเอียด) */
  footer?: React.ReactNode;
  /** ความกว้างสูงสุดบนจอคอม (ค่าเริ่มต้น max-w-[460px]) */
  desktopWidth?: string;
  children?: React.ReactNode;
  className?: string;
}

/**
 * แผงดูรายละเอียดแบบเร็ว (Quick Preview)
 * - จอคอม (sm+): สไลด์ออกจากขอบขวา (Slide-over)
 * - จอมือถือ (<sm): สไลด์ขึ้นจากขอบล่าง (Bottom Sheet) พร้อมมือจับและปัดลงเพื่อปิดได้
 * - ใช้ createPortal ไป document.body เพื่อไม่ให้ถูก overflow-hidden ของการ์ดตัดขอบ
 */
export function QuickPreviewSheet({
  open,
  onClose,
  title,
  subtitle,
  badges,
  items,
  footer,
  desktopWidth = "sm:max-w-[460px]",
  children,
  className,
}: QuickPreviewSheetProps) {
  const [mounted, setMounted] = useState(false);
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      setDragY(0);
      startYRef.current = null;
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open || !mounted || typeof document === "undefined") return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    startYRef.current = e.touches[0]?.clientY ?? null;
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (startYRef.current === null) return;
    const dy = (e.touches[0]?.clientY ?? 0) - startYRef.current;
    if (dy > 0) setDragY(dy);
  };
  const handleTouchEnd = () => {
    if (dragY > 90) closeRef.current();
    setDragY(0);
    startYRef.current = null;
  };

  return createPortal(
    <div
      data-quick-preview-sheet=""
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[100000] flex items-end sm:items-stretch justify-center sm:justify-end"
    >
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        className={cn(
          "relative w-full max-h-[88vh] sm:max-h-full sm:h-full flex flex-col",
          desktopWidth,
          "bg-surface-1 border-t sm:border-t-0 sm:border-l border-white/15 rounded-t-3xl sm:rounded-none shadow-2xl overflow-hidden",
          dragY === 0 && "transition-transform duration-200",
          className
        )}
      >
        {/* มือจับปัดลงปิดสำหรับจอมือถือ */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0 cursor-grab active:cursor-grabbing"
          aria-hidden="true"
        >
          <span className="w-10 h-1 rounded-full bg-white/25" />
        </div>

        {/* หัวแผง */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-white/10 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-white leading-snug break-words">{title}</h3>
              {badges}
            </div>
            {subtitle && (
              <p className="text-[12px] text-white/60 leading-snug break-words">{subtitle}</p>
            )}
          </div>
          <PillButton
            type="button"
            variant="ghost"
            onClick={onClose}
            aria-label="ปิด"
            className="h-8 w-8 px-0 rounded-full shrink-0 text-white/60 hover:text-white"
          >
            <X size={16} aria-hidden="true" />
          </PillButton>
        </div>

        {/* เนื้อหา */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
          {items && items.length > 0 && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              {items.map((item, idx) => (
                <div
                  key={idx}
                  className={cn("min-w-0 space-y-0.5", item.full && "col-span-2")}
                >
                  <dt className="text-[11px] font-medium text-white/50 truncate">{item.label}</dt>
                  <dd
                    className={cn(
                      "text-[14px] font-medium text-white/90 break-words leading-snug",
                      item.mono && "font-mono tabular-nums"
                    )}
                  >
                    {item.value ?? "-"}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {children}
        </div>

        {/* ท้ายแผง (ปุ่มคำสั่งลัด) */}
        {footer && (
          <div className="px-5 py-3.5 border-t border-white/10 bg-surface-0/80 flex flex-wrap items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
