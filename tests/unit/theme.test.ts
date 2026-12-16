import { describe, expect, it } from "vitest";
import {
  ACCENT_PRESETS, accentOn, contrastRatio, DARK_TONES, DEFAULT_THEME, legacyThemePrefs, LIGHT_TONES, normalizeThemePrefs, parseStoredTheme, pickTheme,
  themeDom, themeSide, themeStoreText, THEME_BOOT_SCRIPT, THEME_STORE_KEY, type StoredTheme,
} from "@/lib/theme";

const SIDES = [["dark", DARK_TONES], ["light", LIGHT_TONES]] as const;

describe("ธีมหน้าจอ", () => {
  it("ค่าเริ่มต้นไม่ตั้งสีทับธีมปัจจุบัน", () => {
    expect(themeDom(DEFAULT_THEME, "dark")).toEqual({ attrs: {}, vars: {} });
    expect(themeDom(DEFAULT_THEME, "light")).toEqual({ attrs: { "data-theme": "light", "data-theme-variant": "erp" }, vars: {} });
  });
  it("ตามระบบ: สลับด้านตามเครื่อง", () => {
    expect(themeSide({ ...DEFAULT_THEME, mode: "system" }, true)).toBe("light");
    expect(themeSide({ ...DEFAULT_THEME, mode: "system" }, false)).toBe("dark");
    expect(themeSide(DEFAULT_THEME, true)).toBe("dark");
  });
  it("ทุกโทนอ่านออก: ตัวอักษร ≥ 7, สีเน้นและสีสถานะ ≥ 4.5 บนทุกพื้น", () => {
    for (const [side, tones] of SIDES) for (const t of tones) for (const bg of [t.background, t.surface1, t.surface2]) {
      expect(contrastRatio(t.ink, bg), `${t.id} ink`).toBeGreaterThanOrEqual(7);
      for (const c of [t.accent, t.blue, t.danger, t.warning]) expect(contrastRatio(c, bg), `${side}/${t.id} ${c} บน ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("สีเน้นทุกสี (รวมสีที่ผู้ใช้เลือกแบบสุดขั้ว) ถูกปรับให้อ่านออกทุกโทน", () => {
    const colors = [...ACCENT_PRESETS.map((a) => a.value).filter(Boolean), "#000000", "#FFFFFF", "#FFFF00", "#00007F"];
    for (const [side, tones] of SIDES) for (const t of tones) for (const a of colors) for (const bg of [t.background, t.surface1, t.surface2]) {
      expect(contrastRatio(accentOn(t, side, a), bg), `${t.id} ${a}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("ค่าที่ไม่รู้จักกลับเป็นค่าเริ่มต้น และอ่านค่ารูปแบบเดิมได้", () => {
    expect(normalizeThemePrefs({ mode: "x", darkTone: "y", accent: "red;}" })).toEqual(DEFAULT_THEME);
    expect(legacyThemePrefs("light-warm", "light-erp")).toMatchObject({ mode: "light", lightTone: "warm" });
    expect(legacyThemePrefs("system", "light-minimal")).toMatchObject({ mode: "system", lightTone: "minimal" });
    expect(legacyThemePrefs(null, null)).toEqual(DEFAULT_THEME);
  });
  it("ใช้ค่าล่าสุดของผู้ใช้คนนั้น เครื่องที่ใช้ร่วมกันไม่ปนกัน", () => {
    const local: StoredTheme = { ...DEFAULT_THEME, darkTone: "navy", at: 10, uid: "a" };
    expect(pickTheme(local, { darkTone: "plum", at: 5 }, "a").darkTone).toBe("navy");
    expect(pickTheme(local, { darkTone: "plum", at: 20 }, "a").darkTone).toBe("plum");
    expect(pickTheme(local, { darkTone: "plum", at: 5 }, "b")).toMatchObject({ darkTone: "plum", uid: "b" });
    expect(pickTheme(local, undefined, "b")).toMatchObject({ ...DEFAULT_THEME, uid: "b" });
    expect(pickTheme({ ...local, uid: "" }, undefined, "b")).toMatchObject({ darkTone: "navy", uid: "b" });
  });
  it("สคริปต์ก่อนวาดหน้าจอได้ผลเท่ากับที่แอปตั้ง ทั้งค่าใหม่และค่ารูปแบบเดิม", () => {
    const run = (store: Record<string, string>, light: boolean) => {
      const attrs: Record<string, string> = {}, vars: Record<string, string> = {};
      const root = { setAttribute: (k: string, v: string) => { attrs[k] = v; }, style: { setProperty: (k: string, v: string) => { vars[k] = v; } } };
      new Function("document", "window", "localStorage", THEME_BOOT_SCRIPT)({ documentElement: root }, { matchMedia: () => ({ matches: light }) }, { getItem: (k: string) => store[k] ?? null });
      return { attrs, vars };
    };
    const s: StoredTheme = { mode: "system", darkTone: "navy", lightTone: "sage", accent: "#EC4899", at: 1, uid: "a" };
    const text = themeStoreText(s);
    expect(parseStoredTheme(text)).toEqual(s);
    for (const light of [true, false]) expect(run({ [THEME_STORE_KEY]: text }, light)).toEqual(themeDom(s, light ? "light" : "dark"));
    expect(run({ nexus_theme: "light-warm" }, false)).toEqual(themeDom(legacyThemePrefs("light-warm", null), "light"));
    expect(run({}, true)).toEqual({ attrs: {}, vars: {} });
  });
});
