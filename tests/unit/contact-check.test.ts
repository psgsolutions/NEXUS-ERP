import { describe, expect, it } from "vitest";
import { emailProblem, phoneProblem } from "@/lib/contact-check";
import { withChecklistDone } from "@/lib/jobs";

describe("ช่องติดต่อ", () => {
  it.each(["", "  ", "081-234-5678", "๐๘๑ ๒๓๔ ๕๖๗๘", "02-123-4567", "02-123-4567 ต่อ 12", "02 123 4567 ext. 101-105", "02-123-4567-9", "053-123456, 0891234567", "02-123-4567 / 081-234-5678", "+66 81 234 5678", "+66 (0)2 123 4567", "+65 6123 4567", "1800-123-456", "1669"])("เบอร์ใช้ได้: %s", (v) => expect(phoneProblem(v)).toBe(""));
  it.each(["081-234-567", "081-234-56789", "02-123-456", "12345", "0812345678 คุณเอ", "abc"])("เบอร์ผิด: %s", (v) => expect(phoneProblem(v)).not.toBe(""));
  it("อีเมล", () => {
    expect(["", "a@b.co", "name.x@company.co.th"].map(emailProblem)).toEqual(["", "", ""]);
    expect(["a@b", "a b@c.com", "a@b.com,c@d.com", "@x.com"].every((v) => emailProblem(v) !== "")).toBe(true);
  });
});

describe("withChecklistDone", () => {
  it("เปลี่ยนเฉพาะข้อของงานนั้น ไม่แก้ของเดิม · ข้อที่ไม่มีไม่เปลี่ยนอะไร", () => {
    const jobs = [{ jobNo: "J1", checklist: [{ text: "ก", done: false }, { text: "ข", done: false }] }, { jobNo: "J2", checklist: [{ text: "ก", done: false }] }];
    const next = withChecklistDone(jobs, "J1", 1, true);
    expect(next[0].checklist.map((c) => c.done)).toEqual([false, true]);
    expect(next[1]).toBe(jobs[1]);
    expect(jobs[0].checklist[1].done).toBe(false);
    expect(withChecklistDone(jobs, "J1", 9, true)[0]).toBe(jobs[0]);
  });
});
