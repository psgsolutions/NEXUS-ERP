"use client";

import { useCallback, useEffect, useState } from "react";

export type LightVariant = "light-erp" | "light-minimal" | "light-warm";
export type ThemeMode = "dark" | LightVariant | "system";
export type ResolvedTheme = "dark" | LightVariant;

export const THEME_STORAGE_KEY = "nexus_theme";
export const LIGHT_VARIANT_STORAGE_KEY = "nexus_light_variant";
const THEME_EVENT = "nexus-theme-change";

export interface ThemeOption {
  id: ThemeMode;
  label: string;
  shortLabel: string;
  description: string;
  swatchBg: string;
  swatchCard: string;
  swatchAccent: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: "dark",
    label: "ธีมมืด",
    shortLabel: "มืด",
    description: "พื้นเข้มถนอมสายตา (ค่าเริ่มต้น)",
    swatchBg: "#262630",
    swatchCard: "#323240",
    swatchAccent: "#00FFD1",
  },
  {
    id: "light-erp",
    label: "สว่างมาตรฐาน",
    shortLabel: "สว่างมาตรฐาน",
    description: "พื้นเทาอ่อน การ์ดขาว คมชัดเหมาะกับงานเอกสารและตาราง",
    swatchBg: "#F3F6FA",
    swatchCard: "#FFFFFF",
    swatchAccent: "#0F766E",
  },
  {
    id: "light-minimal",
    label: "สว่างเรียบหรู",
    shortLabel: "สว่างเรียบหรู",
    description: "ขาวโปร่ง เงานุ่ม เน้นสีน้ำเงินสบายตา",
    swatchBg: "#F5F5F7",
    swatchCard: "#FFFFFF",
    swatchAccent: "#0066CC",
  },
  {
    id: "light-warm",
    label: "สว่างถนอมสายตา",
    shortLabel: "ถนอมสายตา",
    description: "โทนครีมอุ่น ลดแสงสีฟ้าเวลาทำงานต่อเนื่อง",
    swatchBg: "#F7F3EB",
    swatchCard: "#FFFDF9",
    swatchAccent: "#0F766E",
  },
  {
    id: "system",
    label: "ตามระบบเครื่อง",
    shortLabel: "ตามเครื่อง",
    description: "สลับมืด/สว่างอัตโนมัติตามตั้งค่าของอุปกรณ์",
    swatchBg: "#CBD5E1",
    swatchCard: "#F8FAFC",
    swatchAccent: "#0284C7",
  },
];

const VALID_MODES = new Set<ThemeMode>(["dark", "light-erp", "light-minimal", "light-warm", "system"]);
const VALID_LIGHT = new Set<LightVariant>(["light-erp", "light-minimal", "light-warm"]);

export function isLightVariant(value: unknown): value is LightVariant {
  return typeof value === "string" && VALID_LIGHT.has(value as LightVariant);
}

export function normalizeThemeMode(value: unknown): ThemeMode {
  return typeof value === "string" && VALID_MODES.has(value as ThemeMode)
    ? (value as ThemeMode)
    : "dark";
}

export function normalizeLightVariant(value: unknown): LightVariant {
  return isLightVariant(value) ? value : "light-erp";
}

export function resolveTheme(mode: ThemeMode, preferredLight: LightVariant, prefersLight: boolean): ResolvedTheme {
  if (mode === "system") return prefersLight ? preferredLight : "dark";
  return mode;
}

export function applyThemeToDocument(resolved: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (resolved === "dark") {
    root.removeAttribute("data-theme");
    root.removeAttribute("data-theme-variant");
    return;
  }
  root.setAttribute("data-theme", "light");
  const variant = resolved.replace("light-", "");
  root.setAttribute("data-theme-variant", variant);
}

function readStoredMode(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  try {
    return normalizeThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "dark";
  }
}

function readStoredLightVariant(): LightVariant {
  if (typeof window === "undefined") return "light-erp";
  try {
    return normalizeLightVariant(window.localStorage.getItem(LIGHT_VARIANT_STORAGE_KEY));
  } catch {
    return "light-erp";
  }
}

function systemPrefersLight(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: light)").matches;
}

/**
 * จัดการธีมหน้าจอฝั่งเบราว์เซอร์ (มืด / สว่าง 3 โทน / ตามระบบเครื่อง)
 * เก็บค่าใน localStorage ของเครื่อง ไม่แตะฐานข้อมูล · ค่าเริ่มต้นคือธีมมืด
 */
export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>("dark");
  const [preferredLight, setPreferredLight] = useState<LightVariant>("light-erp");
  const [prefersLight, setPrefersLight] = useState<boolean>(false);

  const syncFromStorage = useCallback(() => {
    const nextMode = readStoredMode();
    const nextLight = readStoredLightVariant();
    const nextSys = systemPrefersLight();
    setModeState(nextMode);
    setPreferredLight(nextLight);
    setPrefersLight(nextSys);
    applyThemeToDocument(resolveTheme(nextMode, nextLight, nextSys));
  }, []);

  useEffect(() => {
    syncFromStorage();
    const mq = typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: light)")
      : null;
    const onMedia = () => syncFromStorage();
    const onCustom = () => syncFromStorage();
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY || e.key === LIGHT_VARIANT_STORAGE_KEY) syncFromStorage();
    };
    mq?.addEventListener?.("change", onMedia);
    window.addEventListener(THEME_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      mq?.removeEventListener?.("change", onMedia);
      window.removeEventListener(THEME_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, [syncFromStorage]);

  const setTheme = useCallback((next: ThemeMode) => {
    const safeMode = normalizeThemeMode(next);
    const nextLight = isLightVariant(safeMode) ? safeMode : readStoredLightVariant();
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, safeMode);
      if (isLightVariant(safeMode)) {
        window.localStorage.setItem(LIGHT_VARIANT_STORAGE_KEY, safeMode);
      }
    } catch {
      /* โหมดส่วนตัวบางเบราว์เซอร์ไม่ให้เขียน storage: ใช้ค่าในหน่วยความจำต่อได้ */
    }
    const sys = systemPrefersLight();
    setModeState(safeMode);
    setPreferredLight(nextLight);
    setPrefersLight(sys);
    applyThemeToDocument(resolveTheme(safeMode, nextLight, sys));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(THEME_EVENT));
    }
  }, []);

  const resolved = resolveTheme(mode, preferredLight, prefersLight);

  return {
    mode,
    resolved,
    preferredLight,
    isLight: resolved !== "dark",
    setTheme,
  };
}
