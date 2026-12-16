import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { lineTotal } from "@/lib/line-amounts";

const { findIn } = createRequire(import.meta.url)("../../scripts/check-screen-math.js") as { findIn: (t: string) => { line: number; label: string }[] };

describe("ตัวตรวจหน้าจอคิดเงินเอง (กฎข้อ 14)", () => {
  it.each([
    "const t = Math.round(a * b * 100) / 100;",
    "const t = rows.reduce((s, r) => s + r.totalAmount, 0);",
    "const t = rows.reduce((s, r) => s + (Number(r.balance) || 0), 0);",
    "const t = item.qty * item.price;",
    "const t = (Number(e.qty) || 0) * (Number(e.price) || 0);",
    "const vat = sub * vatRate / 100;",
    "const base = total / (100 + rate);",
    "await updateDoc(doc(db, p), { x: 1 });",
    "await setDoc(doc(db, p), { x: 1 });",
  ])("จับได้: %s", (code) => expect(findIn(code).length).toBeGreaterThan(0));
  it.each([
    "// const t = item.qty * item.price;",
    "const t = sumBaht(rows.map((r) => r.totalAmount));",
    "const n = rows.reduce((s, r) => s + r.points, 0);",
    "onClick={() => setDoc(true)}",
    "const pct = Math.round((done / all) * 100);",
    "const w = Math.round(img.width * scale);",
  ])("ไม่จับ: %s", (code) => expect(findIn(code)).toEqual([]));
  it("จำนวน × ราคา ปัดสตางค์ ค่าว่างเป็น 0", () => {
    expect(lineTotal(3, 1.115)).toBe(3.35);
    expect(lineTotal("2", "10.5")).toBe(21);
    expect(lineTotal(undefined, 10)).toBe(0);
  });
});
