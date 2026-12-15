import { describe, expect, it } from "vitest";
import { parseOpeningStock } from "@/lib/opening-stock";
import { toBaseMovement } from "@/lib/product-units";

describe("ยอดยกมาของสินค้าใหม่", () => {
  it("0.5 ขด (305 เมตร ทุน 7,200/ขด) = 152.5 เมตร มูลค่า 3,600 ไม่ปัดเหลือ 152", () => {
    const m = toBaseMovement(0.5, 7200, 305);
    const o = parseOpeningStock({ qty: m.quantity, unitCost: m.unitCost });
    expect(o.qty).toBe(152.5);
    expect(o.amount).toBe(3600);
  });
  it("จำนวนเต็มได้ผลเหมือนเดิม และตัดเศษลอยตัว", () => {
    expect(parseOpeningStock({ qty: 3, unitCost: 1800 })).toEqual({ qty: 3, unitCost: 1800, amount: 5400 });
    expect(parseOpeningStock({ qty: 0.1 + 0.2, unitCost: 10 }).qty).toBe(0.3);
  });
  it("ไม่ส่งยอดยกมา = 0", () => {
    expect(parseOpeningStock(undefined)).toEqual({ qty: 0, unitCost: 0, amount: 0 });
  });
  it("ติดลบ เกินเพดาน หรือไม่จำกัด = ไม่รับ", () => {
    for (const qty of [-1, -0.5, 10_000_001, Infinity]) expect(() => parseOpeningStock({ qty, unitCost: 1 })).toThrow("จำนวนยกมาไม่ถูกต้อง");
    expect(() => parseOpeningStock({ qty: 1, unitCost: Infinity })).toThrow("ต้นทุนยกมาไม่ถูกต้อง");
  });
  it("สินค้าคุมหมายเลขเครื่องรับเฉพาะจำนวนเต็ม", () => {
    expect(() => parseOpeningStock({ qty: 1.5, unitCost: 1 }, { serialized: true })).toThrow("จำนวนเต็ม");
    expect(parseOpeningStock({ qty: 2, unitCost: 1 }, { serialized: true }).qty).toBe(2);
  });
});
