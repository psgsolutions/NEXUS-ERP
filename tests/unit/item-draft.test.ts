import { describe, expect, it } from "vitest";
import { cleanNumberText, hasLineContent, parseNumberText, resolveNumberBlur } from "../../src/lib/item-draft";

describe("hasLineContent", () => {
  it("แถวว่างหรือมีแต่จำนวน/ราคา ยังไม่เข้าเอกสาร", () => {
    expect(hasLineContent({ productId: null, name: "", sku: "" })).toBe(false);
    expect(hasLineContent({ name: "   " })).toBe(false);
    expect(hasLineContent({ name: "", qty: 5, price: 100 } as any)).toBe(false);
  });
  it("มีสินค้า ชื่อ หรือรหัส ถือว่าเป็นรายการจริง", () => {
    expect(hasLineContent({ productId: "p1" })).toBe(true);
    expect(hasLineContent({ name: "ค่าติดตั้ง" })).toBe(true);
    expect(hasLineContent({ sku: "PRD-001" })).toBe(true);
  });
});

describe("ช่องตัวเลข", () => {
  it("ตัดคอมมา เครื่องหมายลบ และจุดเกิน", () => {
    expect(cleanNumberText("1,234.50")).toBe("1234.50");
    expect(cleanNumberText("-5")).toBe("5");
    expect(cleanNumberText("1.2.3")).toBe("1.23");
  });
  it("ลบจนว่างได้ โดยไม่ถูกแทนด้วยค่าต่ำสุด", () => {
    expect(cleanNumberText("")).toBe("");
    expect(parseNumberText("", 1)).toBeNull();
    expect(parseNumberText(".")).toBeNull();
  });
  it("ต่ำกว่าค่าต่ำสุดยังไม่ส่งค่า", () => {
    expect(parseNumberText("0", 1)).toBeNull();
    expect(parseNumberText("0")).toBe(0);
    expect(parseNumberText("12.5", 1)).toBe(12.5);
  });
});

describe("ออกจากช่องตัวเลข (resolveNumberBlur)", () => {
  it("ช่องที่ว่างได้: ผ่านช่องที่ว่างอยู่ยังว่าง ไม่กลายเป็น 0", () => {
    expect(resolveNumberBlur("", { original: null, nullable: true })).toEqual({ action: "set", value: null });
  });
  it("ช่องที่ว่างได้: ลบค่าเดิมจนว่างแล้วออก = ว่าง", () => {
    expect(resolveNumberBlur("", { original: 14, nullable: true })).toEqual({ action: "set", value: null });
  });
  it("ช่องที่ว่างได้: ต่ำกว่าค่าต่ำสุดคืนค่าเดิม หรือว่างถ้าเดิมว่าง", () => {
    expect(resolveNumberBlur("0", { original: 3, min: 1, nullable: true })).toEqual({ action: "revert", value: 3 });
    expect(resolveNumberBlur("0", { original: null, min: 1, nullable: true })).toEqual({ action: "set", value: null });
  });
  it("ช่องปกติ: ว่างหรือต่ำกว่าค่าต่ำสุด คืนค่าเดิม", () => {
    expect(resolveNumberBlur("", { original: 5, min: 1 })).toEqual({ action: "revert", value: 5 });
    expect(resolveNumberBlur("", { original: null })).toEqual({ action: "revert", value: 0 });
  });
  it("เกินค่าสูงสุดตัดลง ค่าปกติไม่ต้องส่งซ้ำ", () => {
    expect(resolveNumberBlur("150", { original: 0, max: 100 })).toEqual({ action: "set", value: 100 });
    expect(resolveNumberBlur("12.5", { original: 0, max: 100 })).toEqual({ action: "keep" });
  });
});
