import { describe, expect, it } from "vitest";
import { topSums } from "@/lib/money";
import { grossMarginPct, linesTotal } from "@/lib/line-amounts";
import { countDiffValue, stockValueTotal } from "@/lib/stock-status";
import { kitLine, kitMarginPct, kitTotals } from "@/lib/kit-calc";
import { assetBookValue } from "@/lib/depreciation";

describe("ยอดรวมหน้าคลังและจัดซื้อ", () => {
  it("จำนวน × ราคา ปัดรายบรรทัดแล้วรวม", () => {
    expect(linesTotal([{ qty: 3, price: 0.335 }, { qty: "2", price: undefined }, { qty: 1, price: "10" }])).toBe(11.01);
    expect(linesTotal([])).toBe(0);
  });
  it("อันดับผู้ขายรวมตามชื่อ ตัดยอดศูนย์และจำกัดจำนวน", () => {
    expect(topSums([["ก", 0.1], ["ข", 5], ["ก", 0.2], ["ค", 0]])).toEqual([["ข", 5], ["ก", 0.3]]);
    expect(topSums([["ก", 1], ["ข", 2], ["ค", 3]], 2).map(([k]) => k)).toEqual(["ค", "ข"]);
  });
  it("% กำไร ไม่มีราคาขาย = ไม่มีค่า", () => {
    expect(grossMarginPct(100, 70)).toBe(30);
    expect(grossMarginPct(0, 70)).toBeNull();
  });
  it("มูลค่าสต็อกรวมและผลต่างตรวจนับ", () => {
    expect(stockValueTotal([{ stockStatus: { onHand: 3 }, pricing: { costWAC: 10.1 } }, { stockStatus: { onHand: 1 }, costPrice: 5 }, {}])).toBe(35.3);
    expect(countDiffValue([{ diff: -2, unitCost: 10.1 }, { diff: 3, unitCost: 5 }, { diff: 0, unitCost: 9 }])).toEqual({ shortValue: 20.2, overValue: 15 });
  });
  it("ชุดอุปกรณ์: ราคาโครงการ → ราคาขาย → ต้นทุนบวก 30%", () => {
    const lines = [kitLine({ pricing: { costWAC: 100, priceProject: 150 } }, 2), kitLine({ pricing: { costWAC: 10 } }, 1)];
    expect(lines[1].price).toBe(13);
    expect(kitTotals(lines)).toEqual({ cost: 210, price: 313 });
    expect(kitMarginPct({ aggregatePrice: 200, aggregateCost: 150 })).toBe(25);
    expect(kitMarginPct({})).toBe(0);
  });
  it("มูลค่าสินทรัพย์อ่านได้ทั้งข้อมูลใหม่และเก่า", () => {
    expect(assetBookValue({ netBookValue: 80, value: 100 })).toBe(80);
    expect(assetBookValue({ value: 100 })).toBe(100);
    expect(assetBookValue({ purchasePrice: 100, accumulatedDepreciation: 30 })).toBe(70);
  });
});
