#!/usr/bin/env node
// ลบ remote branch claude/* และ gemini/* ที่รวมเข้า origin/main แล้ว (branch ที่ยังไม่รวม main และ backup/* ไม่ถูกแตะ)
//
//   node scripts/ai-prune-branches.mjs          ดูรายการอย่างเดียว ไม่ลบ (ค่าเริ่มต้น)
//   node scripts/ai-prune-branches.mjs --yes    ลบจริง (ต้องให้ผู้ใช้อนุมัติก่อน)
//
// fetch ไม่สำเร็จ = หยุด เพราะข้อมูลในเครื่องอาจเก่า · ลบเฉพาะเมื่อ branch บน origin ยังอยู่ที่ commit ที่ตรวจแล้ว
// เก็บ branch กับ commit ก่อนลบไว้ที่ scratch/ กู้คืนด้วย `git push origin <commit>:refs/heads/<branch>`
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BATCH = 25; // กัน command line ยาวเกินบน Windows
const yes = process.argv.includes("--yes");
const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const list = (filter) =>
  git("for-each-ref", `--${filter}=origin/main`, "--format=%(refname:lstrip=3)\t%(objectname)", "refs/remotes/origin/claude", "refs/remotes/origin/gemini")
    .split("\n").filter(Boolean).map((r) => r.split("\t"));

try {
  git("fetch", "--quiet", "--prune", "origin");
} catch {
  console.error("fetch ไม่สำเร็จ ไม่ลบอะไร (ต้องเทียบกับ origin/main ล่าสุดเท่านั้น)");
  process.exit(2);
}

const merged = list("merged");
console.log(`รวมแล้ว ${merged.length} branch · ยังไม่รวม (เก็บไว้) ${list("no-merged").length} branch`);
for (const [name, sha] of merged) console.log(`- ${name} ${sha.slice(0, 8)}`);
if (!yes || !merged.length) {
  if (merged.length) console.log("\nยังไม่ได้ลบ · ลบจริงด้วย --yes");
  process.exit(0);
}

const dir = join(git("rev-parse", "--show-toplevel"), "scratch");
mkdirSync(dir, { recursive: true });
const log = join(dir, `pruned-branches-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`);
writeFileSync(log, merged.map((r) => r.join("\t")).join("\n") + "\n");
console.log(`\nบันทึกไว้กู้คืน: ${log}`);

let failed = 0;
for (let i = 0; i < merged.length; i += BATCH) {
  const part = merged.slice(i, i + BATCH);
  try {
    git(
      "push", "--quiet", "origin",
      ...part.map(([name, sha]) => `--force-with-lease=refs/heads/${name}:${sha}`),
      ...part.map(([name]) => `:refs/heads/${name}`),
    );
  } catch {
    failed++;
  }
}
git("fetch", "--quiet", "--prune", "origin");
console.log(`เหลือที่รวมแล้วแต่ยังไม่ลบ ${list("merged").length} branch · ยังไม่รวม ${list("no-merged").length} branch`);
process.exit(failed ? 1 : 0);
