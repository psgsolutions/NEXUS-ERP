/**
 * ตรวจว่าข้อความยาวจากฐานข้อมูลไม่ดันล้นกรอบ — ใช้ CSS จริงของแอป ไม่ต้องเปิดเซิร์ฟเวอร์และไม่แตะฐานข้อมูล
 *   npm run check:overflow
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");

const LONG = "บริษัท ตัวอย่างชื่อยาวมากเพื่อทดสอบการแสดงผลข้อมูลจากฐานข้อมูล จำกัด (สำนักงานใหญ่)";
const TOKEN = "PRD-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

// รูปแบบที่ใช้จริงในหน้าจอ แต่ละกรอบกว้าง 300px · ทุกกล่องข้างในต้องไม่เกินกรอบ
const CASES = {
  "ป้ายที่เลือกแล้ว + ปุ่ม": `<div class="flex items-center justify-between"><div class="flex items-center gap-2 truncate"><span class="truncate">${LONG}</span></div><button class="shrink-0 ml-2">เปลี่ยน</button></div>`,
  "ข้อความตัดท้ายในแถว": `<div class="flex gap-2"><span class="truncate">${LONG}</span><span class="shrink-0">แก้ไข</span></div>`,
  "กล่องครอบข้อความตัดท้าย": `<div class="flex gap-2"><div class="flex-1"><p class="truncate">${LONG}</p></div><span class="shrink-0">แก้ไข</span></div>`,
  "ช่องกรอกในแถว": `<div class="flex gap-2"><input class="truncate w-full" value="${LONG}"><input class="truncate w-full" value="${LONG}"></div>`,
  "ช่องกรอกในกริด": `<div class="grid" style="grid-template-columns:1fr 1fr"><div><input class="truncate w-full" value="${LONG}"></div><div class="truncate">${LONG}</div></div>`,
  "รหัสยาวไม่มีเว้นวรรค": `<div><p>${TOKEN}</p></div>`,
  "แผงความกว้างคงที่ยังกว้างเท่าเดิม": `<div class="flex"><aside class="w-32" data-fixed="128"><p class="truncate">${LONG}</p></aside><div class="flex-1"><p class="truncate">${LONG}</p></div></div>`,
};

// วรรณยุกต์ซ้อนและสระล่างต้องไม่ถูกขอบกล่องตัด · data-clip = กล่องที่ตัดข้อความ (วัดจากฟอนต์ Sarabun จริง)
const TALL = "ตั้งปั๊มปุ๊ฐู้ที่";
const CLIP_CASES = {
  "ป้ายช่องกรอก": `<label data-clip class="text-[11px] leading-none flex items-center thai-clip"><span data-clip class="truncate min-w-0">${TALL}</span></label>`,
  "ช่องอ่านอย่างเดียว": `<div data-clip class="text-[14px] flex items-center whitespace-nowrap thai-clip"><span data-clip class="truncate min-w-0">${TALL}</span></div>`,
  "หัวข้อชิดบรรทัดที่ตัดท้าย": `<p data-clip class="text-lg font-bold leading-none truncate">${TALL}</p>`,
  "จำกัดบรรทัดเดียว": `<p data-clip class="text-[11px] leading-snug line-clamp-1">${TALL}</p>`,
  "จำกัดสองบรรทัด": `<p data-clip class="text-[14px] font-bold leading-tight line-clamp-2">${TALL}</p>`,
};

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "overflow-"));
  const html = path.join(dir, "cases.html");
  const body = Object.entries(CASES).map(([name, c]) => `<div data-case="${name}" style="width:300px;margin:8px;border:1px solid red">${c}</div>`).join("");
  const clipBody = Object.entries(CLIP_CASES).map(([name, c]) => `<div data-clip-case="${name}" style="width:300px;margin:24px 8px">${c}</div>`).join("");
  const fonts = [["Regular", "100 500"], ["Bold", "600 900"]].map(([f, w]) => `@font-face{font-family:Sb;font-weight:${w};src:url(data:font/ttf;base64,${fs.readFileSync(`public/fonts/Sarabun-${f}.ttf`).toString("base64")})}`).join("");
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="app.css"><style>${fonts}:root{--font-sarabun:Sb}</style><body>${body}${clipBody}</body>`);
  const cli = require.resolve("tailwindcss/lib/cli.js");
  execFileSync(process.execPath, [cli, "-c", "tailwind.config.ts", "-i", "src/app/globals.css", "-o", path.join(dir, "app.css"), "--content", html.split(path.sep).join("/")], { stdio: "pipe" });

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file:///" + html.split(path.sep).join("/"));
  const bad = await page.$$eval("[data-case]", (frames) => frames.flatMap((f) => {
    const right = f.getBoundingClientRect().right;
    const over = Math.max(0, ...[...f.querySelectorAll("*")].map((el) => el.getBoundingClientRect().right - right));
    // เผื่อ 6px = overflow-clip-margin ของวรรณยุกต์ไทย ซึ่งนับใน scrollWidth แต่ไม่ได้ล้นจริง
    const spill = Math.max(over, f.scrollWidth - f.clientWidth - 6);
    const squeezed = [...f.querySelectorAll("[data-fixed]")].some((el) => Math.abs(el.getBoundingClientRect().width - Number(el.dataset.fixed)) > 1);
    if (squeezed) return [`${f.dataset.case}: แผงถูกบีบ`];
    return spill > 1 ? [`${f.dataset.case}: ล้น ${Math.round(spill)}px`] : [];
  }));
  await page.evaluate(() => document.fonts.ready);
  bad.push(...await page.$$eval("[data-clip-case]", (frames) => frames.flatMap((f) => {
    const ctx = document.createElement("canvas").getContext("2d");
    const text = document.createTreeWalker(f, NodeFilter.SHOW_TEXT).nextNode();
    const cs = getComputedStyle(text.parentElement);
    ctx.font = `${cs.fontWeight} ${cs.fontSize} Sb`;
    const m = ctx.measureText(text.data);
    const range = document.createRange();
    range.selectNodeContents(text);
    const base = range.getClientRects()[0].top + m.fontBoundingBoxAscent;
    const cut = Math.max(...[...f.querySelectorAll("[data-clip]")].map((el) => {
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      const margin = s.overflowY === "clip" ? parseFloat(s.overflowClipMargin) || 0 : 0;
      // clip-path: inset(บน ขวา ล่าง) ค่าติดลบ = เปิดขอบออกไป
      const inset = /inset\(([^)]*)\)/.exec(s.clipPath);
      const [t, , b] = inset ? inset[1].split(" ").map((v) => -parseFloat(v)) : [margin, 0, margin];
      return Math.max(r.top - Math.min(margin, t) - (base - m.actualBoundingBoxAscent), base + m.actualBoundingBoxDescent - (r.bottom + Math.min(margin, b)));
    }));
    return cut > 1.5 ? [`${f.dataset.clipCase}: วรรณยุกต์/สระถูกตัด ${cut.toFixed(1)}px`] : [];
  })));
  // กล่องที่ตัดขอบพร้อมบรรทัดชิดจะตัดวรรณยุกต์ ให้ใช้ class thai-clip แทน overflow-hidden
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".tsx") ? [path.join(d, e.name)] : []);
  for (const file of walk("src")) fs.readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    for (const [cls] of line.matchAll(/"[^"]*"/g)) if (/\boverflow-hidden\b/.test(cls) && /\bleading-(none|tight|snug)\b/.test(cls)) bad.push(`${file}:${i + 1} ใช้ overflow-hidden คู่กับบรรทัดชิด`);
  });
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (bad.length) { console.error("❌ ข้อความล้นกรอบ\n  " + bad.join("\n  ")); process.exit(1); }
  console.log(`✅ OVERFLOW CHECK PASSED (${Object.keys(CASES).length + Object.keys(CLIP_CASES).length} รูปแบบ)`);
})().catch((e) => { console.error(e.message); process.exit(1); });
