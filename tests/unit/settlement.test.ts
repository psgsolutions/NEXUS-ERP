import { describe, expect, it } from "vitest";
import { defaultExpenseWhtRate, settlementLine } from "@/lib/settlement";
import { isPayoutOrder, payoutLinesOf, payoutOrderNo, payoutSummary } from "@/lib/subcontract-payout";

describe("settlementLine", () => {
  it("จ่ายเต็ม: หัก ณ ที่จ่ายคิดจากยอดก่อน VAT", () => {
    expect(settlementLine({ total: 1070, subTotal: 1000, amount: 1070, whtRate: 3 })).toEqual({ preVat: 1000, vat: 70, whtAmount: 30, net: 1040 });
  });
  it("จ่ายบางส่วน: แบ่งตามสัดส่วน และก่อน VAT + VAT เท่ายอดจ่ายพอดี", () => {
    expect(settlementLine({ total: 1070, subTotal: 1000, amount: 535, whtRate: 3 })).toEqual({ preVat: 500, vat: 35, whtAmount: 15, net: 520 });
    const odd = settlementLine({ total: 1070, subTotal: 1000, amount: 333.33, whtRate: 3 });
    expect(Math.round((odd.preVat + odd.vat) * 100)).toBe(33333);
  });
  it("มี 50 ทวิ แล้ว: ใช้ยอดตามหนังสือ ไม่คิดจากอัตรา", () => {
    expect(settlementLine({ total: 1070, subTotal: 1000, amount: 535, whtRate: 0, certWhtAmount: 50 }).whtAmount).toBe(25);
    expect(settlementLine({ total: 1070, subTotal: 1000, amount: 1070, whtRate: 3, certWhtAmount: 0 }).whtAmount).toBe(0);
  });
});

describe("defaultExpenseWhtRate", () => {
  const rates = [0, 1, 2, 3, 5];
  it("ค่าแรงช่างเริ่มที่ 3% · ใบสั่งซื้อใช้อัตราที่ตรงกับยอดหัก · นอกนั้น 0", () => {
    expect(defaultExpenseWhtRate({ defaultWhtRate: 3 }, rates)).toBe(3);
    expect(defaultExpenseWhtRate({ whtAmount: 30, subTotal: 1000 }, rates)).toBe(3);
    expect(defaultExpenseWhtRate({ whtAmount: 12.34, subTotal: 1000 }, rates)).toBe(0);
    expect(defaultExpenseWhtRate({ subTotal: 1000 }, rates)).toBe(0);
    expect(defaultExpenseWhtRate({ defaultWhtRate: 3 }, [0, 1])).toBe(0);
  });
});

describe("ตั้งเบิกค่าแรงช่าง", () => {
  const so = { documentNo: "SO-1", items: [
    { lineNo: 1, itemType: "PRODUCT", name: "กล้อง", qty: 2, price: 3000, cost: 2000 },
    { lineNo: 2, itemType: "LABOR", name: "ค่าแรงติดตั้ง", qty: 3, unit: "จุด", price: 900, cost: 350.5 },
    { lineNo: 3, itemType: "SERVICE", name: "เดินสาย", qty: 1, unit: "งาน", price: 5000, cost: 2500 },
    { lineNo: 4, itemType: "LABOR", name: "ตัวเลือก", qty: 1, cost: 100, isOptional: true },
  ] };
  it("ดึงเฉพาะค่าแรงและบริการ · ค่าแรงใช้ต้นทุนไม่ใช่ราคาขาย", () => {
    expect(payoutLinesOf(so, true).map((l) => [l.key, l.payoutAmount])).toEqual([["2", 1051.5], ["3", 0]]);
    expect(payoutLinesOf(so, false).every((l) => l.payoutAmount === 0)).toBe(true);
    expect(payoutLinesOf(undefined, true)).toEqual([]);
  });
  it("สรุปยอดและใบที่เลือกได้", () => {
    expect(payoutSummary([{ payoutAmount: 1051.5 }, { payoutAmount: 500 }])).toEqual({ subTotal: 1551.5, whtAmount: 46.55, net: 1504.95 });
    expect(payoutOrderNo(so)).toBe("SO-1");
    expect([isPayoutOrder(so), isPayoutOrder({ status: "Cancelled" }), isPayoutOrder({ isDeleted: true })]).toEqual([true, false, false]);
  });
});
