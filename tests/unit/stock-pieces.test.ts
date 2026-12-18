import { describe, expect, it } from "vitest";
import { addProductOffcuts, allocatePieces, lotPieces, offcutsError, onHandText, pieceFields, piecePackSize, type PieceLot } from "@/lib/stock-pieces";
import { allocationCost } from "@/lib/stock-lots";

const cable = (mainUnit = "ขด", baseUnit = "ม.") => ({ baseUnit, conversions: [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: baseUnit }], unitPricing: { mainUnit } });
const A: PieceLot = { lotNo: "L1", remaining: 272, unitCost: 10, receivedDate: "2026-11-01", packSize: 100, offcuts: [72] };
const B: PieceLot = { lotNo: "L2", remaining: 140, unitCost: 12, receivedDate: "2026-11-05", packSize: 100, offcuts: [40] };
const C: PieceLot = { lotNo: "L3", remaining: 110, unitCost: 13, receivedDate: "2026-11-09", packSize: 100, offcuts: [60, 50] };
const total = (r: ReturnType<typeof allocatePieces>) => r.allocations.reduce((t, a) => t + a.qty, 0);

describe("เศษสายแยกทีละชิ้น", () => {
  it("แยกเศษเฉพาะสินค้าหลายหน่วยที่ตัดเป็นความยาว", () => {
    expect(piecePackSize(cable())).toBe(100);
    expect(piecePackSize(cable("ขด", "เมตร"))).toBe(100);
    expect(piecePackSize(cable("ขด", "หัว"))).toBe(0);
    expect(piecePackSize(cable("ม."))).toBe(0);
    expect(piecePackSize({ unit: "ม." })).toBe(0);
  });

  it("Lot เก่าไม่มีข้อมูลเศษ หรือข้อมูลไม่ตรงยอด: คิดจากยอดคงเหลือ", () => {
    expect(lotPieces(272, 100)).toEqual({ packSize: 100, full: 2, offcuts: [72] });
    expect(lotPieces(212, 100, [72, 40])).toEqual({ packSize: 100, full: 1, offcuts: [72, 40] });
    expect(lotPieces(50, 100, [72])).toEqual({ packSize: 100, full: 0, offcuts: [50] });
    expect(lotPieces(130, 100, [20])).toEqual({ packSize: 100, full: 1, offcuts: [20, 10] });
    expect(pieceFields(762.5, 305)).toEqual({ packSize: 305, offcuts: [152.5] });
  });

  it("หยิบเศษที่พอดีที่สุดก่อน ไม่แกะขดใหม่ · เศษที่เหลือแยกชิ้นเดิม", () => {
    const r = allocatePieces([A, B, C], 40);
    expect(r.allocations).toEqual([{ lotNo: "L2", qty: 40, unitCost: 12, cuts: [{ from: 40, qty: 40 }] }]);
    expect(r.after.get("L2")).toEqual([]);
    const s = allocatePieces([A, B, C], 45);
    expect(s.allocations[0]).toMatchObject({ lotNo: "L3", cuts: [{ from: 50, qty: 45 }] });
    expect(s.after.get("L3")).toEqual([60, 5]);
  });

  it("เศษสั้นเกินไป: แกะขดใหม่ ไม่เอาเศษมาต่อกัน", () => {
    const r = allocatePieces([A, B], 80);
    expect(r.allocations).toEqual([{ lotNo: "L1", qty: 80, unitCost: 10, cuts: [{ from: 100, qty: 80 }] }]);
    expect(r.after.get("L1")).toEqual([72, 20]);
    expect(r.joined).toBe(false);
  });

  it("หลายขด: ขดเต็มเข้าก่อนออกก่อน ส่วนเกินใช้เศษที่พอดี · ต้นทุนตาม Lot จริง", () => {
    const r = allocatePieces([B, A], 340);
    expect(r.allocations.map((a) => [a.lotNo, a.qty])).toEqual([["L1", 200], ["L2", 140]]);
    expect(allocationCost(r.allocations)).toBe(200 * 10 + 140 * 12);
    expect(r.joined).toBe(false);
  });

  it("ไม่มีขดเต็มและไม่มีชิ้นที่ยาวพอ: ใช้หลายเศษและแจ้ง joined", () => {
    const r = allocatePieces([C], 90);
    expect(r.allocations[0]).toMatchObject({ qty: 90, cuts: [{ from: 60, qty: 60 }, { from: 50, qty: 30 }] });
    expect([r.joined, r.after.get("L3")]).toEqual([true, [20]]);
  });

  it("เลือกเศษเอง: ตัดจากชิ้นที่เลือก · ยาวเท่ากันสองชิ้น = คนละชิ้น · เลือกแกะขดใหม่ได้", () => {
    const r = allocatePieces([A, B], 100, [{ lotNo: "L1", qty: 65, piece: 72 }, { lotNo: "L2", qty: 35, piece: 40 }]);
    expect([r.after.get("L1"), r.after.get("L2")]).toEqual([[7], [5]]);
    const twin: PieceLot = { ...C, remaining: 100, offcuts: [50, 50] };
    expect(allocatePieces([twin], 60, [{ lotNo: "L3", qty: 30, piece: 50 }, { lotNo: "L3", qty: 30, piece: 50 }]).after.get("L3")).toEqual([20, 20]);
    expect(allocatePieces([A], 30, [{ lotNo: "L1", qty: 30, piece: 100 }]).after.get("L1")).toEqual([72, 70]);
    expect(allocatePieces([A, B], 30, [{ lotNo: "L2", qty: 30 }]).allocations[0]).toMatchObject({ lotNo: "L2", cuts: [{ from: 40, qty: 30 }] });
  });

  it("เลือกผิด: แจ้งเหตุผล ไม่เดา", () => {
    expect(() => allocatePieces([A], 50, [{ lotNo: "L1", qty: 50, piece: 71 }])).toThrow(/ไม่พบเศษ/);
    expect(() => allocatePieces([A], 80, [{ lotNo: "L1", qty: 80, piece: 72 }])).toThrow(/สั้นกว่า/);
    expect(() => allocatePieces([A], 300, [{ lotNo: "L1", qty: 300, piece: 100 }])).toThrow(/ไม่พอ/);
    expect(() => allocatePieces([A], 300, [{ lotNo: "L1", qty: 290 }])).toThrow(/ไม่พอ/);
    expect(() => allocatePieces([A], 10, [{ lotNo: "L1", qty: 20, piece: 72 }])).toThrow(/เกินจำนวน/);
    expect(() => allocatePieces([A], 10, [{ lotNo: "X", qty: 5 }])).toThrow(/ไม่พบ Lot/);
  });

  it("สต็อกเดิมที่ไม่มี Lot = short · Lot เก่าใช้ขนาดบรรจุของสินค้า", () => {
    const old: PieceLot = { lotNo: "L0", remaining: 130, unitCost: 9, receivedDate: "2026-10-01" };
    const r = allocatePieces([old], 150, [], 100);
    expect([total(r), r.short, r.after.get("L0")]).toEqual([130, 20, []]);
  });

  it("สุ่ม: ยอดที่ตัด + ที่เหลือ = ยอดเดิมเสมอ และเศษไม่ยาวเกินขด", () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 3000; i++) {
      const lots: PieceLot[] = Array.from({ length: 1 + rnd(4) }, (_, k) => {
        const packSize = [100, 305][rnd(2)], offcuts = Array.from({ length: rnd(4) }, () => 0.5 + rnd(packSize * 2 - 1) / 2);
        return { lotNo: `L${k}`, unitCost: 1 + rnd(9), receivedDate: `2026-11-0${1 + rnd(9)}`, packSize, offcuts, remaining: rnd(4) * packSize + offcuts.reduce((a, b) => a + b, 0) };
      });
      const have = lots.reduce((t, l) => t + l.remaining, 0), qty = 0.5 + rnd(2000) / 2, r = allocatePieces(lots, qty);
      expect(total(r) + r.short).toBeCloseTo(qty, 3);
      expect(r.short).toBeCloseTo(Math.max(0, qty - have), 3);
      for (const a of r.allocations) {
        const l = lots.find((x) => x.lotNo === a.lotNo)!, left = l.remaining - a.qty, after = r.after.get(a.lotNo)!;
        expect(left).toBeGreaterThan(-1e-6);
        expect(after.every((x) => x > 0 && x < l.packSize!)).toBe(true);
        expect(offcutsError(left, l.packSize!, after)).toBe("");
      }
    }
  });

  it("แก้รายการเศษ: ยอดรวมต้องเท่าเดิม", () => {
    expect(offcutsError(212, 100, [72, 40])).toBe("");
    expect(offcutsError(212, 100, [12])).toBe("");
    expect(offcutsError(212, 100, [72, 41])).toMatch(/ตรวจนับ/);
    expect(offcutsError(50, 100, [72, 78])).toMatch(/ตรวจนับ/);
    expect(offcutsError(212, 100, [100, 12])).toMatch(/สั้นกว่า/);
    expect(offcutsError(212, 100, [-1])).toMatch(/มากกว่า 0/);
  });

  it("ข้อความยอดคงเหลือ", () => {
    const p = (onHand: number, offcuts?: number[]) => ({ ...cable(), stockStatus: { onHand, ...(offcuts ? { offcuts } : {}) } });
    expect(onHandText(p(5112, [72, 40])).text).toBe("50 ขด + เศษ 72, 40 ม.");
    expect(onHandText(p(5112, [72, 40])).baseText).toBe("5,112 ม.");
    expect(onHandText(p(72, [72])).text).toBe("เศษ 72 ม.");
    expect(onHandText(p(5000, [])).text).toBe("50 ขด");
    expect(onHandText(p(172)).text).toBe("1 ขด 72 ม.");
    expect(onHandText(p(30, [72])).text).toBe("30 ม.");
    expect(onHandText({ unit: "ตัว", stockStatus: { onHand: 3 } }).text).toBe("3 ตัว");
  });

  it("เศษของสินค้าหลังรับเข้า", () => {
    expect(addProductOffcuts([72], 172, [80])).toEqual([80, 72]);
    expect(addProductOffcuts(undefined, 0, [])).toEqual([]);
    expect(addProductOffcuts(undefined, 172, [80])).toBeUndefined();
  });
});
