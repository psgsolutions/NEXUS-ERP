import { describe, expect, it } from "vitest";
import { priceWithVatRoundedUp, repriceForTaxType } from "@/lib/vat-markup";
import { quoteLimitAmount, quotationTotals, normalizeLines } from "@/lib/quotation.server";

describe("ราคารวม VAT แบบบวกเพิ่ม", () => {
  it("ไม่เกินไป 1 บาทเพราะเศษลอยตัว", () => {
    expect(priceWithVatRoundedUp(100, 7)).toBe(107);
    expect(priceWithVatRoundedUp(200, 7)).toBe(214);
    expect(priceWithVatRoundedUp(100.5, 7)).toBe(108); // 107.535 ปัดขึ้น
    expect(priceWithVatRoundedUp(100.01, 7)).toBe(108); // 107.0107 ปัดขึ้น
    expect(priceWithVatRoundedUp(100, 10)).toBe(110);
    expect(priceWithVatRoundedUp(0, 7)).toBe(0);
  });

  it("ทุกราคาจำนวนเต็มร้อยบาทถึง 100,000 ได้ผลตรงพอดี", () => {
    for (let p = 100; p <= 100000; p += 100) expect(priceWithVatRoundedUp(p, 7)).toBe((p / 100) * 107);
  });

  it("สลับเข้าออกได้ราคาเดิมทุกสตางค์ แม้ทำซ้ำ", () => {
    const start = [{ id: "a", price: 100.5 }, { id: "b", price: 99 }, { id: "c", price: 0.5 }, { id: "h", price: 0 }];
    let lines: any[] = start;
    for (let i = 0; i < 3; i++) {
      lines = repriceForTaxType(lines, "EXCLUSIVE", "INCLUSIVE_AUTO", 7);
      lines = repriceForTaxType(lines, "INCLUSIVE_AUTO", "EXCLUSIVE", 7);
    }
    expect(lines).toEqual(start);
  });

  it("แก้ราคาระหว่างอยู่ในโหมดบวกเพิ่ม หรือใบที่โหลดมา → ถอด VAT เป็นสตางค์ ไม่ปัดเป็นบาทเต็ม", () => {
    const [marked] = repriceForTaxType([{ price: 100 }], "EXCLUSIVE", "INCLUSIVE_AUTO", 7);
    const [edited] = repriceForTaxType([{ ...marked, price: 200 }], "INCLUSIVE_AUTO", "EXCLUSIVE", 7);
    expect(edited).toEqual({ price: 186.92 });
    expect(repriceForTaxType([{ price: 108 }], "INCLUSIVE_AUTO", "INCLUSIVE", 7)).toEqual([{ price: 100.93 }]);
  });

  it("สลับระหว่างโหมดอื่นไม่เปลี่ยนราคา", () => {
    const lines = [{ price: 123.45 }];
    expect(repriceForTaxType(lines, "EXCLUSIVE", "INCLUSIVE", 7)).toBe(lines);
    expect(repriceForTaxType(lines, "INCLUSIVE_AUTO", "INCLUSIVE_AUTO", 7)).toBe(lines);
  });
});

describe("ยอดใบเสนอราคาใช้อัตรา VAT ของบริษัท", () => {
  const lines = normalizeLines([{ productName: "งาน", qty: 1, unitPrice: 1000 }]);
  it("ค่าเริ่มต้น 7% และส่งอัตราอื่นได้", () => {
    expect(quotationTotals({ taxType: "EXCLUSIVE" }, lines)).toMatchObject({ vatAmount: 70, grandTotal: 1070 });
    expect(quotationTotals({ taxType: "EXCLUSIVE" }, lines, 10)).toMatchObject({ vatAmount: 100, grandTotal: 1100 });
    expect(quoteLimitAmount({ taxType: "EXCLUSIVE" }, lines)).toBe(1070);
    expect(quoteLimitAmount({ taxType: "EXCLUSIVE" }, lines, 10)).toBe(1100);
    expect(quoteLimitAmount({ taxType: "INCLUSIVE" }, lines, 10)).toBe(1000);
  });
});
