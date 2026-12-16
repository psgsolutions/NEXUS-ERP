// ส่วนที่ทดสอบแยกได้ของ scripts/ai-send.mjs
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** ตัดให้เหลือสรุปท้าย: ตั้งแต่บรรทัด "ผล:" สุดท้าย (ข้อความระหว่างทางไม่กินโควตา) · ไม่มี "ผล:" เก็บส่วนท้าย */
export function summaryOf(text, max) {
  const at = [...text.matchAll(/^[ \t>*_`-]*ผล[*_]*\s*:/gm)].pop()?.index;
  if (at === undefined) return text.length > max ? "…" + text.slice(-max) : text;
  const s = text.slice(at).trim();
  return s.length > max ? s.slice(0, max) + "…" : s;
}

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};

/**
 * จองโฟลเดอร์ก่อนเริ่มงาน คืน "" = จองได้ หรือข้อความบอกเหตุผลที่จองไม่ได้
 * ตัวส่งถูกปิดกลางทาง ตัวรับอาจยังทำงานต่อ จึงยึดคืนได้เมื่อเลยเวลาสูงสุดของงานแล้วเท่านั้น
 */
export function takeLock(file, info, maxMs, now = Date.now(), isAlive = alive) {
  mkdirSync(dirname(file), { recursive: true });
  const body = JSON.stringify({ ...info, pid: process.pid, at: now });
  for (let i = 0; i < 2; i++) {
    try { writeFileSync(file, body, { flag: "wx" }); return ""; } catch (e) { if (e.code !== "EEXIST") throw e; }
    let held = {};
    try { held = JSON.parse(readFileSync(file, "utf8")); } catch { /* ไฟล์เสียหรือกำลังเขียน = ถือว่ายังจองอยู่ */ }
    const min = held.at ? Math.round((now - held.at) / 60_000) : null;
    const running = isAlive(held.pid ?? -1);
    if (running || !held.at || now - held.at < maxMs) {
      return `มีงานส่งตรงใช้โฟลเดอร์นี้อยู่ (${held.task || "ไม่ทราบงาน"}${min === null ? "" : ` เริ่ม ${min} นาทีก่อน`} PID ${held.pid ?? "?"}${running ? "" : " ตัวส่งปิดไปแล้ว แต่ตัวรับอาจยังทำงาน"}) · รอให้จบ หรือถ้าแน่ใจว่าไม่มีงานค้าง ลบไฟล์ ${file}`;
    }
    rmSync(file, { force: true });
  }
  return `จองโฟลเดอร์ไม่สำเร็จ: ${file}`;
}

/** ปล่อยเฉพาะที่ตัวเองจอง */
export function releaseLock(file) {
  try { if (JSON.parse(readFileSync(file, "utf8")).pid === process.pid) rmSync(file, { force: true }); } catch { /* ไม่มีไฟล์แล้ว */ }
}
