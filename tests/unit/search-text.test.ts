import { describe, expect, it } from "vitest";
import { matchesSearch, searchMatcher, searchWords } from "@/lib/search-text";

describe("ค้นหาหลายคำ", () => {
  it("เว้นวรรค = ต้องเจอทุกคำ ไม่สนลำดับและช่อง", () => {
    const hit = searchMatcher("panduit สาย 305");
    expect(hit("สาย UTP Cat6 305 ม.", "PW-001", "PANDUIT")).toBe(true);
    expect(hit("สาย UTP Cat6 305 ม.", "PW-001", "Link")).toBe(false);
    expect(hit("หัว RJ45", "PW-002", "Panduit")).toBe(false);
  });
  it("ช่องว่างหัวท้าย ซ้ำ แท็บ และคำซ้ำ", () => {
    expect(searchWords("  Cat6\t  สาย  cat6 ")).toEqual(["cat6", "สาย"]);
    expect(matchesSearch("cat6 ", "สาย Cat6")).toBe(true);
  });
  it("ไม่พิมพ์อะไร = แสดงทุกแถว", () => {
    expect(matchesSearch("   ", "x")).toBe(true);
    expect(matchesSearch("", null)).toBe(true);
  });
  it("ช่องว่างเปล่า ตัวเลข และรายการย่อย", () => {
    expect(matchesSearch("null", null, undefined)).toBe(false);
    expect(matchesSearch("1500", 1500)).toBe(true);
    expect(matchesSearch("สมชาย INV", ["สมหญิง", "สมชาย"], "INV-001")).toBe(true);
  });
  it("ไม่สนช่องว่างและขีดในคำ", () => {
    expect(matchesSearch("cat6", "สาย CAT 6 UTP")).toBe(true);
    expect(matchesSearch("rj-45 ตัวเมีย", "หัว RJ45 ตัวเมีย")).toBe(true);
    expect(matchesSearch("-", "ไม่มีขีด")).toBe(false);
  });
  it("ไม่เจอคำที่เกิดจากสองช่องต่อกัน", () => {
    expect(matchesSearch("abcd", "ab", "cd")).toBe(false);
  });
});
