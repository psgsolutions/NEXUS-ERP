/**
 * ธีมหน้าจอ: โหมดหลัก 3 แบบ (มืดแบบปัจจุบัน / ตามระบบ / สว่าง) + การปรับแต่งของผู้ใช้แต่ละคน (โทนมืด โทนสว่าง สีเน้น)
 * - ค่าเริ่มต้น = หน้าตาปัจจุบันทุกอย่าง · โทนเดิม (neon, erp, minimal, warm) ใช้สีใน globals.css ไม่ตั้งค่าทับ
 * - โทนใหม่และสีเน้นตั้งเป็นตัวแปร CSS บน <html> · สีเน้นถูกปรับให้อ่านออกเองทุกพื้น (contrast ≥ 4.5)
 */
export type ThemeMode = "dark" | "system" | "light";
export type ThemeSide = "dark" | "light";

export interface ThemePrefs { mode: ThemeMode; darkTone: string; lightTone: string; /** "" = สีเน้นของโทน · "#RRGGBB" = ที่ผู้ใช้เลือก */ accent: string }

export const THEME_MODES: { id: ThemeMode; label: string; description: string }[] = [
  { id: "dark", label: "มืด (ปัจจุบัน)", description: "พื้นเข้มถนอมสายตา" },
  { id: "system", label: "ตามระบบ", description: "สลับมืดและสว่างตามการตั้งค่าของเครื่อง" },
  { id: "light", label: "สว่าง", description: "พื้นสว่าง เหมาะกับเอกสารและตาราง" },
];

export interface ThemeTone {
  id: string; label: string; description: string;
  background: string; surface1: string; surface2: string; ink: string;
  accent: string; blue: string; danger: string; warning: string;
  /** สีทั้งชุดอยู่ใน globals.css แล้ว ไม่ต้องตั้งทับ */
  builtIn?: boolean;
}

const DARK = { ink: "#FFFFFF", danger: "#FF6961", warning: "#FFCC00" };
export const DARK_TONES: ThemeTone[] = [
  { ...DARK, id: "neon", label: "ดำนีออน", description: "ธีมปัจจุบันของระบบ", background: "#0D0D0D", surface1: "#0F0F12", surface2: "#14141A", accent: "#00FFD1", blue: "#0090FF", danger: "#FF3B30", builtIn: true },
  { ...DARK, id: "navy", label: "น้ำเงินกรมท่า", description: "พื้นน้ำเงินเข้ม สีเน้นฟ้า", background: "#0A1222", surface1: "#0F1A2E", surface2: "#15233B", accent: "#5CC8FF", blue: "#6EA8FF" },
  { ...DARK, id: "graphite", label: "เทากราไฟต์", description: "พื้นเทาเข้ม ตัดกันนุ่มกว่าดำสนิท", background: "#1B1D21", surface1: "#22252A", surface2: "#2A2E34", accent: "#5EEAD4", blue: "#7AB5FF" },
  { ...DARK, id: "forest", label: "เขียวป่า", description: "พื้นเขียวเข้ม สีเน้นเขียวอ่อน", background: "#0B1512", surface1: "#101D19", surface2: "#162722", accent: "#6EE7B7", blue: "#7CC4FF" },
  { ...DARK, id: "plum", label: "ม่วงพลัม", description: "พื้นม่วงเข้ม สีเน้นลาเวนเดอร์", background: "#150F1E", surface1: "#1C1528", surface2: "#261D35", accent: "#C4B5FD", blue: "#93B4FF" },
];

const LIGHT = { danger: "#B91C1C", warning: "#B45309" };
export const LIGHT_TONES: ThemeTone[] = [
  { ...LIGHT, id: "erp", label: "สว่างมาตรฐาน", description: "พื้นเทาอ่อน การ์ดขาว คมชัด", background: "#F3F6FA", surface1: "#FFFFFF", surface2: "#FFFFFF", ink: "#0F172A", accent: "#0F766E", blue: "#0369A1", builtIn: true },
  { ...LIGHT, id: "minimal", label: "สว่างเรียบหรู", description: "ขาวโปร่ง สีเน้นน้ำเงิน", background: "#F5F5F7", surface1: "#FFFFFF", surface2: "#FFFFFF", ink: "#1D1D1F", accent: "#0066CC", blue: "#2563EB", warning: "#B54708", builtIn: true },
  { ...LIGHT, id: "warm", label: "ครีมถนอมสายตา", description: "โทนครีมอุ่น ลดแสงสีฟ้า", background: "#F7F3EB", surface1: "#FFFDF9", surface2: "#FFFDF9", ink: "#292524", accent: "#0F766E", blue: "#0369A1", builtIn: true },
  { ...LIGHT, id: "mist", label: "ฟ้าหมอก", description: "พื้นฟ้าอ่อน สีเน้นน้ำเงินเข้ม", background: "#EAF1F8", surface1: "#FAFCFF", surface2: "#FFFFFF", ink: "#10243A", accent: "#1D5FA8", blue: "#0369A1", warning: "#9A4708" },
  { ...LIGHT, id: "sage", label: "เขียวเสจ", description: "พื้นเขียวอ่อน สีเน้นเขียวเข้ม", background: "#EDF3EC", surface1: "#FBFDFA", surface2: "#FFFFFF", ink: "#1C2B22", accent: "#2F6B45", blue: "#1F6391", warning: "#9A4708" },
];

