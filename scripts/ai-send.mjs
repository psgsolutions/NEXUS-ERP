#!/usr/bin/env node
// ส่งงานให้ AI อีกตัวโดยตรง ไม่ต้องให้ผู้ใช้คัดลอกข้อความไปวาง (AGENTS.md หัวข้อ E, docs/AI_WORKFLOW_TH.md ข้อ 7)
//
//   node scripts/ai-send.mjs gemini <ไฟล์งาน.md>        ให้ Gemini (Antigravity CLI: agy) ทำงาน แล้วพิมพ์สรุปสั้นกลับมา
//   node scripts/ai-send.mjs claude <ไฟล์งาน.md>        ให้ Claude (Claude Code: claude) ทำงาน
//   node scripts/ai-send.mjs gemini <ไฟล์งาน.md> --follow   คุยต่อในบทสนทนาเดิมของงานก่อนหน้า (เช่น ให้แก้ตามที่ตรวจ)
//   node scripts/ai-send.mjs gemini --status             ดูงานล่าสุด: กำลังทำ / เสร็จ (พิมพ์สรุป) / ถูกปิดกลางทาง
//   node scripts/ai-send.mjs gemini --dry <ไฟล์งาน.md>  ดูคำสั่งที่จะรันโดยไม่รันจริง
//
// อีกตัวทำงานใน git worktree ของงานส่งตรงโดยเฉพาะ (โฟลเดอร์ข้าง repo ชื่อ <repo>-gemini-mail / <repo>-claude-mail)
// ไม่ใช้ร่วมกับโฟลเดอร์ที่เปิดห้องแชตใน IDE · มีงานรันอยู่หรือมีไฟล์แก้ค้าง สคริปต์หยุด ไม่ทับงานเดิม
// ตัวรับรันแยกจากตัวส่ง: ปิดห้องแชตหรือโปรแกรมของตัวส่งแล้ว ดูผลย้อนหลังด้วย --status ถ้าตัวรับถูกปิดไปด้วย ทำต่อด้วย --follow
// ผลเต็มเก็บที่ scratch/ai-mail/ (ไม่ commit) ตัวส่งเห็นเฉพาะสรุปท้ายไม่เกิน ~2,000 ตัวอักษร เพื่อประหยัด token
// ตัวรับห้ามส่งต่ออีกทอด (กันส่งงานวนไม่รู้จบ) ถ้ามีงานกลับมา ให้เขียนในสรุปท้ายแทน
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { alive, noteChild, readStream, releaseLock, shimTarget, summaryOf, takeLock } from "./ai-send-lib.mjs";

const TIMEOUT_MIN = Number(process.env.AI_SEND_TIMEOUT_MIN || 40);
const MAX_PRINT = 2000;

