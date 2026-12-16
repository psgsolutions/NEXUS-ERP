import { describe, expect, it } from "vitest";
import { computeDocTotals } from "@/lib/doc-totals";
import { debitNoteRevenue, revenueAccountOf, splitRevenueByAccount } from "@/lib/revenue-accounts";
import { toSatang } from "@/lib/money";

const sumSatang = (rows: { amount: number }[]) => rows.reduce((s, r) => s + toSatang(r.amount), 0);

describe("revenueAccountOf", () => {
  it("แยกสินค้ากับงานบริการ/ค่าแรง", () => {
    expect(revenueAccountOf({ itemType: "PRODUCT" })).toBe("4111-00");
    expect(revenueAccountOf({ itemType: "SERVICE" })).toBe("4112-00");
    expect(revenueAccountOf({ itemType: "labor" })).toBe("4112-00");
    expect(revenueAccountOf({})).toBe("4111-00");
    expect(revenueAccountOf(null)).toBe("4111-00");
  });
});

describe("splitRevenueByAccount", () => {
  it("ใบที่มีแต่สินค้า ลงรายได้จากการขายทั้งก้อน", () => {
    const rows = splitRevenueByAccount([{ itemType: "PRODUCT", qty: 2, price: 500 }], 1000);
    expect(rows).toEqual([{ accountCode: "4111-00", accountName: "รายได้จากการขาย", amount: 1000 }]);
  });

  it("ใบที่มีแต่งานบริการ ลงรายได้จากการให้บริการทั้งก้อน", () => {
    const rows = splitRevenueByAccount([{ itemType: "SERVICE", qty: 1, price: 3500 }], 3500);
    expect(rows).toEqual([{ accountCode: "4112-00", accountName: "รายได้จากการให้บริการ", amount: 3500 }]);
  });

  it("ไม่มีรายการ ใช้รายได้จากการขาย (ใบสั่งขายรุ่นเก่า)", () => {
    expect(splitRevenueByAccount(undefined, 1234.56)).toEqual([{ accountCode: "4111-00", accountName: "รายได้จากการขาย", amount: 1234.56 }]);
  });

  it("ใบผสมแบบตัวอย่างใบเสนอราคา: ติดตั้ง 27 จุด + อุปกรณ์ + ค่าแรงติดตั้ง rack", () => {
    const lines = [
      { itemType: "SERVICE", qty: 27, price: 4200 },  // 113,400
      { itemType: "PRODUCT", qty: 27, price: 3000 },  //  81,000
      { itemType: "PRODUCT", qty: 2, price: 12000 },  //  24,000
      { itemType: "LABOR", qty: 1, price: 3500 },     //   3,500
      { itemType: "SERVICE", qty: 1, price: 3500 },   //   3,500
    ];
    const t = computeDocTotals(lines, "exclusive");
    const rows = splitRevenueByAccount(lines, t.subTotal);
    expect(rows).toEqual([
      { accountCode: "4111-00", accountName: "รายได้จากการขาย", amount: 105000 },
      { accountCode: "4112-00", accountName: "รายได้จากการให้บริการ", amount: 120400 },
    ]);
    expect(sumSatang(rows)).toBe(toSatang(t.subTotal));
  });

  it("ราคารวม VAT: แบ่งฐานก่อน VAT ตามสัดส่วน และรวมได้เท่าฐานพอดี", () => {
    const lines = [
      { itemType: "SERVICE", qty: 27, price: 4200 },
      { itemType: "PRODUCT", qty: 27, price: 3000 },
      { itemType: "PRODUCT", qty: 2, price: 12000 },
      { itemType: "LABOR", qty: 1, price: 3500 },
      { itemType: "SERVICE", qty: 1, price: 3500 },
    ];
    const t = computeDocTotals(lines, "inclusive");
    expect(t.subTotal).toBe(210654.21); // 225,400 รวม VAT 7%
    const rows = splitRevenueByAccount(lines, t.subTotal);
    expect(sumSatang(rows)).toBe(toSatang(210654.21));
    expect(rows.map((r) => r.accountCode)).toEqual(["4111-00", "4112-00"]);
    // 105,000 / 225,400 ของ 210,654.21 = 98,130.84 (ปัดสตางค์) ส่วนที่เหลือเป็นค่าบริการ
    expect(rows[0].amount).toBe(98130.84);
    expect(rows[1].amount).toBe(112523.37);
  });

  it("ส่วนลดรายบรรทัดและส่วนลดท้ายบิล ยังรวมได้เท่ายอดก่อน VAT", () => {
    const lines = [
      { itemType: "PRODUCT", qty: 3, price: 333.33, discountType: "PERCENT", discountValue: 10 },
      { itemType: "SERVICE", qty: 1, price: 100.01 },
      { itemType: "SERVICE", qty: 7, price: 0.03, discountType: "AMOUNT", discountValue: 0.05 },
    ];
    const t = computeDocTotals(lines, "exclusive", 0, 37.77);
    const rows = splitRevenueByAccount(lines, t.subTotal);
    expect(sumSatang(rows)).toBe(toSatang(t.subTotal));
    expect(rows.every((r) => r.amount > 0)).toBe(true);
  });

  it("ไม่นับบรรทัดตัวเลือก หัวข้อกลุ่ม และจำนวนศูนย์", () => {
    const lines = [
      { itemType: "GROUP_HEADER", name: "หมวด" },
      { itemType: "PRODUCT", qty: 1, price: 1000 },
      { itemType: "SERVICE", qty: 1, price: 5000, isOptional: true },
      { itemType: "SERVICE", qty: 0, price: 5000 },
    ];
    expect(splitRevenueByAccount(lines, 1000)).toEqual([{ accountCode: "4111-00", accountName: "รายได้จากการขาย", amount: 1000 }]);
  });

  it("เศษสตางค์ไม่ทำให้ยอดเพี้ยน (สุ่ม 500 ชุด)", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 500; i++) {
      const lines = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => ({
        itemType: rnd() < 0.5 ? "PRODUCT" : rnd() < 0.5 ? "SERVICE" : "LABOR",
        qty: 1 + Math.floor(rnd() * 20),
        price: Math.round(rnd() * 100000) / 100,
      }));
      const t = computeDocTotals(lines, rnd() < 0.5 ? "exclusive" : "inclusive", 0, Math.round(rnd() * 1000) / 100);
      const rows = splitRevenueByAccount(lines, t.subTotal);
      expect(sumSatang(rows)).toBe(toSatang(t.subTotal));
      expect(rows.every((r) => r.amount >= 0)).toBe(true);
    }
  });
});

