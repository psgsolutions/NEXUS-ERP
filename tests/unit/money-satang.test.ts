import { describe, expect, it } from "vitest";
import {
  baseFromVatSatang, divRound, percentOfSatang, prorateSatang, rateBp, roundBaht, splitVatInclusive,
  splitVatInclusiveSatang, toSatang, vatOf, whtOf,
} from "@/lib/money";
import { computeDocTotals } from "@/lib/doc-totals";
import { computePP30 } from "@/lib/tax-calc";
import { cndnAmounts } from "@/lib/cndn";
import { quotationTotals } from "@/lib/project-quotation";

describe("money: บาท ↔ สตางค์ไม่เพี้ยน", () => {
  it("แปลงบาทเป็นสตางค์ ปัดครึ่งขึ้น แม้ทศนิยมลอยตัวคลาด", () => {
    expect(toSatang(1.005)).toBe(101); // Math.round(1.005 * 100) = 100 (ผิด)
    expect(toSatang(1.255)).toBe(126);
    expect(toSatang(0.1 + 0.2)).toBe(30);
    expect(toSatang("1,234.56")).toBe(123456);
    expect(toSatang(-2.345)).toBe(-235); // ปัดออกจากศูนย์
    expect(toSatang(undefined)).toBe(0);
    expect(toSatang("abc")).toBe(0);
    expect(toSatang(-0.001)).toBe(0);
    expect(Object.is(toSatang(-0.001), -0)).toBe(false);
  });

  it("roundBaht แทน Math.round(n*100)/100 ได้ และแก้กรณีที่เดิมปัดผิด", () => {
    expect(roundBaht(1.005)).toBe(1.01);
    expect(roundBaht(8.575)).toBe(8.58);
    expect(roundBaht(123.454)).toBe(123.45);
    expect(roundBaht(100)).toBe(100);
  });

  it("divRound ปัดครึ่งออกจากศูนย์ และไม่ล้นกับยอดใหญ่", () => {
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(-5, 2)).toBe(-3);
    expect(divRound(4, 3)).toBe(1);
    expect(divRound(1, 0)).toBe(0);
    // 99,999,999.99 บาท × 7% = 6,999,999.9993 → 7,000,000.00
    expect(percentOfSatang(9_999_999_999, 7)).toBe(700_000_000);
  });

  it("อัตรา % เป็น basis point", () => {
    expect(rateBp(7)).toBe(700);
    expect(rateBp(1.5)).toBe(150);
    expect(rateBp(0)).toBe(0);
    expect(rateBp(-3)).toBe(0);
  });
});

describe("VAT / หัก ณ ที่จ่าย เป็นสตางค์", () => {
  it("VAT 7% แยกภาษี", () => {
    expect(vatOf(1000)).toBe(70);
    expect(vatOf(18648.5)).toBe(1305.4); // 1,305.395 → 1,305.40
    expect(vatOf(44504.5)).toBe(3115.32); // 3,115.315 → เดิม float ได้ 3,115.31
    expect(vatOf(0.07)).toBe(0); // 0.0049
    expect(vatOf(0.08)).toBe(0.01); // 0.0056
  });

  it("แยก VAT จากยอดรวม: ก่อน VAT + VAT = ยอดรวมพอดีทุกยอด", () => {
    expect(splitVatInclusive(1070)).toEqual({ subTotal: 1000, vatAmount: 70 });
    expect(splitVatInclusive(100)).toEqual({ subTotal: 93.46, vatAmount: 6.54 });
    for (let s = 1; s <= 20000; s += 7) {
      const { base, vat } = splitVatInclusiveSatang(s);
      expect(base + vat).toBe(s);
      expect(Math.abs(base * 107 - s * 100)).toBeLessThanOrEqual(54); // ปัดถูกครึ่งสตางค์
    }
  });

  it("หัก ณ ที่จ่ายปัดครึ่งขึ้น (เดิม 18,648.50 × 3% ได้ 559.45)", () => {
    expect(whtOf(18648.5, 3)).toBe(559.46);
    expect(whtOf(10000, 3)).toBe(300);
    expect(whtOf(12345.67, 1.5)).toBe(185.19); // 185.18505
    expect(whtOf(5000, 0)).toBe(0);
  });

  it("แบ่งตามสัดส่วนปัดครั้งเดียว", () => {
    // รับชำระ 5,350 จากใบ 10,700 (ก่อน VAT 10,000) → ฐาน 5,000
    expect(prorateSatang(535000, 1000000, 1070000)).toBe(500000);
    expect(prorateSatang(100, 1, 3)).toBe(33);
    expect(prorateSatang(100, 1, 0)).toBe(0);
  });

  it("ฐานภาษีจากยอด VAT", () => {
    expect(baseFromVatSatang(7000)).toBe(100000);
    expect(baseFromVatSatang(-7000)).toBe(-100000);
    expect(baseFromVatSatang(1)).toBe(14); // 0.142857
  });
});

