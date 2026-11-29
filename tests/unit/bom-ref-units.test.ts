import { describe, expect, it } from "vitest";
import { DEFAULT_BOM_SETTINGS, bomToRecipe, expandBom, jobBom, type BomSpec, type CodeResolver } from "@/lib/bom";
import { purchaseRows } from "@/lib/bom-quote";
import { bomRefUnitCost, bomUnitCost, refPerOf } from "@/lib/ref-prices";

/**
 * ราคากลางผูกกับสินค้าจริงคนละหน่วย (พบตอนทดสอบกับข้อมูลจริง 2026-11-29):
 * UTP-CAT6 ราคากลางต่อ ม. ผูกกับสาย Link กล่อง 305 ม. → refCost เก็บต่อกล่อง (6,450.75)
 * เดิมตัวคำนวณ BOM เอาราคาต่อกล่องคูณจำนวนเมตร (สาย 1,309 ม. = 8.4 ล้าน)
 */
const box = { id: "P-BOX", sku: "CB-LNK-9106LSZH", name: "สาย CAT6 กล่อง", unit: "กล่อง", bomCode: "UTP-CAT6", refCost: 6450.75, refCostUnit: "ม.", refCostPer: 305 };
const jack = { id: "P-JACK", sku: "JK", name: "Jack", unit: "ตัว", bomCode: "JACK", refCost: 120, refCostUnit: "ตัว", refCostPer: 1 };
const labor = { id: "P-LAB", name: "ค่าแรง", unit: "จุด", bomCode: "LAB", refCost: 300 };
const byCode = new Map([box, jack, labor].map((p) => [p.bomCode, p]));
const resolve: CodeResolver = (code) => {
  const p = byCode.get(code); if (!p) return null;
  const c = bomRefUnitCost(p);
  return { productId: p.id, name: p.name, unit: c.unit, cost: c.cost, ...(c.per > 1 ? { per: c.per, baseUnit: p.unit } : {}) };
};
const spec: BomSpec = { kind: "T", inputs: [{ key: "routeM", label: "ระยะ", unit: "ม." }], comps: [
  { code: "UTP-CAT6", terms: [{ input: "routeM", k: 1 }] },
  { code: "JACK", fixed: 2, roundJob: true },
  { code: "LAB", fixed: 1, labor: true },
] };

describe("ราคากลางคนละหน่วยกับสินค้า (กล่อง 305 ม.)", () => {
  it("ต้นทุนต่อหน่วยราคากลาง = refCost ÷ จำนวนต่อหน่วย · หน่วยเดียวกันไม่หาร", () => {
    expect(refPerOf(box)).toBe(305);
    expect(bomRefUnitCost(box)).toMatchObject({ cost: 21.15, unit: "ม.", per: 305 });
    expect(bomUnitCost(box).cost).toBe(6450.75); // ต่อกล่อง (สูตรงานบริการ/เอกสาร)
    expect(refPerOf(jack)).toBe(1);
    expect(bomRefUnitCost(jack)).toMatchObject({ cost: 120, per: 1 });
    expect(refPerOf({ unit: "ม.", refCostUnit: "เมตร", refCostPer: 305 })).toBe(1); // หน่วยเดียวกันคนละคำ
  });

  it("BOM คิดสายเป็นเมตร: 11 ม. × 21.15", () => {
    const r = expandBom(spec, { routeM: 11 }, DEFAULT_BOM_SETTINGS, resolve);
    const utp = r.items.find((i) => i.code === "UTP-CAT6")!;
    expect(utp).toMatchObject({ qtyPerUnit: 11, unitCost: 21.15, unit: "ม.", per: 305, baseUnit: "กล่อง" });
    expect(r.costPerUnit).toBeCloseTo(11 * 21.15 + 2 * 120 + 300, 2);
  });

  it("สูตรงานบริการเก็บวัสดุเป็นหน่วยสินค้า (กล่อง) ต้นทุนเท่าเดิม", () => {
    const r = expandBom(spec, { routeM: 11 }, DEFAULT_BOM_SETTINGS, resolve);
    const rec = bomToRecipe(spec, r.items);
    const m = rec.materials.find((x) => x.productId === "P-BOX")!;
    expect(m.unit).toBe("กล่อง");
    expect(m.qty).toBeCloseTo(11 / 305, 6);
    expect(m.cost).toBe(6450.75);
    expect(m.qty * (m.cost ?? 0)).toBeCloseTo(11 * 21.15, 1);
    expect(rec.materials.find((x) => x.productId === "P-JACK")).toMatchObject({ unit: "ตัว", qty: 2, cost: 120 });
  });

  it("รายการขอซื้อ: สายรวม 1,309 ม. = 5 กล่อง (ปัดขึ้น) ราคาต่อกล่อง", () => {
    const r = expandBom(spec, { routeM: 1309 }, DEFAULT_BOM_SETTINGS, resolve);
    const job = jobBom([{ units: 1, items: r.items }]);
    expect(job.rows.find((x) => x.code === "UTP-CAT6")!.cost).toBeCloseTo(1309 * 21.15, 1);
    const buy = purchaseRows(job.rows, new Map([box, jack, labor].map((p) => [p.id, p])));
    expect(buy.find((b) => b.productId === "P-BOX")).toMatchObject({ unit: "กล่อง", qty: 5, unitCost: 6450.75, mapped: true, genericQty: 1309 });
    expect(buy.find((b) => b.productId === "P-JACK")).toMatchObject({ qty: 2, unit: "ตัว" });
  });
});