describe("debitNoteRevenue", () => {
  const items = [{ itemType: "PRODUCT", qty: 1, price: 3000 }, { itemType: "SERVICE", qty: 1, price: 1000 }];
  const byCode = (rows: { accountCode: string; amount: number }[]) => Object.fromEntries(rows.map((r) => [r.accountCode, r.amount]));

  it("ระบุรายการ: ลงตามชนิดของรายการที่เพิ่ม ไม่ใช่ทั้งใบ", () => {
    expect(byCode(debitNoteRevenue([{ itemType: "SERVICE", amount: 500 }], items, 500))).toEqual({ "4112-00": 500 });
    expect(byCode(debitNoteRevenue([{ itemType: "PRODUCT", amount: 200 }, { itemType: "LABOR", amount: 300 }], items, 500))).toEqual({ "4111-00": 200, "4112-00": 300 });
  });

  it("ระบุยอดรวม: แบ่งตามสัดส่วนใบกำกับเดิม และรวมได้เท่ายอดพอดี", () => {
    expect(byCode(debitNoteRevenue([], items, 100))).toEqual({ "4111-00": 75, "4112-00": 25 });
    const odd = debitNoteRevenue(undefined, [{ itemType: "PRODUCT", qty: 2, price: 1 }, { itemType: "SERVICE", qty: 1, price: 1 }], 100.01);
    expect(sumSatang(odd)).toBe(toSatang(100.01));
  });

  it("ใบกำกับเดิมไม่มีรายการ: รายได้จากการขายเหมือนเดิม", () => {
    expect(byCode(debitNoteRevenue(null, undefined, 100))).toEqual({ "4111-00": 100 });
  });
});
