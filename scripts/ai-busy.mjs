#!/usr/bin/env node
// บอกว่าไฟล์ไหน "ติดจอง" ก่อนเริ่มแก้ (AGENTS.md หัวข้อ C) ใช้ git อย่างเดียว ไม่แตะฐานข้อมูล
//
//   node scripts/ai-busy.mjs                         สรุป branch ที่ยังไม่รวมเข้า main และไฟล์ที่ main เพิ่งเปลี่ยน
//   node scripts/ai-busy.mjs <ไฟล์หรือโฟลเดอร์>…   ตรวจเฉพาะ path ที่จะแก้ (exit 1 ถ้าติดจองโดย branch อื่น)
//
// ติดจอง (ห้ามแก้)  = ไฟล์อยู่ใน branch claude/* หรือ gemini/* อื่นที่ยังไม่รวมเข้า main
// เพิ่งเปลี่ยน (แก้ได้แต่ห้ามย้อนหรือเขียนใหม่) = เปลี่ยนใน main ภายใน RECENT_HOURS ชั่วโมง
import { execFileSync } from "node:child_process";

const RECENT_HOURS = 48;
const STALE_DAYS = 3;
// ไฟล์ที่ทุกตัวแก้ร่วมกันได้ (แก้เฉพาะแถวของตัวเอง / baseline สร้างใหม่ด้วย --update) จึงไม่นับเป็นติดจอง
const SHARED = new Set([
  "PROJECT_STATE.md",
  "docs/MODULE_NOTES_TH.md",
  "scripts/ui-primitives-baseline.json",
  "scripts/regional-hardcode-baseline.json",
  "scripts/screen-math-baseline.json",
]);

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const lines = (s) => (s ? s.split("\n").filter(Boolean) : []);

try {
  git("fetch", "--quiet", "--prune", "origin");
} catch {
  console.log("(fetch ไม่สำเร็จ ใช้ข้อมูล remote ล่าสุดที่มีในเครื่อง)");
}

const current = (() => {
  try { return git("rev-parse", "--abbrev-ref", "HEAD"); } catch { return ""; }
})();
const targets = process.argv.slice(2).map((p) => p.replace(/\\/g, "/").replace(/^\.\//, ""));
const hit = (file) => targets.length === 0 || targets.some((t) => file === t || file.startsWith(t.endsWith("/") ? t : t + "/"));

// 1) branch ที่ยังไม่รวม (ให้ git กรองในครั้งเดียว: เรียกทีละ branch ช้าเป็นนาทีบน Windows)
const refs = lines(git("for-each-ref", "--no-merged=origin/main", "--format=%(refname:short) %(committerdate:unix)", "refs/remotes/origin/claude", "refs/remotes/origin/gemini"));
const busy = [];
for (const row of refs) {
  const [ref, time] = row.split(" ");
  const name = ref.replace(/^origin\//, "");
  if (name === current) continue;
  const files = lines(git("diff", "--name-only", `origin/main...${ref}`));
  const days = (Date.now() / 1000 - Number(time)) / 86400;
  busy.push({ name, files, days });
}

// 2) ไฟล์ที่ main เพิ่งเปลี่ยน
const recent = new Map();
// ผลแต่ละ commit: \x01หัวข้อ ตามด้วยรายชื่อไฟล์ที่ต่างจาก parent แรก
for (const block of git("log", "origin/main", "--first-parent", "--diff-merges=first-parent", "--name-only", `--since=${RECENT_HOURS} hours ago`, "--format=%x01%s").split("\x01").slice(1)) {
  const [subject, ...files] = lines(block);
  const from = (subject.match(/from [^/\s]+\/(\S+)/) || [])[1] || subject.slice(0, 40);
  for (const f of files) if (!recent.has(f)) recent.set(f, from);
}

let blocked = 0;
console.log(`branch ปัจจุบัน: ${current}`);
console.log(`\nติดจองโดย branch ที่ยังไม่รวม (ห้ามแก้ไฟล์เหล่านี้):`);
for (const b of busy.sort((a, c) => a.days - c.days)) {
  const mine = b.files.filter((f) => hit(f) && !SHARED.has(f));
  if (targets.length && mine.length === 0) continue;
  blocked += mine.length;
  const stale = b.days > STALE_DAYS ? ` · ค้าง ${Math.floor(b.days)} วัน ให้ผู้ใช้รวมหรือปิด` : "";
  console.log(`- ${b.name} (${b.files.length} ไฟล์${stale})`);
  const show = targets.length ? mine : mine.slice(0, 8);
  for (const f of show) console.log(`    ${f}`);
  if (!targets.length && mine.length > show.length) console.log(`    … อีก ${mine.length - show.length} ไฟล์`);
}
if (!blocked) console.log("- ไม่มี");

const rec = [...recent].filter(([f]) => hit(f) && !SHARED.has(f));
console.log(`\nเพิ่งเปลี่ยนใน main ภายใน ${RECENT_HOURS} ชม. (แก้ได้ แต่ห้ามย้อน จัดรูปแบบใหม่ หรือเขียนส่วนนั้นใหม่):`);
const recShow = targets.length ? rec : rec.slice(0, 15);
for (const [f, from] of recShow) console.log(`- ${f}  ← ${from}`);
if (rec.length > recShow.length) console.log(`  … อีก ${rec.length - recShow.length} ไฟล์`);
if (!rec.length) console.log("- ไม่มี");

if (targets.length && blocked) process.exit(1);
