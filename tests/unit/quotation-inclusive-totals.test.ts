import { describe, expect, it } from "vitest";
import { quotationModel } from "@/lib/documents/build";

// ราคารวม VAT ชิ้นละ 107 จำนวน 3 = 321 (ก่อนภาษี 300 + VAT 21)
const totals = (taxType: string, billDiscount = 0, grand = 321, net = 300, vat = 21) =>
  quotationModel({
    number: "Q1", date: "2026-12-05", validUntil: "", status: "DRAFT", seller: {} as any, customer: { name: "ก" } as any, lines: [],
    lineTotal: net + billDiscount, billDiscount, net, vat, grand, taxType,
  }).totals.map((r) => [r.label, r.amount]);

describe("ยอดท้ายใบเสนอราคาแบบราคารวม VAT", () => {
  it.each(["INCLUSIVE", "INCLUSIVE_AUTO"])("%s: รวมเป็นเงินเท่าผลรวมรายการ แล้วถอดภาษีให้ดู", (type) => {
    expect(totals(type)).toEqual([
      ["รวมเป็นเงิน", 321],
      ["มูลค่าก่อนภาษี", 300],
      ["ภาษีมูลค่าเพิ่ม 7% รวมในราคา", 21],
      ["จำนวนเงินรวมทั้งสิ้น", 321],
    ]);
  });

  it("มีส่วนลดท้ายบิล: หักจากราคารวมภาษี", () => {
    expect(totals("INCLUSIVE_AUTO", 21, 300, 280.37, 19.63).slice(0, 3)).toEqual([
      ["รวมเป็นเงิน", 321],
      ["ส่วนลดท้ายบิล", -21],
      ["ยอดหลังหักส่วนลด", 300],
    ]);
  });

  it("แยก VAT ยังแสดงแบบเดิม", () => {
    expect(totals("EXCLUSIVE")).toEqual([
      ["รวมเป็นเงิน", 300],
      ["ภาษีมูลค่าเพิ่ม 7%", 21],
      ["จำนวนเงินรวมทั้งสิ้น", 321],
    ]);
  });
});
