"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Monitor, Moon, Palette, Sparkles, Sun, Sunset } from "lucide-react";
import { FloatingLayer } from "@/components/ui/FloatingLayer";
import { PillButton, cn } from "@/components/ui/Base";
import { THEME_OPTIONS, useTheme, type ThemeMode } from "@/hooks/useTheme";

function ThemeIcon({ mode, size = 15 }: { mode: ThemeMode; size?: number }) {
  switch (mode) {
    case "dark":
      return <Moon size={size} className="shrink-0" />;
    case "light-erp":
      return <Sun size={size} className="shrink-0" />;
    case "light-minimal":
      return <Sparkles size={size} className="shrink-0" />;
    case "light-warm":
      return <Sunset size={size} className="shrink-0" />;
    case "system":
      return <Monitor size={size} className="shrink-0" />;
  }
}

export interface ThemeSwitcherProps {
  /** โหมดแถบข้าง (แสดงไอคอนตอนพับ และขยายชื่อธีมตอนกาง) หรือโหมดเมนูโปรไฟล์ (แสดงตัวเลือกครบในแถวเดียว) */
  variant?: "sidebar" | "menu";
  /** แจ้งแถบข้างเมื่อเมนูกำลังเปิด เพื่อไม่ให้แถบข้างพับหนีขณะเลือกธีม */
  onOpenChange?: (open: boolean) => void;
}

/**
 * ตัวสลับธีมหน้าจอ (มืด / สว่าง 3 โทน / ตามระบบเครื่อง)
 * - ใช้ FloatingLayer เพื่อไม่ถูก overflow-hidden ของแถบข้างตัดทิ้ง
 * - จำค่าในเครื่อง (localStorage) ไม่กินโควตาฐานข้อมูล
 */
export function ThemeSwitcher({ variant = "sidebar", onOpenChange }: ThemeSwitcherProps) {
  const { mode, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const currentOption = THEME_OPTIONS.find((o) => o.id === mode) || THEME_OPTIONS[0];

  const updateOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!anchorRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        updateOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") updateOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSelect = (id: ThemeMode) => {
    setTheme(id);
    updateOpen(false);
  };

  if (variant === "menu") {
    return (
      <div className="px-2 py-2 space-y-1.5" data-theme-switcher-menu>
        <div className="flex items-center justify-between px-2">
          <span className="text-[11px] font-semibold text-white/50 flex items-center gap-1.5">
            <Palette size={12} /> ธีมหน้าจอ
          </span>
          <span className="text-[11px] font-bold text-nexus-teal">{currentOption.shortLabel}</span>
        </div>
        <div className="grid grid-cols-1 gap-1">
          {THEME_OPTIONS.map((opt) => {
            const active = opt.id === mode;
            return (
              <PillButton
                key={opt.id}
                type="button"
                variant="ghost"
                onClick={() => handleSelect(opt.id)}
                className={cn(
                  "h-8 w-full justify-start px-2.5 rounded-xl text-[12px] font-semibold gap-2 border",
                  active
                    ? "bg-nexus-teal/15 text-nexus-teal border-nexus-teal/30"
                    : "border-transparent text-white/70 hover:text-white hover:bg-white/5"
                )}
                data-theme-option={opt.id}
              >
                <span
                  className="w-4 h-4 rounded-full border border-white/20 shrink-0 flex items-center justify-center overflow-hidden"
                  style={{ backgroundColor: opt.swatchBg }}
                  aria-hidden
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: opt.swatchAccent }}
                  />
                </span>
                <span className="flex-1 text-left truncate">{opt.label}</span>
                {active && <Check size={13} className="text-nexus-teal shrink-0" />}
              </PillButton>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div ref={anchorRef} className="w-full" data-theme-switcher>
      <PillButton
        type="button"
        variant="ghost"
        onClick={() => updateOpen(!open)}
        title={`ธีมหน้าจอ: ${currentOption.label}`}
        aria-label={`สลับธีมหน้าจอ (ปัจจุบัน: ${currentOption.label})`}
        aria-expanded={open}
        data-theme-trigger
        className={cn(
          "h-9 w-[50px] group-hover/sb:w-full justify-start px-[16px] rounded-xl border transition-[width,background-color,border-color] duration-150 overflow-hidden gap-3",
          open
            ? "w-full bg-nexus-teal/15 border-nexus-teal/30 text-nexus-teal"
            : "border-white/10 bg-white/[0.03] text-white/75 hover:text-white hover:bg-white/10"
        )}
      >
        <span className="text-nexus-teal shrink-0">
          <ThemeIcon mode={mode} size={16} />
        </span>
        <span
          className={cn(
            "flex-1 min-w-0 flex items-center justify-between gap-2 whitespace-nowrap transition-opacity duration-150",
            open ? "opacity-100" : "opacity-0 group-hover/sb:opacity-100"
          )}
        >
          <span className="text-[12px] font-bold truncate">ธีมหน้าจอ</span>
          <span className="text-[11px] font-semibold text-nexus-teal truncate">{currentOption.shortLabel}</span>
        </span>
      </PillButton>

      <FloatingLayer
        ref={menuRef}
        anchorRef={anchorRef}
        open={open}
        align="left"
        matchWidth={false}
        minWidth={248}
        gap={8}
        maxHeight={380}
        className="w-[260px] bg-surface-2 border border-white/15 rounded-2xl shadow-2xl p-2 space-y-1"
      >
        <div className="px-2.5 py-1.5 border-b border-white/10 flex items-center justify-between">
          <span className="text-[12px] font-bold text-white flex items-center gap-1.5">
            <Palette size={13} className="text-nexus-teal" /> เลือกธีมหน้าจอ
          </span>
          <span className="text-[11px] text-white/45">จำในเครื่องนี้</span>
        </div>
        <div className="space-y-1 pt-0.5">
          {THEME_OPTIONS.map((opt) => {
            const active = opt.id === mode;
            return (
              <PillButton
                key={opt.id}
                type="button"
                variant="ghost"
                onClick={() => handleSelect(opt.id)}
                data-theme-option={opt.id}
                className={cn(
                  "h-12 w-full justify-start px-2.5 rounded-xl border text-left gap-2.5 normal-case tracking-normal",
                  active
                    ? "bg-nexus-teal/15 border-nexus-teal/35 text-white"
                    : "border-transparent text-white/75 hover:bg-white/5 hover:text-white"
                )}
              >
                <span
                  className="w-7 h-7 rounded-lg border border-white/15 shrink-0 flex items-center justify-center shadow-sm"
                  style={{ backgroundColor: opt.swatchBg }}
                  aria-hidden
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-black/10"
                    style={{ backgroundColor: opt.swatchAccent }}
                  />
                </span>
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className={cn("text-[14px] font-bold leading-tight truncate", active ? "text-nexus-teal" : "text-white")}>
                    {opt.label}
                  </span>
                  <span className="text-[11px] font-medium text-white/50 leading-tight truncate mt-0.5">
                    {opt.description}
                  </span>
                </span>
                {active && <Check size={14} className="text-nexus-teal shrink-0" />}
              </PillButton>
            );
          })}
        </div>
      </FloatingLayer>
    </div>
  );
}
