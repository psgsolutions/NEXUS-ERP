import { describe, expect, it } from "vitest";
import { cleanNumberText, groupDigits, typeNumber, type NumberTypingOptions } from "@/lib/number-typing";

/** พิมพ์ทีละตัวเหมือนผู้ใช้ · | = เคอร์เซอร์ · < = ลบถอยหลัง */
const type = (start: string, keys: string, opts?: NumberTypingOptions) => {
  let caret = start.indexOf("|"), text = start.replace("|", "");
  for (const k of keys) {
    const next = k === "<" ? text.slice(0, Math.max(0, caret - 1)) + text.slice(caret) : text.slice(0, caret) + k + text.slice(caret);
    ({ text, caret } = typeNumber(next, k === "<" ? Math.max(0, caret - 1) : caret + 1, opts));
  }
  return text.slice(0, caret) + "|" + text.slice(caret);
};

describe("ช่องกรอกเงิน ใส่ , ระหว่างพิมพ์", () => {
  it("พิมพ์ไล่จากซ้าย", () => {
    expect(type("|", "1234567.89")).toBe("1,234,567.89|");
    expect(type("|", "1000")).toBe("1,000|");
    expect(type("|", "12.")).toBe("12.|");
    expect(type("|", "1234.567")).toBe("1,234.56|");
    expect(type("|", "1.2.3")).toBe("1.23|");
    expect(type("|", ".5")).toBe("0.5|");
    expect(type("|", "007")).toBe("7|");
    expect(type("|", "12ก,3")).toBe("123|");
    expect(type("|", "๑๒๓๔")).toBe("1,234|");
  });
  it("แทรกและลบกลางช่อง เคอร์เซอร์อยู่ที่เดิม", () => {
    expect(type("1|,234", "9")).toBe("19|,234");
    expect(type("12|,345", "9")).toBe("129|,345");
    expect(type("|234", "1")).toBe("1|,234");
    expect(type("1,234|", "<")).toBe("123|");
    expect(type("1,2|34", "<")).toBe("1|34");
    expect(type("1,|234", "<")).toBe("1|,234");
    expect(type("1,|234", "<<")).toBe("|234");
    expect(type("1,234|.50", "5")).toBe("12,345|.50");
    expect(type("5|", "<")).toBe("|");
  });
  it("วางข้อความที่มีหน่วยหรือสัญลักษณ์", () => {
    expect(typeNumber("฿1234567.5 บาท", null)).toEqual({ text: "1,234,567.5", value: "1234567.5", caret: 11 });
    expect(cleanNumberText(" 1,234.50 ")).toBe("1234.50");
  });
  it("จำนวนเต็ม ติดลบ และค่าว่าง", () => {
    expect(cleanNumberText("1,234.9", { decimals: 0 })).toBe("1234");
    expect(cleanNumberText("-1,234.5")).toBe("1234.5");
    expect(type("|", "-1234", { negative: true })).toBe("-1,234|");
    expect(cleanNumberText("12-3", { negative: true })).toBe("123");
    expect(typeNumber("", 0)).toEqual({ text: "", value: "", caret: 0 });
    expect(cleanNumberText(null)).toBe("");
  });
  it("แสดงค่าเดิมที่เป็นตัวเลขหรือข้อความ", () => {
    expect(groupDigits(1234567.5)).toBe("1,234,567.5");
    expect(groupDigits("-1234.00")).toBe("-1,234.00");
    expect(groupDigits(0)).toBe("0");
    expect(groupDigits(undefined)).toBe("");
    expect(groupDigits("ไม่ใช่ตัวเลข")).toBe("ไม่ใช่ตัวเลข");
  });
});
