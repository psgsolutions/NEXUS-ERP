"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Monitor, Moon, Palette, Pipette, RotateCcw, SlidersHorizontal, Sun } from "lucide-react";
import { FloatingLayer } from "@/components/ui/FloatingLayer";
import { PillButton, cn } from "@/components/ui/Base";
import { useThemePrefs } from "@/hooks/useThemePrefs";
import {
  ACCENT_PRESETS,
  DARK_TONES,
  DEFAULT_THEME,
  LIGHT_TONES,
  THEME_MODES,
  accentOn,
  toneOf,
  type ThemeMode,
  type ThemeSide,
  type ThemeTone,
} from "@/lib/theme";

function ModeIcon({ mode, size = 15 }: { mode: ThemeMode; size?: number }) {
  switch (mode) {
    case "dark":
      return <Moon size={size} className="shrink-0" />;
    case "light":
      return <Sun size={size} className="shrink-0" />;
    case "system":
      return <Monitor size={size} className="shrink-0" />;
  }
}

function ToneSwatch({ tone, side, accent }: { tone: ThemeTone; side: ThemeSide; accent: string }) {
  const dot = accentOn(tone, side, accent);
  return (
    <span
      className="w-4 h-4 rounded-md border border-white/20 shrink-0 flex items-center justify-center overflow-hidden shadow-sm"
      style={{ backgroundColor: tone.background }}
      aria-hidden
    >
      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: dot }} />
    </span>
  );
}

export interface ThemeSwitcherProps {
  /** โหมดแถบข้าง (แสดงไอคอนตอนพับ และขยายชื่อธีมตอนกาง) หรือโหมดเมนูโปรไฟล์ (แสดงในเมนูดรอปดาวน์โปรไฟล์) */
  variant?: "sidebar" | "menu";
  /** แจ้งแถบข้างเมื่อเมนูกำลังเปิด เพื่อไม่ให้แถบข้างพับหนีขณะเลือกธีม */
  onOpenChange?: (open: boolean) => void;
}

/**
 * ตัวสลับธีมหน้าจอ: 3 โหมดหลัก (มืดปัจจุบัน / ตามระบบ / สว่าง) + ส่วนปรับแต่งเพิ่มเติม (โทนมืด 5 / โทนสว่าง 5 / สีเน้น)
 * - ใช้ FloatingLayer เพื่อไม่ถูก overflow-hidden ของแถบข้างตัดทิ้ง
 * - จำในเครื่องและในบัญชีผู้ใช้ผ่าน useThemePrefs()
 */