/** สีเน้นสำเร็จรูป (ผู้ใช้เลือกสีอื่นเองได้) */
export const ACCENT_PRESETS: { value: string; label: string }[] = [
  { value: "", label: "ตามโทน" }, { value: "#14B8A6", label: "เขียวอมฟ้า" }, { value: "#0EA5E9", label: "ฟ้า" }, { value: "#3B82F6", label: "น้ำเงิน" },
  { value: "#8B5CF6", label: "ม่วง" }, { value: "#EC4899", label: "ชมพู" }, { value: "#F97316", label: "ส้ม" }, { value: "#EAB308", label: "เหลือง" }, { value: "#22C55E", label: "เขียว" },
];

export const DEFAULT_THEME: ThemePrefs = { mode: "dark", darkTone: "neon", lightTone: "erp", accent: "" };

const HEX = /^#[0-9a-f]{6}$/i;
/** รับค่าจากที่เก็บหรือ client: ค่าที่ไม่รู้จักกลับเป็นค่าเริ่มต้น */
export function normalizeThemePrefs(v: any): ThemePrefs {
  const tone = (list: ThemeTone[], id: unknown, fallback: string) => (list.some((t) => t.id === id) ? String(id) : fallback);
  return {
    mode: THEME_MODES.some((m) => m.id === v?.mode) ? v.mode : DEFAULT_THEME.mode,
    darkTone: tone(DARK_TONES, v?.darkTone, DEFAULT_THEME.darkTone),
    lightTone: tone(LIGHT_TONES, v?.lightTone, DEFAULT_THEME.lightTone),
    accent: typeof v?.accent === "string" && HEX.test(v.accent) ? v.accent.toUpperCase() : "",
  };
}

/** ค่าที่เก็บแบบเดิม (nexus_theme / nexus_light_variant) */
export function legacyThemePrefs(mode: string | null, lightVariant: string | null): ThemePrefs {
  const tone = (v: string | null) => (v?.startsWith("light-") ? v.slice(6) : undefined);
  return normalizeThemePrefs({ mode: mode?.startsWith("light-") ? "light" : mode, lightTone: tone(mode) || tone(lightVariant) });
}

