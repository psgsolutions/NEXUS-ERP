"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";
import {
  applyThemeDom, DEFAULT_THEME, legacyThemePrefs, normalizeThemePrefs, parseStoredTheme, pickTheme, themeDom, themeSide, themeStoreText, THEME_STORE_KEY,
  type StoredTheme, type ThemePrefs,
} from "@/lib/theme";

/** ที่เก็บกลางของทั้งหน้า: ทุกที่ที่ใช้ hook นี้เห็นค่าเดียวกัน */
const SERVER_STATE: { stored: StoredTheme; prefersLight: boolean } = { stored: { ...DEFAULT_THEME, at: 0, uid: "" }, prefersLight: false };
let state = SERVER_STATE;
const listeners = new Set<() => void>();
let started = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const media = () => (typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: light)") : null);
const readLocal = (): StoredTheme | null => {
  try {
    const saved = parseStoredTheme(localStorage.getItem(THEME_STORE_KEY));
    if (saved) return saved;
    const mode = localStorage.getItem("nexus_theme");
    return mode ? { ...legacyThemePrefs(mode, localStorage.getItem("nexus_light_variant")), at: 1, uid: "" } : null;
  } catch { return null; }
};

function set(stored: StoredTheme, persist: boolean) {
  state = { stored, prefersLight: !!media()?.matches };
  applyThemeDom(document.documentElement, themeDom(stored, themeSide(stored, state.prefersLight)));
  if (persist) try { localStorage.setItem(THEME_STORE_KEY, themeStoreText(stored)); } catch { /* เบราว์เซอร์ไม่ให้เขียน storage: ใช้ค่าในหน่วยความจำต่อ */ }
  listeners.forEach((fn) => fn());
}

function start() {
  if (started) return;
  started = true;
  set(readLocal() || state.stored, false);
  media()?.addEventListener?.("change", () => set(state.stored, false));
  window.addEventListener("storage", (e) => { if (e.key === THEME_STORE_KEY) set(readLocal() || SERVER_STATE.stored, false); });
}

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** เก็บในบัญชีผู้ใช้ (ใช้ได้ทุกเครื่อง) · รวมการกดติดกันเป็นครั้งเดียว · ไม่สำเร็จยังใช้ค่าในเครื่องได้ */
function saveToAccount() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { uid: _uid, ...theme } = state.stored;
    apiFetch("/api/account/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme }) }).catch(() => undefined);
  }, 1500);
}

/**
 * ธีมของผู้ใช้คนนี้: อ่าน/เปลี่ยนโหมด โทน และสีเน้น
 * จำในเครื่องทันที และในบัญชี (users/{uid}.uiTheme) เพื่อให้ได้ธีมเดิมเมื่อเปิดเครื่องอื่น
 */
export function useThemePrefs() {
  const { user, profile } = useAuth();
  const uid = user?.uid || "";
  const { stored, prefersLight } = useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);

  useEffect(() => { start(); }, []);
  // โปรไฟล์โหลดเสร็จ → ใช้ธีมของบัญชีนี้ (โปรไฟล์อ่านอยู่แล้วตอนล็อกอิน ไม่อ่านเพิ่ม)
  const account = profile?.uiTheme;
  const ready = !!uid && Object.keys(profile || {}).length > 0;
  useEffect(() => {
    if (!ready) return;
    const next = pickTheme(state.stored.at ? state.stored : readLocal(), account, uid);
    if (JSON.stringify(next) !== JSON.stringify(state.stored)) set(next, true);
  }, [ready, uid, account]);

  const update = useCallback((patch: Partial<ThemePrefs>) => {
    set({ ...normalizeThemePrefs({ ...state.stored, ...patch }), at: Date.now(), uid: uid || state.stored.uid }, true);
    if (uid) saveToAccount();
  }, [uid]);
  const reset = useCallback(() => update(DEFAULT_THEME), [update]);

  const prefs: ThemePrefs = stored;
  return { prefs, side: themeSide(prefs, prefersLight), isLight: themeSide(prefs, prefersLight) === "light", update, reset };
}