const args = process.argv.slice(2);
const flag = (f) => {
  const i = args.indexOf(f);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const dry = flag("--dry");
const follow = flag("--follow");
const status = flag("--status");
const [target, taskFile] = args;

const die = (msg) => {
  console.error(msg);
  process.exit(2);
};
if (!["gemini", "claude"].includes(target) || (!taskFile && !status)) {
  die("ใช้: node scripts/ai-send.mjs <gemini|claude> <ไฟล์งาน.md> [--follow] [--dry] หรือ <gemini|claude> --status");
}
if (process.env.AI_SEND_DEPTH) {
  die("ห้ามส่งต่ออีกทอด: งานนี้ถูกส่งมาจาก AI อีกตัวแล้ว ให้เขียนสิ่งที่ต้องให้อีกฝั่งทำไว้ในสรุปท้ายแทน");
}
if (!status && !existsSync(taskFile)) die(`ไม่พบไฟล์งาน: ${taskFile}`);

const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
// โฟลเดอร์ repo หลัก ไม่ว่าจะรันจาก worktree ไหน (ทุกตัวส่งจึงใช้โฟลเดอร์และไฟล์จองเดียวกัน)
const root = dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir"));
const from = target === "gemini" ? "Claude" : "Gemini";

// 1) worktree ของตัวรับ: สร้างครั้งแรกจาก origin/main แบบ detached (ตัวรับสร้าง branch ของตัวเองตาม AGENTS.md หัวข้อ C)
const wt = join(dirname(root), `${basename(root)}-${target}-mail`);
if (!existsSync(wt) && !status) {
  git("fetch", "--quiet", "origin", "main");
  if (!dry) {
    git("worktree", "add", "--detach", wt, "origin/main");
    console.log(`สร้าง worktree ${wt}`);
  }
}

// ไม่นับ scratch/ (กล่องจดหมายและไฟล์จองของสคริปต์นี้เอง)
const dirtyFiles = () => git("-C", wt, "status", "--porcelain", "--", ".", ":(exclude)scratch").split("\n").filter(Boolean);

// 2) ไฟล์งานในกล่องจดหมาย (อยู่ใน scratch/ ของ worktree ตัวรับ ไม่ commit)
const mailDir = join(wt, "scratch", "ai-mail");
// งานล่าสุดที่ส่งให้ตัวรับนี้ (เขียนตอนเริ่ม ใช้กับ --status และ --follow)
const lastFile = join(mailDir, `${target}-last.json`);
const last = existsSync(lastFile) ? JSON.parse(readFileSync(lastFile, "utf8")) : null;
const readOut = (f) => readStream(existsSync(f) ? readFileSync(f, "utf8") : "");
const report = (r, outFile) => {
  const note = r.denied ? `\n\n(ถูกปฏิเสธสิทธิ์ ${r.denied} ครั้ง ดู ${outFile})` : "";
  console.log(`\n===== ผลจาก ${target} (${r.ok ? "สำเร็จ" : "ไม่สำเร็จ"}) · ผลเต็ม ${outFile} =====\n${summaryOf(r.text, MAX_PRINT)}${note}`);
};
if (status) {
  if (!last) die(`ยังไม่เคยส่งงานให้ ${target}`);
  const r = readOut(last.outFile);
  const min = Math.round((Date.now() - last.at) / 60_000);
  console.log(`งานล่าสุด: ${last.task} · ส่งเมื่อ ${min} นาทีก่อน`);
  if (r.done) { report(r, last.outFile); process.exit(r.ok ? 0 : 1); }
  if (last.child && alive(last.child)) console.log(`กำลังทำอยู่ (PID ${last.child})`);
  else console.log(`ถูกปิดกลางทางก่อนจบ · ไฟล์แก้ค้างใน ${wt}: ${dirtyFiles().length} ไฟล์ · ทำต่อด้วย --follow`);
  process.exit(last.child && alive(last.child) ? 0 : 1);
}

const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
const lockFile = join(mailDir, ".running");
const inbox = join(mailDir, `${stamp}-from-${from.toLowerCase()}.md`);
const task = readFileSync(taskFile, "utf8");
const header = [
  `# 📥 งานจาก ${from} (ส่งตรงผ่าน scripts/ai-send.mjs)`,
  "",
  "กติกาสำหรับงานที่ส่งตรง (นอกเหนือจาก AGENTS.md):",
  "- ทำในโฟลเดอร์นี้เท่านั้น (git worktree ของคุณ) · `git fetch` แล้วเริ่มจาก origin/main หรือ branch ที่งานระบุ",
  "- ทำตาม AGENTS.md ทุกข้อ: รัน ai-busy, branch ชื่อของคุณ, ตรวจตามข้อ A5, push และเปิด PR · ห้าม merge ห้าม deploy",
  "- ห้ามเรียก `node scripts/ai-send.mjs` ต่อ · เรื่องที่ผู้ใช้ต้องตัดสินใจ ห้ามเลือกเอง ให้หยุดแล้วเขียนคำถามในสรุปท้าย",
  "- ทำรวดเดียวจนจบ ห้ามส่งข้อความคั่นระหว่างทาง (เช่น \"กำลังรอผลตรวจ…\") ตัวส่งจะถือว่าจบงานทันที · คำสั่งที่ใช้เวลานานให้รอจนเสร็จก่อนตอบ",
  "- จบงานให้ตอบสรุปท้ายไม่เกิน 15 บรรทัด ภาษาไทย ตามรูปแบบนี้เท่านั้น (ตัวส่งอ่านแค่ส่วนนี้):",
  "",
  "```",
  "ผล: เสร็จ / ทำได้บางส่วน / ทำไม่ได้ · <หนึ่งประโยค>",
  "branch / PR: <ชื่อ branch> · <ลิงก์ PR หรือ ไม่มี>",
  "ตรวจแล้ว: <คำสั่งที่รันและผล>",
  "ต้องให้ผู้ใช้ตัดสินใจ: <คำถาม หรือ ไม่มี>",
  `ต้องให้ ${from} ทำ/ตรวจ: <รายการ หรือ ไม่มี>`,
  "➡️ ต่อไป: <ใคร> · <ทำอะไร> · <สถานะ: 🔄 กำลังทำอยู่ / 🙋 รอผู้ใช้ / ⏰ รอเวลา / ⏳ รอคิว / ⚠️ ติดปัญหา / ✅ เสร็จ>",
  "```",
  "",
  "---",
  "",
].join("\n");
// prompt เป็น ASCII ล้วน กัน code page ของ Windows ทำภาษาไทยเพี้ยน (เนื้องานภาษาไทยอยู่ในไฟล์)
const prompt = `Read the task file ${inbox.replace(/\\/g, "/")} and do exactly what it says. Answer in Thai.`;

// 3) คำสั่งของแต่ละตัว (session id เก็บไว้ใช้กับ --follow)
const sessionFile = join(mailDir, `${target}-session.txt`);
const lastSession = (last && readOut(last.outFile).sid) || (existsSync(sessionFile) ? readFileSync(sessionFile, "utf8").trim() : "");
if (follow && !lastSession) die("ยังไม่มีบทสนทนาก่อนหน้าให้ --follow");

let cmd;
let cmdArgs;
if (target === "gemini") {
  cmd = "agy";
  cmdArgs = ["-p", prompt, "--output-format", "stream-json", "--print-timeout", `${TIMEOUT_MIN}m`];
  if (follow) cmdArgs.push("--conversation", lastSession);
} else {
  cmd = "claude";
  cmdArgs = [
    "-p", prompt,
    "--output-format", "stream-json", "--verbose",
    "--permission-mode", "acceptEdits",
    "--allowedTools",
    "Bash(git *),Bash(npm run *),Bash(npm test *),Bash(npx vitest *),Bash(node scripts/*),Bash(gh *)",
  ];
  if (follow) cmdArgs.push("--resume", lastSession);
}
const extra = process.env[`AI_SEND_${target.toUpperCase()}_ARGS`];
if (extra) cmdArgs.push(...extra.split(" ").filter(Boolean));

const shown = `${cmd} ${cmdArgs.map((a) => (/[\s"]/.test(a) ? JSON.stringify(a) : a)).join(" ")}`;
if (dry) {
  const state = !existsSync(wt) ? "ยังไม่มี (สร้างให้ตอนส่งจริง)" : existsSync(lockFile) ? "มีงานรันอยู่หรือค้าง" : dirtyFiles().length ? `มีไฟล์แก้ค้าง ${dirtyFiles().length} ไฟล์` : existsSync(join(wt, "node_modules")) ? "ว่าง พร้อมส่ง" : "ยังไม่ได้ npm install";
  console.log(`worktree: ${wt}\nสถานะ: ${state}\nไฟล์จอง: ${lockFile}\nไฟล์งาน: ${inbox}\nคำสั่ง: ${shown}`);
  process.exit(0);
}

// 4) จองโฟลเดอร์ แล้วตรวจว่าไม่มีงานค้างของใคร (--follow = ทำต่อจากงานเดิมของตัวเอง มีไฟล์แก้ค้างได้)
if (!existsSync(join(wt, "node_modules"))) die(`ยังส่งไม่ได้: รัน npm install ใน ${wt} หนึ่งครั้งก่อน`);
const busyWith = takeLock(lockFile, { task: basename(taskFile), target }, (TIMEOUT_MIN + 2) * 60_000);
if (busyWith) die(`ยังส่งไม่ได้: ${busyWith}`);
process.on("exit", () => releaseLock(lockFile));
const dirty = follow ? [] : dirtyFiles();
if (dirty.length) die(`ยังส่งไม่ได้: ${wt} (branch ${git("-C", wt, "rev-parse", "--abbrev-ref", "HEAD")}) มีไฟล์แก้ค้าง ${dirty.length} ไฟล์ commit หรือเก็บงานนั้นก่อน (ถ้าเป็นงานที่ถูกปิดกลางทาง ใช้ --follow)\n${dirty.slice(0, 10).join("\n")}`);

writeFileSync(inbox, header + task);
console.log(`ส่งงานให้ ${target} แล้ว กำลังรอ (สูงสุด ${TIMEOUT_MIN} นาที) · ไฟล์งาน ${inbox}`);

// Windows: หาไฟล์จริงของคำสั่งก่อน เพราะ PATH ของ node อาจยังไม่มีโฟลเดอร์ที่เพิ่งติดตั้ง
// .exe เรียกตรงไม่ผ่าน shell · .cmd (เช่น claude ที่ติดตั้งด้วย npm) ต้องผ่าน shell และ quote ด้วย "" (argument ไม่มี " อยู่ข้างใน)
// ตั้งที่อยู่เองได้ด้วย AI_SEND_GEMINI_BIN / AI_SEND_CLAUDE_BIN
const win = process.platform === "win32";
const findWinBin = (name) => {
  const override = process.env[`AI_SEND_${target.toUpperCase()}_BIN`];
  if (override) return override;
  try {
    const found = execFileSync("where.exe", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split(/\r?\n/).filter(Boolean);
    const pick = found.find((f) => /\.exe$/i.test(f)) || found.find((f) => /\.cmd$/i.test(f));
    if (pick) return pick;
  } catch {
    // ไม่อยู่ใน PATH ลองตำแหน่งที่ตัวติดตั้งใช้
  }
  const home = process.env.USERPROFILE || "";
  const guesses = [
    join(process.env.LOCALAPPDATA || "", name, "bin", `${name}.exe`),
    join(home, ".local", "bin", `${name}.exe`),
    join(process.env.APPDATA || "", "npm", `${name}.cmd`),
  ];
  return guesses.find((g) => existsSync(g)) || name;
};
const bin = win ? findWinBin(cmd) : cmd;
// .cmd ที่ npm สร้างเป็นแค่ตัวชี้ไปโปรแกรมจริง: เรียกตัวจริงตรง ๆ จะได้รู้ PID ที่ทำงานจริงและไม่ตายตามตัวส่ง
const shim = win && /\.cmd$/i.test(bin) ? shimTarget(readFileSync(bin, "utf8")) : "";
const shimPath = shim && join(dirname(bin), shim);
const real = shimPath && existsSync(shimPath) ? shimPath : bin;
const [exe, pre] = /\.[cm]?js$/i.test(real) ? [process.execPath, [real]] : [real, []];
const viaShell = win && !/\.exe$/i.test(exe);
// 5) รันตัวรับแยกกลุ่มโปรเซส เขียนผลลงไฟล์ทีละเหตุการณ์ ตัวส่งปิดไปก่อนผลก็ไม่หาย
const outFile = inbox.replace(/\.md$/, ".result.jsonl");
const out = openSync(outFile, "w");
const errFile = inbox.replace(/\.md$/, ".err.txt");
const err = openSync(errFile, "w");
const run = {
  file: viaShell ? `"${exe}" ${cmdArgs.map((a) => `"${a}"`).join(" ")}` : exe,
  args: viaShell ? [] : [...pre, ...cmdArgs],
  shell: viaShell,
};
// PID ที่จดเป็นของตัวกลาง ซึ่งอยู่จนตัวรับจบ
const child = spawn(process.execPath, [fileURLToPath(new URL("./ai-send-runner.mjs", import.meta.url))], {
  cwd: wt,
  detached: true,
  windowsHide: true,
  stdio: ["ignore", out, err],
  env: { ...process.env, AI_SEND_DEPTH: "1", AI_SEND_RUN: JSON.stringify(run) },
});
closeSync(out);
closeSync(err);
child.on("error", (e) => die(`เรียก ${bin} ไม่สำเร็จ: ${e.message} (ติดตั้งและเข้าสู่ระบบ ${cmd} แล้วหรือยัง ดู docs/AI_WORKFLOW_TH.md ข้อ 7)`));
if (child.pid) {
  noteChild(lockFile, child.pid);
  writeFileSync(lastFile, JSON.stringify({ task: basename(taskFile), outFile, child: child.pid, at: Date.now() }));
}
const timer = setTimeout(() => {
  console.error(`เกิน ${TIMEOUT_MIN + 2} นาที หยุดตัวรับ`);
  if (win) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
  else try { process.kill(-child.pid); } catch { /* จบไปแล้ว */ }
}, (TIMEOUT_MIN + 2) * 60_000);

// 6) จบแล้วพิมพ์เฉพาะสรุป
child.on("exit", (code) => {
  clearTimeout(timer);
  const r = readOut(outFile);
  if (r.sid) writeFileSync(sessionFile, r.sid);
  if (!r.done) {
    r.ok = false;
    r.text = `ตัวรับจบโดยไม่มีสรุป (รหัส ${code})${r.sid ? " ทำต่อได้ด้วย --follow" : ""}\n${readFileSync(errFile, "utf8").trim()}`;
  }
  r.ok &&= code === 0;
  report(r, outFile);
  process.exit(r.ok ? 0 : 1);
});
