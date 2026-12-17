import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { noteChild, readStream, releaseLock, shimTarget, summaryOf, takeLock } from "../../scripts/ai-send-lib.mjs";

describe("ส่งงานให้ AI อีกตัว (ai-send)", () => {
  it("แสดงตั้งแต่บรรทัด ผล: สุดท้าย ข้อความระหว่างทางไม่กินโควตา", () => {
    const end = "ผล: เสร็จ · ครบ\nbranch / PR: x\n➡️ ต่อไป: ผู้ใช้ · รวม PR";
    expect(summaryOf(`กำลังรอผลตรวจ…\nผล: ทำได้บางส่วน\n${"ก".repeat(5000)}\n${end}`, 2000)).toBe(end);
    expect(summaryOf("เกริ่น\n**ผล:** เสร็จ", 2000)).toBe("**ผล:** เสร็จ");
    expect(summaryOf("ได้ผล: ไม่ใช่หัวบรรทัด", 2000)).toBe("ได้ผล: ไม่ใช่หัวบรรทัด");
    expect(summaryOf("ก".repeat(50) + "ท้าย", 10)).toBe("…" + ("ก".repeat(50) + "ท้าย").slice(-10));
  });

  it("อ่านผลต่อเนื่องของทั้งสองตัว และรู้รหัสบทสนทนาแม้ถูกปิดกลางทาง", () => {
    const init = JSON.stringify({ event: "init", conversation_id: "c1" });
    expect(readStream(`${init}\n{"event":"step_up`)).toMatchObject({ sid: "c1", done: false, ok: false });
    expect(readStream(`${init}\n${JSON.stringify({ event: "result", result: { conversation_id: "c1", status: "SUCCESS", response: "ผล: เสร็จ" } })}\n`))
      .toMatchObject({ sid: "c1", done: true, ok: true, text: "ผล: เสร็จ" });
    expect(readStream(JSON.stringify({ type: "result", session_id: "s1", is_error: true, result: "พัง", permission_denials: [{}] })))
      .toMatchObject({ sid: "s1", done: true, ok: false, denied: 1 });
    expect(readStream("")).toMatchObject({ sid: "", done: false });
  });

  it("หาโปรแกรมจริงจากไฟล์ .cmd ของ npm", () => {
    expect(shimTarget('@ECHO off\r\n"%dp0%\\node_modules\\a\\bin\\claude.exe"   %*\r\n')).toBe("node_modules\\a\\bin\\claude.exe");
    expect(shimTarget('IF EXIST "%dp0%\\node.exe" (\r\n"%_prog%"  "%dp0%\\node_modules\\b\\cli.js" %*')).toBe("node_modules\\b\\cli.js");
    expect(shimTarget("@echo hi")).toBe("");
  });

  describe("ไฟล์จอง", () => {
    let dir = "", file = "";
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-send-")); file = join(dir, "ai-mail", ".running"); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("จองซ้อนไม่ได้ ปล่อยแล้วจองใหม่ได้", () => {
      expect(takeLock(file, { task: "a.md" }, 1000)).toBe("");
      expect(takeLock(file, { task: "b.md" }, 1000)).toContain("a.md");
      expect(JSON.parse(readFileSync(file, "utf8")).task).toBe("a.md");
      releaseLock(file);
      expect(existsSync(file)).toBe(false);
      expect(takeLock(file, { task: "b.md" }, 1000)).toBe("");
    });
    it("ตัวส่งปิดไปแล้ว: ยังไม่ครบเวลาห้ามยึด ครบแล้วยึดได้ · ตัวส่งยังอยู่ห้ามยึดเสมอ", () => {
      const held = JSON.stringify({ pid: 999, at: 1000, task: "a.md" });
      takeLock(file, {}, 1); writeFileSync(file, held);
      expect(takeLock(file, {}, 5000, 3000, () => false)).toContain("อาจยังทำงาน");
      expect(takeLock(file, {}, 5000, 9000, () => true)).not.toBe("");
      expect(readFileSync(file, "utf8")).toBe(held);
      expect(takeLock(file, { task: "b.md" }, 5000, 9000, () => false)).toBe("");
      writeFileSync(file, "พัง");
      expect(takeLock(file, {}, 5000, 9000, () => false)).not.toBe("");
    });
    it("รู้ PID ตัวรับ: ยังทำอยู่ห้ามยึดแม้ตัวส่งปิด · ตายทั้งคู่ยึดได้ทันที", () => {
      takeLock(file, { task: "a.md" }, 1); noteChild(file, 777);
      const held = JSON.parse(readFileSync(file, "utf8"));
      expect(held).toMatchObject({ task: "a.md", child: 777, pid: process.pid });
      expect(takeLock(file, {}, 1, held.at + 10_000, (p: number) => p === 777)).not.toBe("");
      expect(takeLock(file, { task: "b.md" }, 5000, held.at + 10, () => false)).toBe("");
    });
    it("ไม่ปล่อยไฟล์จองของโปรเซสอื่น", () => {
      takeLock(file, {}, 1); writeFileSync(file, JSON.stringify({ pid: -5, at: 1 }));
      releaseLock(file);
      expect(existsSync(file)).toBe(true);
    });
  });
});