export function ThemeSwitcher({ variant = "sidebar", onOpenChange }: ThemeSwitcherProps) {
  const { prefs, side, update, reset } = useThemePrefs();
  const [open, setOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const currentMode = THEME_MODES.find((m) => m.id === prefs.mode) || THEME_MODES[0];
  const selectedDark = DARK_TONES.find((t) => t.id === prefs.darkTone) || DARK_TONES[0];
  const selectedLight = LIGHT_TONES.find((t) => t.id === prefs.lightTone) || LIGHT_TONES[0];
  const activeTone = toneOf(prefs, side);
  const effectiveAccent = accentOn(activeTone, side, prefs.accent);
  const activePreset = ACCENT_PRESETS.find((p) => p.value.toUpperCase() === prefs.accent.toUpperCase());
  const isCustomAccent = !!prefs.accent && !activePreset;
  const isCustomized =
    prefs.mode !== DEFAULT_THEME.mode ||
    prefs.darkTone !== DEFAULT_THEME.darkTone ||
    prefs.lightTone !== DEFAULT_THEME.lightTone ||
    prefs.accent !== DEFAULT_THEME.accent;

  const updateOpen = (next: boolean) => {
    setOpen(next);
    if (!next) setCustomOpen(false);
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

  const handleSelectMode = (mode: ThemeMode) => {
    update({ mode });
  };

  const handleSelectTone = (toneSide: ThemeSide, toneId: string) => {
    if (toneSide === "dark") {
      update(prefs.mode === "system" ? { darkTone: toneId } : { mode: "dark", darkTone: toneId });
    } else {
      update(prefs.mode === "system" ? { lightTone: toneId } : { mode: "light", lightTone: toneId });
    }
  };

  const handleColorPick = (hex: string) => {
    const next = hex.toUpperCase();
    if (next && next !== prefs.accent) update({ accent: next });
  };

  const renderModeSwatch = (mode: ThemeMode, compact: boolean) => {
    const sizeCls = compact ? "w-5 h-5 rounded-md" : "w-7 h-7 rounded-lg";
    const dotCls = compact ? "w-2.5 h-2.5" : "w-3.5 h-3.5";
    if (mode === "system") {
      return (
        <span
          className={cn(sizeCls, "border border-white/20 shrink-0 flex items-center justify-center shadow-sm")}
          style={{
            background: `linear-gradient(135deg, ${selectedDark.background} 50%, ${selectedLight.background} 50%)`,
          }}
          aria-hidden
        >
          <span className={cn(dotCls, "rounded-full border border-black/15")} style={{ backgroundColor: effectiveAccent }} />
        </span>
      );
    }
    const tone = mode === "dark" ? selectedDark : selectedLight;
    const dot = accentOn(tone, mode, prefs.accent);
    return (
      <span
        className={cn(sizeCls, "border border-white/20 shrink-0 flex items-center justify-center shadow-sm")}
        style={{ backgroundColor: tone.background }}
        aria-hidden
      >
        <span className={cn(dotCls, "rounded-full border border-black/15")} style={{ backgroundColor: dot }} />
      </span>
    );
  };

  const renderToneGroup = (title: string, toneSide: ThemeSide, tones: ThemeTone[], selectedId: string) => {
    const isActiveSide = side === toneSide;
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold text-white/55">{title}</span>
          {isActiveSide && <span className="text-[11px] font-semibold text-nexus-teal">ใช้อยู่</span>}
        </div>
        <div className="grid grid-cols-2 gap-1">
          {tones.map((tone, idx) => {
            const active = selectedId === tone.id;
            const fullRow = idx === 0;
            return (
              <button
                key={tone.id}
                type="button"
                onClick={() => handleSelectTone(toneSide, tone.id)}
                title={`${tone.label} — ${tone.description}`}
                data-theme-tone={`${toneSide}-${tone.id}`}
                className={cn(
                  "min-w-0 flex items-center gap-1.5 px-2 py-1.5 rounded-xl border text-left transition-colors",
                  fullRow && "col-span-2",
                  active
                    ? isActiveSide
                      ? "bg-nexus-teal/15 border-nexus-teal/45 text-nexus-teal"
                      : "bg-white/10 border-white/25 text-white"
                    : "border-white/10 bg-white/[0.02] text-white/75 hover:bg-white/5 hover:text-white"
                )}
              >
                <ToneSwatch tone={tone} side={toneSide} accent={prefs.accent} />
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className="text-[12px] font-semibold leading-tight truncate">{tone.label}</span>
                  {fullRow && (
                    <span className="text-[11px] font-normal text-white/45 leading-tight truncate">{tone.description}</span>
                  )}
                </span>
                {active && <Check size={12} className={cn("shrink-0", isActiveSide ? "text-nexus-teal" : "text-white/70")} />}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderCustomizeSection = () => (
    <div className="pt-1 border-t border-white/10 space-y-2" data-compact-controls="">
      <PillButton
        type="button"
        variant="ghost"
        onClick={() => setCustomOpen((v) => !v)}
        aria-expanded={customOpen}
        data-theme-customize-toggle
        className="h-8 w-full justify-between px-2.5 rounded-xl text-[12px] font-semibold normal-case tracking-normal text-white/70 hover:text-white"
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          <SlidersHorizontal size={13} className="text-nexus-teal shrink-0" />
          <span className="truncate">ปรับแต่งเพิ่มเติม</span>
        </span>
        <ChevronDown size={14} className={cn("shrink-0 transition-transform duration-150", customOpen && "rotate-180")} />
      </PillButton>

      {customOpen && (
        <div className="space-y-2.5 px-0.5 pb-0.5" data-theme-customize-panel>
          {renderToneGroup("โทนมืด", "dark", DARK_TONES, prefs.darkTone)}
          {renderToneGroup("โทนสว่าง", "light", LIGHT_TONES, prefs.lightTone)}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1 gap-2">
              <span className="text-[11px] font-semibold text-white/55">สีเน้น</span>
              <span className="text-[11px] font-semibold text-nexus-teal truncate">
                {activePreset ? activePreset.label : "เลือกเอง"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 px-1">
              {ACCENT_PRESETS.map((preset) => {
                const selected = preset.value.toUpperCase() === prefs.accent.toUpperCase();
                const preview = accentOn(activeTone, side, preset.value);
                return (
                  <button
                    key={preset.value || "tone"}
                    type="button"
                    onClick={() => update({ accent: preset.value })}
                    title={`สีเน้น: ${preset.label}`}
                    aria-label={`สีเน้น: ${preset.label}`}
                    aria-pressed={selected}
                    data-theme-accent={preset.value || "tone"}
                    className={cn(
                      "w-6 h-6 rounded-full border flex items-center justify-center transition-transform shrink-0",
                      selected
                        ? "border-white scale-110 ring-2 ring-nexus-teal/60"
                        : "border-white/25 hover:scale-105"
                    )}
                    style={{ backgroundColor: preview }}
                  >
                    {selected && <Check size={12} strokeWidth={3} className="text-surface-0" />}
                  </button>
                );
              })}

              <label
                title="เลือกสีเน้นเอง"
                data-theme-accent-custom
                className={cn(
                  "relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold cursor-pointer transition-colors select-none",
                  isCustomAccent
                    ? "bg-nexus-teal/15 border-nexus-teal/45 text-nexus-teal"
                    : "border-white/15 bg-white/[0.03] text-white/75 hover:bg-white/10 hover:text-white"
                )}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                  style={{ backgroundColor: effectiveAccent }}
                  aria-hidden
                />
                <Pipette size={11} className="shrink-0" />
                <span>เลือกสีเอง</span>
                <input
                  type="color"
                  aria-label="เลือกสีเน้นเอง"
                  value={(prefs.accent || effectiveAccent).toLowerCase()}
                  onInput={(e) => handleColorPick(e.currentTarget.value)}
                  onChange={(e) => handleColorPick(e.target.value)}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="pt-1 border-t border-white/10">
            <PillButton
              type="button"
              variant="ghost"
              disabled={!isCustomized}
              onClick={reset}
              data-theme-reset
              className="h-8 w-full justify-center gap-1.5 rounded-xl text-[12px] font-semibold normal-case tracking-normal text-white/70 hover:text-white disabled:opacity-35 disabled:pointer-events-none"
            >
              <RotateCcw size={13} className="shrink-0" />
              <span>คืนค่าเริ่มต้น</span>
            </PillButton>
          </div>
        </div>
      )}
    </div>
  );

  if (variant === "menu") {
    return (
      <div className="px-2 py-2 space-y-2" data-theme-switcher-menu data-compact-controls="">
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-semibold text-white/60 flex items-center gap-1.5 shrink-0">
            <Palette size={12} className="text-nexus-teal" /> ธีมหน้าจอ
          </span>
          <span className="text-[11px] text-white/45 truncate">จำตามบัญชีของคุณ</span>
        </div>

        <div className="grid grid-cols-1 gap-1">
          {THEME_MODES.map((m) => {
            const active = prefs.mode === m.id;
            return (
              <PillButton
                key={m.id}
                type="button"
                variant="ghost"
                onClick={() => handleSelectMode(m.id)}
                data-theme-option={m.id}
                data-theme-mode={m.id}
                className={cn(
                  "h-9 w-full justify-start px-2.5 rounded-xl text-[12px] font-semibold gap-2 border normal-case tracking-normal",
                  active
                    ? "bg-nexus-teal/15 text-nexus-teal border-nexus-teal/35"
                    : "border-transparent text-white/75 hover:text-white hover:bg-white/5"
                )}
              >
                {renderModeSwatch(m.id, true)}
                <span className="flex-1 min-w-0 text-left truncate">{m.label}</span>
                {active && <Check size={13} className="text-nexus-teal shrink-0" />}
              </PillButton>
            );
          })}
        </div>

        {renderCustomizeSection()}
      </div>
    );
  }

  return (
    <div ref={anchorRef} className="w-full" data-theme-switcher>
      <PillButton
        type="button"
        variant="ghost"
        onClick={() => updateOpen(!open)}
        title={`ธีมหน้าจอ: ${currentMode.label}`}
        aria-label={`สลับธีมหน้าจอ (ปัจจุบัน: ${currentMode.label})`}
        aria-expanded={open}
        data-theme-trigger
        className={cn(
          "h-9 w-[50px] group-hover/sb:w-full justify-start px-[16px] rounded-xl border transition-[width,background-color,border-color] duration-150 overflow-hidden gap-3 normal-case tracking-normal",
          open
            ? "w-full bg-nexus-teal/15 border-nexus-teal/30 text-nexus-teal"
            : "border-white/10 bg-white/[0.03] text-white/75 hover:text-white hover:bg-white/10"
        )}
      >
        <span className="text-nexus-teal shrink-0">
          <ModeIcon mode={prefs.mode} size={16} />
        </span>
        <span
          className={cn(
            "flex-1 min-w-0 flex items-center justify-between gap-2 whitespace-nowrap transition-opacity duration-150",
            open ? "opacity-100" : "opacity-0 group-hover/sb:opacity-100"
          )}
        >
          <span className="text-[12px] font-bold truncate">ธีมหน้าจอ</span>
          <span className="text-[11px] font-semibold text-nexus-teal truncate">{currentMode.label}</span>
        </span>
      </PillButton>

      <FloatingLayer
        ref={menuRef}
        anchorRef={anchorRef}
        open={open}
        align="left"
        matchWidth={false}
        minWidth={260}
        gap={8}
        maxHeight={540}
        className="w-[288px] max-w-[calc(100vw-16px)] bg-surface-2 border border-white/15 rounded-2xl shadow-2xl p-2 space-y-2"
      >
        <div className="px-2 py-1 border-b border-white/10 flex items-center justify-between gap-2">
          <span className="text-[12px] font-bold text-white flex items-center gap-1.5 shrink-0">
            <Palette size={13} className="text-nexus-teal" /> เลือกธีมหน้าจอ
          </span>
          <span className="text-[11px] text-white/45 truncate">จำตามบัญชีของคุณ</span>
        </div>

        <div className="space-y-1">
          {THEME_MODES.map((m) => {
            const active = prefs.mode === m.id;
            return (
              <PillButton
                key={m.id}
                type="button"
                variant="ghost"
                onClick={() => handleSelectMode(m.id)}
                data-theme-option={m.id}
                data-theme-mode={m.id}
                className={cn(
                  "h-12 w-full justify-start px-2.5 rounded-xl border text-left gap-2.5 normal-case tracking-normal",
                  active
                    ? "bg-nexus-teal/15 border-nexus-teal/35 text-white"
                    : "border-transparent text-white/75 hover:bg-white/5 hover:text-white"
                )}
              >
                {renderModeSwatch(m.id, false)}
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className={cn("text-[14px] font-bold leading-tight truncate", active ? "text-nexus-teal" : "text-white")}>
                    {m.label}
                  </span>
                  <span className="text-[11px] font-medium text-white/50 leading-tight truncate mt-0.5">
                    {m.description}
                  </span>
                </span>
                {active && <Check size={14} className="text-nexus-teal shrink-0" />}
              </PillButton>
            );
          })}
        </div>

        {renderCustomizeSection()}
      </FloatingLayer>
    </div>
  );
}