describe("computeDocTotals: ยอดตรงเดิมในกรณีปกติ และสอดคล้องกันเสมอ", () => {
  it("ค่าที่รู้แน่ชัด", () => {
    const t = computeDocTotals([{ qty: 3, price: 1234.5 }, { qty: 2, price: 99.99, discountType: "PERCENT", discountValue: 10 }], "exclusive", 3);
    // 3,703.50 + 179.982 = 3,883.482 → 3,883.48
    expect(t.subTotal).toBe(3883.48);
    expect(t.vatAmount).toBe(271.84);
    expect(t.grandTotal).toBe(4155.32);
    expect(t.whtAmount).toBe(116.5);
    expect(t.netPayable).toBe(4038.82);
  });

  it("ครึ่งสตางค์ปัดขึ้น (เดิม float ปัดลง)", () => {
    const t = computeDocTotals([{ qty: 13, price: 1510, discountType: "PERCENT", discountValue: 5, whtRate: 3 }], "exclusive", "lines");
    expect(t.subTotal).toBe(18648.5);
    expect(t.whtAmount).toBe(559.46);
    expect(t.netPayable).toBe(19394.44);
  });

  it("ยอดรวม = ก่อน VAT + VAT และ ยอดสุทธิ = ยอดรวม − หัก ณ ที่จ่าย ตามตัวเลขที่พิมพ์ (สุ่ม 5,000 ใบ)", () => {
    let seed = 20261129;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const s = (n: number) => Math.round(n * 100);
    for (let k = 0; k < 5000; k++) {
      const lines = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => ({
        qty: 1 + Math.floor(rnd() * 20), price: Math.round(rnd() * 500000) / 100,
        discountType: rnd() < 0.5 ? "AMOUNT" : "PERCENT", discountValue: rnd() < 0.5 ? 0 : Math.round(rnd() * 2000) / 100,
        whtRate: [0, 1, 3, 5][Math.floor(rnd() * 4)],
      }));
      const mode = (["exclusive", "inclusive", "none"] as const)[k % 3];
      const t = computeDocTotals(lines, mode, k % 2 ? "lines" : 3, rnd() < 0.5 ? 0 : Math.round(rnd() * 50000) / 100);
      expect(s(t.grandTotal)).toBe(s(t.subTotal) + s(t.vatAmount));
      expect(s(t.netPayable)).toBe(s(t.grandTotal) - s(t.whtAmount));
      if (mode === "exclusive") expect(s(t.vatAmount)).toBe(divRound(s(t.subTotal) * 7, 100));
      if (mode === "none") expect(t.vatAmount).toBe(0);
      for (const v of Object.values(t)) expect(Math.abs(v * 100 - Math.round(v * 100))).toBeLessThan(1e-6);
    }
  });
});

describe("ภ.พ.30 / ใบลดหนี้ / ใบเสนอราคา ใช้สตางค์", () => {
  it("รวมภาษีขายหลายร้อยรายการไม่สะสมเศษ", () => {
    const journals = Array.from({ length: 300 }, () => ({ date: "2026-11-15", items: [{ accountCode: "213100", credit: 0.1 }, { accountCode: "115100", debit: 0.2 }] }));
    const r = computePP30("A", "2026-11", journals, []);
    expect(r.outputVat).toBe(30);
    expect(r.inputVat).toBe(60);
    expect(r.netVatPayable).toBe(-30);
    expect(r.journalCount).toBe(300);
  });

  it("ภ.พ.30 ฐานภาษีจาก VAT", () => {
    const r = computePP30("A", "2026-11", [{ date: "2026-11-01", items: [{ accountCode: "213100", credit: 700 }, { accountCode: "213100", debit: 70 }] }], []);
    expect(r.outputVat).toBe(630);
    expect(r.salesBase).toBe(9000);
  });

  it("ใบลดหนี้: VAT 7% ของผลต่าง", () => {
    expect(cndnAmounts(1000, { vatAmount: 70 })).toEqual({ amount: 1000, vatAmount: 70, totalAmount: 1070, vatRate: 7 });
    expect(cndnAmounts(44504.5, { vatAmount: 1 })).toEqual({ amount: 44504.5, vatAmount: 3115.32, totalAmount: 47619.82, vatRate: 7 });
    expect(cndnAmounts(500, { vatAmount: 0 }).vatAmount).toBe(0);
  });

  it("ใบเสนอราคา: VAT และหัก ณ ที่จ่ายตรงเดิม", () => {
    const t = quotationTotals([{ lineTotal: 5000, whtRate: 3 }, { lineTotal: 2000, whtRate: 0 }], "EXCLUSIVE", 500);
    expect(t).toMatchObject({ subTotal: 6500, vatAmount: 455, grandTotal: 6955, whtAmount: 139.29, netPayable: 6815.71 });
    const inc = quotationTotals([{ lineTotal: 1070, whtRate: 3 }], "INCLUSIVE");
    expect(inc).toMatchObject({ vatAmount: 70, grandTotal: 1070, whtAmount: 30, netPayable: 1040 });
  });
});
