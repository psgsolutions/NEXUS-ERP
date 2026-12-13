import { describe, expect, it } from "vitest";
import { currentDoc, loadingDoc, type HeldDoc } from "@/lib/realtime-document";

const held: HeldDoc<{ id: string }> = { path: "companies/a", data: { id: "a" }, loading: false, error: null };

describe("สถานะเอกสารเดียวในรอบ render ปัจจุบัน", () => {
  it("path เดิมใช้ค่าที่ถืออยู่", () => {
    expect(currentDoc(held, "companies/a")).toBe(held);
  });
  it("สลับบริษัท = กำลังโหลด และไม่เห็นเอกสารของบริษัทเดิม", () => {
    expect(currentDoc(held, "companies/b")).toEqual({ path: "companies/b", data: null, loading: true, error: null });
  });
  it("เพิ่งรู้ path = กำลังโหลดทันทีในรอบนั้น (เดิมหลุดเป็นโหลดเสร็จแต่ไม่พบเอกสารหนึ่งรอบ)", () => {
    expect(loadingDoc(null).loading).toBe(false);
    expect(currentDoc(loadingDoc(null), "companies/a").loading).toBe(true);
  });
  it("ไม่มี path แล้ว = ไม่รอโหลด และไม่มีเอกสารเดิมค้าง", () => {
    expect(currentDoc(held, null)).toEqual({ path: null, data: null, loading: false, error: null });
  });
});
