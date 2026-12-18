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

/**
 * อ่านผลแบบ stream-json (หนึ่งบรรทัดหนึ่งเหตุการณ์) ของ agy และ claude แม้ไฟล์ขาดกลางทาง
 * sid รู้ตั้งแต่เหตุการณ์แรก จึงทำต่อด้วย --follow ได้แม้ตัวรับถูกปิดก่อนจบ · done = มีเหตุการณ์ปิดงานแล้ว
 */
export function readStream(raw) {
  const out = { sid: "", text: "", done: false, ok: false, denied: 0 };
  for (const line of raw.split("\n")) {
    let j;
    try { j = JSON.parse(line); } catch { continue; } // บรรทัดที่ยังเขียนไม่จบ หรือข้อความอื่น
    if (!j || typeof j !== "object") continue;
    out.sid = j.conversation_id || j.session_id || j.result?.conversation_id || out.sid;
    const r = j.event === "result" ? j.result : j.type === "result" ? j : null;
    if (!r) continue;
    out.done = true;
    out.text = r.response ?? r.result ?? "";
    out.ok = !(r.is_error || (r.status && r.status !== "SUCCESS"));
    out.denied = (r.denied_actions ?? r.permission_denials ?? []).length;
  }
  return out;
}

/** โปรแกรมจริง (.exe/.js) ที่ไฟล์ .cmd ของ npm ชี้ไป เป็น path เทียบกับโฟลเดอร์ของ .cmd · ไม่พบคืน "" (ข้าม node.exe ที่ npm ใส่ไว้) */
export function shimTarget(cmdText) {
  const all = [...cmdText.matchAll(/%(?:~dp0|dp0%)\\?([^"%\r\n]+\.(?:exe|[cm]?js))"/gi)].map((m) => m[1]);
  return all.filter((f) => !/^node\.exe$/i.test(f)).pop() || "";
}

export const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};

/**
 * จองโฟลเดอร์ก่อนเริ่มงาน คืน "" = จองได้ หรือข้อความบอกเหตุผลที่จองไม่ได้
 * ตัวส่งถูกปิดกลางทาง ตัวรับอาจยังทำงานต่อ: รู้ PID ตัวรับ (child) ดูจากโปรเซสนั้นเลย ไม่รู้ ยึดคืนได้เมื่อเลยเวลาสูงสุดของงานแล้วเท่านั้น
 */
export function takeLock(file, info, maxMs, now = Date.now(), isAlive = alive) {
  mkdirSync(dirname(file), { recursive: true });
  const body = JSON.stringify({ ...info, pid: process.pid, at: now });
  for (let i = 0; i < 2; i++) {
    try { writeFileSync(file, body, { flag: "wx" }); return ""; } catch (e) { if (e.code !== "EEXIST") throw e; }
    let held = {};
    try { held = JSON.parse(readFileSync(file, "utf8")); } catch { /* ไฟล์เสียหรือกำลังเขียน = ถือว่ายังจองอยู่ */ }
    const min = held.at ? Math.round((now - held.at) / 60_000) : null;
    const running = isAlive(held.pid ?? -1) || (!!held.child && isAlive(held.child));
    if (running || !held.at || (!held.child && now - held.at < maxMs)) {
      return `มีงานส่งตรงใช้โฟลเดอร์นี้อยู่ (${held.task || "ไม่ทราบงาน"}${min === null ? "" : ` เริ่ม ${min} นาทีก่อน`} PID ${held.pid ?? "?"}${running ? "" : " ตัวส่งปิดไปแล้ว แต่ตัวรับอาจยังทำงาน"}) · รอให้จบ หรือถ้าแน่ใจว่าไม่มีงานค้าง ลบไฟล์ ${file}`;
    }
    rmSync(file, { force: true });
  }
  return `จองโฟลเดอร์ไม่สำเร็จ: ${file}`;
}

/** จด PID ของตัวรับลงไฟล์จองที่ตัวเองถืออยู่ */
export function noteChild(file, child) {
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), child }));
}

/** ปล่อยเฉพาะที่ตัวเองจอง */
export function releaseLock(file) {
  try { if (JSON.parse(readFileSync(file, "utf8")).pid === process.pid) rmSync(file, { force: true }); } catch { /* ไม่มีไฟล์แล้ว */ }
}
