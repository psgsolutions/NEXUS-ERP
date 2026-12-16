import { grossMarginPct, linesTotal } from "./line-amounts";
import { roundBaht } from "./money";

/** ชุดอุปกรณ์สำเร็จรูป: ราคา/ต้นทุนของส่วนประกอบ และยอดรวม (server คิดซ้ำตอนบันทึก) */
export interface KitLine { qty: number; cost: number; price: number }

/** ราคาตั้งต้นของส่วนประกอบ: ราคาโครงการ → ราคาขาย → ต้นทุนบวก 30% */
export function kitLine(product: any, qty: number): KitLine {
  const cost = Number(product?.pricing?.costWAC) || 0;
  return { qty, cost, price: Number(product?.pricing?.priceProject) || Number(product?.pricing?.pricePOS) || roundBaht(cost * 1.3) };
}

export const kitTotals = (lines: KitLine[]): { cost: number; price: number } => ({
  cost: linesTotal(lines.map((l) => ({ qty: l.qty, price: l.cost }))),
  price: linesTotal(lines),
});

export const kitMarginPct = (kit: any): number => grossMarginPct(kit?.aggregatePrice, kit?.aggregateCost) ?? 0;
