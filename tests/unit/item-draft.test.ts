import { describe, expect, it } from "vitest";
import { cleanNumberText, hasLineContent, parseNumberText } from "../../src/lib/item-draft";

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