// ---------- สี ----------
type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (c: Rgb) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
const triplet = (hex: string) => toRgb(hex).join(" ");
const luminance = (hex: string) => {
  const [r, g, b] = toRgb(hex).map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** อัตราส่วนความต่างสีตาม WCAG (1–21) */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** ปรับสีเข้ม/อ่อนทีละน้อยจนอ่านออกบนทุกพื้นที่กำหนด */
export function readableOn(color: string, surfaces: string[], side: ThemeSide, min = 4.5): string {
  const toward = side === "dark" ? 255 : 0, from = toRgb(color);
  for (let t = 0; t <= 1; t += 0.04) {
    const c = toHex(from.map((x) => x + (toward - x) * t) as Rgb);
    if (surfaces.every((s) => contrastRatio(c, s) >= min)) return c;
  }
  return side === "dark" ? "#FFFFFF" : "#000000";
}

// ---------- ผลที่ใช้กับหน้าจอ ----------
export const toneOf = (prefs: ThemePrefs, side: ThemeSide): ThemeTone =>
  (side === "dark" ? DARK_TONES : LIGHT_TONES).find((t) => t.id === (side === "dark" ? prefs.darkTone : prefs.lightTone)) || (side === "dark" ? DARK_TONES : LIGHT_TONES)[0];

export const themeSide = (prefs: ThemePrefs, prefersLight: boolean): ThemeSide => (prefs.mode === "system" ? (prefersLight ? "light" : "dark") : prefs.mode);

/** สีเน้นที่ใช้จริงบนโทนนั้น (หลังปรับให้อ่านออก) */
export function accentOn(tone: ThemeTone, side: ThemeSide, accent: string): string {
  return accent ? readableOn(accent, [tone.background, tone.surface1, tone.surface2], side) : tone.accent;
}

export interface ThemeDom { attrs: Record<string, string>; vars: Record<string, string> }

/** แอตทริบิวต์และตัวแปร CSS ที่ต้องตั้งบน <html> · โทนเดิมที่ไม่เลือกสีเน้น = ไม่มีตัวแปรทับ */
export function themeDom(prefs: ThemePrefs, side: ThemeSide): ThemeDom {
  const t = toneOf(prefs, side);
  const attrs: Record<string, string> = side === "light" ? { "data-theme": "light", "data-theme-variant": t.id } : t.builtIn ? {} : { "data-dark-tone": t.id };
  const vars: Record<string, string> = {};
  const color = (name: string, hex: string) => { vars[`--${name}`] = hex; vars[`--${name}-rgb`] = triplet(hex); };
  if (!t.builtIn) {
    const ink = triplet(t.ink), glass = triplet(t.surface1);
    vars["--background"] = t.background;
    vars["--foreground"] = t.ink;
    vars["--ink-rgb"] = ink;
    color("surface-0", t.background); color("surface-1", t.surface1); color("surface-2", t.surface2);
    color("nexus-blue", t.blue); color("danger", t.danger); color("warning", t.warning);
    vars["--placeholder"] = `rgb(${ink} / ${side === "dark" ? 0.4 : 0.48})`;
    vars["--glass-bg"] = `rgb(${glass} / ${side === "dark" ? 0.88 : 0.94})`;
    vars["--glass-border"] = `rgb(${ink} / ${side === "dark" ? 0.13 : 0.1})`;
    if (side === "light") vars["--surface-inset"] = `rgb(${ink} / 0.035)`;
  }
  if (!t.builtIn || prefs.accent) color("nexus-teal", accentOn(t, side, prefs.accent));
  return { attrs, vars };
}

const ATTRS = ["data-theme", "data-theme-variant", "data-dark-tone"];
/** ตัวแปรทุกชื่อที่ธีมอาจตั้ง (ใช้ล้างก่อนตั้งชุดใหม่) */
const VARS = Array.from(new Set([...DARK_TONES, ...LIGHT_TONES].flatMap((t) => (["dark", "light"] as const).flatMap((side) => Object.keys(themeDom({ ...DEFAULT_THEME, darkTone: t.id, lightTone: t.id, accent: "#000000" }, side).vars)))));

export function applyThemeDom(root: HTMLElement, dom: ThemeDom): void {
  ATTRS.forEach((a) => (dom.attrs[a] ? root.setAttribute(a, dom.attrs[a]) : root.removeAttribute(a)));
  VARS.forEach((v) => (dom.vars[v] ? root.style.setProperty(v, dom.vars[v]) : root.style.removeProperty(v)));
}

// ---------- ที่เก็บ ----------
export const THEME_STORE_KEY = "nexus_theme_prefs";
/** at = เวลาที่ผู้ใช้เปลี่ยนล่าสุด (ms) · uid = เจ้าของค่าในเครื่องนี้ */
export interface StoredTheme extends ThemePrefs { at: number; uid: string }

/** ข้อความที่เก็บในเครื่อง: ค่าที่เลือก + ผลที่คำนวณแล้วทั้งสองด้าน ให้สคริปต์ก่อนวาดหน้าจอใช้ได้ทันที */
export const themeStoreText = (s: StoredTheme): string => JSON.stringify({ ...s, boot: { dark: themeDom(s, "dark"), light: themeDom(s, "light") } });

export function parseStoredTheme(text: string | null): StoredTheme | null {
  try {
    const v = JSON.parse(text || "null");
    return v && typeof v === "object" ? { ...normalizeThemePrefs(v), at: Number(v.at) || 0, uid: typeof v.uid === "string" ? v.uid : "" } : null;
  } catch { return null; }
}

/**
 * ธีมที่ต้องใช้หลังผู้ใช้ล็อกอิน: ค่าที่เปลี่ยนล่าสุดของผู้ใช้คนนั้น (ในเครื่องนี้หรือในบัญชี)
 * ค่าในเครื่องเป็นของผู้ใช้คนอื่น → ใช้ของบัญชี ไม่มีก็กลับค่าเริ่มต้น (เครื่องที่ใช้ร่วมกันไม่ปนกัน)
 */
export function pickTheme(local: StoredTheme | null, account: any, uid: string): StoredTheme {
  const acc: StoredTheme | null = account && typeof account === "object" ? { ...normalizeThemePrefs(account), at: Number(account.at) || 0, uid } : null;
  const own = local && (!local.uid || local.uid === uid) ? { ...local, uid } : null;
  if (own && acc) return acc.at > own.at ? acc : own;
  return own || acc || { ...DEFAULT_THEME, at: 0, uid };
}

/** สคริปต์ใน <head>: ตั้งธีมก่อนวาดหน้าจอ ไม่ให้กระพริบ · อ่านค่ารูปแบบเดิมได้ด้วย */
export const THEME_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,w=window,s=JSON.parse(localStorage.getItem("${THEME_STORE_KEY}")||"null"),sys=!!(w.matchMedia&&w.matchMedia("(prefers-color-scheme: light)").matches),b;if(s&&s.boot){b=s.boot[s.mode==="system"?(sys?"light":"dark"):s.mode];}else{var m=localStorage.getItem("nexus_theme")||"dark",v=localStorage.getItem("nexus_light_variant")||"light-erp",r=m==="system"?(sys?v:"dark"):m;b=r.indexOf("light-")===0?{attrs:{"data-theme":"light","data-theme-variant":r.slice(6)},vars:{}}:null;}if(!b)return;for(var a in b.attrs)d.setAttribute(a,b.attrs[a]);for(var c in b.vars)d.style.setProperty(c,b.vars[c]);}catch(e){}})();`;
