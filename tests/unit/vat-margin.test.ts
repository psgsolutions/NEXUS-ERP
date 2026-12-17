import { describe, expect, it } from "vitest";
import { netUnitPrice } from "@/lib/bom-quote";
import { exVat, vatIncludedRate } from "@/lib/vat-markup";

describe("กำไรและ markup คิดจากราคาก่อน VAT", () => {
  it("ใบราคารวม VAT ทั้งสองแบบถอด VAT ก่อน ใบแยก VAT ใช้ราคาตามที่กรอก", () => {
    expect(vatIncludedRate("INCLUSIVE", 7)).toBe(7);
    expect(vatIncludedRate("INCLUSIVE_AUTO", 7)).toBe(7);
    expect(vatIncludedRate("EXCLUSIVE", 7)).toBe(0);
    expect(vatIncludedRate("NON_VAT", 7)).toBe(0);
    expect(exVat(107, 7)).toBe(100);
    expect(exVat(107, 0)).toBe(107);
  });

  it("ราคาต่อหน่วยใน BOM: หักส่วนลดแล้วจึงถอด VAT", () => {
    expect(netUnitPrice({ price: 107, qty: 2 }, 7)).toBe(100);
    expect(netUnitPrice({ price: 214, qty: 1, discountType: "PERCENT", discountValue: 50 }, 7)).toBe(100);
    expect(netUnitPrice({ price: 100, qty: 1 })).toBe(100);
  });

  it("ส่วนลดบรรทัดที่ไม่ระบุประเภทถือเป็น % (กติกาเดียวกับใบเสนอราคา)", () => {
    expect(netUnitPrice({ price: 200, qty: 2, discountValue: 10 })).toBe(180);
    expect(netUnitPrice({ price: 200, qty: 2, discountType: "amount", discountValue: 40 })).toBe(180);
    // ส่วนลดเกินยอดบรรทัดไม่ทำให้ราคาติดลบ
    expect(netUnitPrice({ price: 100, qty: 1, discountType: "AMOUNT", discountValue: 500 })).toBe(0);
  });
});
