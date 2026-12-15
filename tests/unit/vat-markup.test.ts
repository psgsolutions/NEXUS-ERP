import { describe, expect, it } from "vitest";
import { convertAmountForTaxType, isAutoPriceApplied, priceWithVatRoundedUp, repriceForTaxType, vatIncludedRate, withAutoPrice } from "@/lib/vat-markup";
import { splitVatInclusive } from "@/lib/money";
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
  });

  it("ไม่รวม VAT ↔ ไม่มี VAT และโหมดเดิม ไม่เปลี่ยนราคา", () => {
    const lines = [{ price: 123.45, discountType: "AMOUNT", discountValue: 10 }];
    expect(repriceForTaxType(lines, "EXCLUSIVE", "NON_VAT", 7)).toBe(lines);
    expect(repriceForTaxType(lines, "INCLUSIVE_AUTO", "INCLUSIVE_AUTO", 7)).toBe(lines);
  });
});

describe("เปลี่ยนรูปแบบภาษี: ยอดก่อน VAT คงเดิม", () => {
  it("ไม่รวม VAT → รวม VAT: บวก VAT ให้ราคาและส่วนลดแบบจำนวนเงิน · ส่วนลด % คงเดิม", () => {
    const [a, b] = repriceForTaxType([
      { price: 100, discountType: "AMOUNT", discountValue: 10 },
      { price: 50, discountType: "PERCENT", discountValue: 5 },
    ], "EXCLUSIVE", "INCLUSIVE", 7);
    expect(a).toEqual({ price: 107, discountType: "AMOUNT", discountValue: 10.7 });
    expect(b).toEqual({ price: 53.5, discountType: "PERCENT", discountValue: 5 });
  });

  it("รวม VAT ปกติ → บวกเพิ่ม: ไม่บวก VAT ซ้ำ", () => {
    expect(repriceForTaxType([{ price: 107 }], "INCLUSIVE", "INCLUSIVE_AUTO", 7)).toEqual([{ price: 107, vatMarkup: { before: 100, after: 107 } }]);
    expect(repriceForTaxType([{ price: 107.5 }], "INCLUSIVE", "INCLUSIVE_AUTO", 7)[0].price).toBe(108); // ก่อน VAT 100.47 → ปัดขึ้น
  });

  it("บวกเพิ่ม → รวม VAT ปกติ: ราคายังรวม VAT (ไม่ถอด VAT ออก)", () => {
    const [marked] = repriceForTaxType([{ price: 100 }], "EXCLUSIVE", "INCLUSIVE_AUTO", 7);
    expect(repriceForTaxType([marked], "INCLUSIVE_AUTO", "INCLUSIVE", 7)).toEqual([{ price: 107 }]);
    expect(repriceForTaxType([{ price: 108 }], "INCLUSIVE_AUTO", "INCLUSIVE", 7)).toEqual([{ price: 108 }]);
  });

  it("บวกเพิ่ม: ส่วนลดแบบจำนวนเงินถูกแปลงด้วย (เดิมไม่แปลง)", () => {
    const [line] = repriceForTaxType([{ price: 100, discountType: "AMOUNT", discountValue: 10 }], "EXCLUSIVE", "INCLUSIVE_AUTO", 7);
    expect(line.discountValue).toBe(10.7);
    expect(repriceForTaxType([line], "INCLUSIVE_AUTO", "EXCLUSIVE", 7)[0]).toEqual({ price: 100, discountType: "AMOUNT", discountValue: 10 });
  });

  it("วนเปลี่ยนทุกโหมดแล้วกลับมาได้ราคาและส่วนลดเดิมตรงทุกสตางค์", () => {
    const start = [
      { price: 99.99, discountType: "AMOUNT", discountValue: 3.33 },
      { price: 1234.56, discountType: "AMOUNT", discountValue: 0.01 },
      { price: 0.5, discountType: "PERCENT", discountValue: 12.5 },
    ];
    const path = ["INCLUSIVE", "INCLUSIVE_AUTO", "NON_VAT", "INCLUSIVE_AUTO", "INCLUSIVE", "EXCLUSIVE"];
    let lines = start, from = "EXCLUSIVE";
    for (const to of path) { lines = repriceForTaxType(lines, from, to, 7); from = to; }
    expect(lines).toEqual(start);
  });

  it("ส่วนลดท้ายบิลแบบจำนวนเงิน", () => {
    expect(convertAmountForTaxType(1000, "EXCLUSIVE", "INCLUSIVE", 7)).toBe(1070);
    expect(convertAmountForTaxType(1070, "INCLUSIVE_AUTO", "EXCLUSIVE", 7)).toBe(1000);
    expect(convertAmountForTaxType(1070, "INCLUSIVE", "INCLUSIVE_AUTO", 7)).toBe(1070);
    expect(convertAmountForTaxType(500, "EXCLUSIVE", "NON_VAT", 7)).toBe(500);
    expect(convertAmountForTaxType(0, "EXCLUSIVE", "INCLUSIVE", 7)).toBe(0);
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

describe("withAutoPrice", () => {
  it("โหมดบวกเพิ่ม: ราคาที่ระบบใส่ให้ถูกบวก VAT และจำราคาเดิมไว้", () => {
    expect(withAutoPrice({ price: 99.5, name: "ก" }, 7)).toEqual({ price: 107, name: "ก", vatMarkup: { before: 99.5, after: 107 } });
  });

  it("ออกจากโหมดแล้วได้ราคาเดิมของสินค้าที่เลือกระหว่างอยู่ในโหมด", () => {
    const line = withAutoPrice({ price: 99.5 }, 7);
    expect(repriceForTaxType([line], "INCLUSIVE_AUTO", "EXCLUSIVE", 7)[0].price).toBe(99.5);
  });

  it("โหมดรวม VAT: บวก VAT ตรงสตางค์ และสลับโหมดแล้วได้ราคาเดิม", () => {
    expect(withAutoPrice({ price: 100, name: "ก" }, undefined, 7)).toEqual({ price: 107, name: "ก" });
    expect(withAutoPrice({ price: 99.5 }, undefined, 7)).toEqual({ price: 106.47 });
    expect(withAutoPrice({ price: 100 }, undefined, 10).price).toBe(110);
    expect(withAutoPrice({ price: 0 }, undefined, 7)).toEqual({ price: 0 });
    for (const price of [0.01, 1, 99.5, 99.99, 1234.56]) {
      expect(repriceForTaxType([withAutoPrice({ price }, undefined, 7)], "INCLUSIVE", "EXCLUSIVE", 7)[0].price).toBe(price);
    }
  });

  it("ราคาแนะนำที่เลือกอยู่: เทียบถูกทุกโหมด VAT รวมโหมดที่ปัดขึ้นเป็นบาทเต็ม", () => {
    expect(isAutoPriceApplied(107, 99.5, 7, 7)).toBe(true);
    expect(isAutoPriceApplied(106.47, 99.5, undefined, 7)).toBe(true);
    expect(isAutoPriceApplied(99.5, 99.5, undefined, 0)).toBe(true);
    expect(isAutoPriceApplied(99.5, 99.5, undefined, 7)).toBe(false);
    expect(isAutoPriceApplied(108, 99.5, 7, 7)).toBe(false);
  });

  it("ใบสั่งขาย (exclusive / inclusive / none): ยอดก่อน VAT คงเดิมทุกแบบ", () => {
    const start = [{ price: 99.99, discountType: "AMOUNT", discountValue: 3.33 }];
    const inclusive = repriceForTaxType(start, "EXCLUSIVE", "INCLUSIVE", 7);
    expect(inclusive).toEqual([{ price: 106.99, discountType: "AMOUNT", discountValue: 3.56 }]);
    expect(repriceForTaxType(inclusive, "INCLUSIVE", "NONE", 7)).toEqual(start);
    expect(repriceForTaxType(start, "NONE", "EXCLUSIVE", 7)).toEqual(start);
    expect([vatIncludedRate("inclusive", 7), vatIncludedRate("exclusive", 7), vatIncludedRate("none", 7)]).toEqual([7, 0, 0]);
  });

  it("โหมดรวม VAT ต่อชิ้น: ปัดขึ้นเป็นบาทเต็มเหมือนเดิมแม้ส่งอัตราที่รวมอยู่มาด้วย", () => {
    expect(withAutoPrice({ price: 99.5 }, 7, 7)).toEqual({ price: 107, vatMarkup: { before: 99.5, after: 107 } });
  });

  it("โหมดอื่น หรือยังไม่มีราคา ไม่เปลี่ยนอะไร", () => {
    expect(withAutoPrice({ price: 99.5 }, undefined)).toEqual({ price: 99.5 });
    expect(withAutoPrice({ price: 0 }, 7)).toEqual({ price: 0 });
  });

  it("ยอดก่อน VAT ที่ถอดออกมาไม่น้อยกว่าราคาขายเดิม", () => {
    for (const price of [0.01, 1, 99.5, 100, 1234.56]) {
      for (const qty of [1, 3, 1000]) {
        const total = withAutoPrice({ price }, 7).price! * qty;
        expect(splitVatInclusive(total, 7).subTotal).toBeGreaterThanOrEqual(Math.round(price * qty * 100) / 100);
      }
    }
  });
});
