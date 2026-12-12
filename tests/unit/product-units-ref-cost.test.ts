import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BOM_SETTINGS, bomToRecipe, expandBom, jobBom, type BomSpec, type CodeResolver } from "@/lib/bom";
import { modelPerStock, normalizeRealModels, purchaseRows } from "@/lib/bom-quote";
import { bomRefUnitCost, bomUnitCost, materialUnitCost, refCostStockUnits, refCostUnitLabel, refPerOf } from "@/lib/ref-prices";
import { normalizeRecipe, recipeCost, recipeRequirement } from "@/lib/service-recipe";
import { soPickRemaining } from "@/lib/picking";

const products = new Map<string, any>();
vi.mock("@/lib/master-store.server", () => ({ getRecords: async (_e: string, _c: string, ids: string[]) => new Map(ids.filter((i) => products.has(i)).map((i) => [i, products.get(i)])) }));
import { applyUnitFactors } from "@/lib/product-units.server";

const tiers = [{ toUnit: "กล่อง", relativeRate: 305, relativeToUnit: "เมตร" }];
const units = { unit: "เมตร", baseUnit: "เมตร", conversions: tiers, unitPricing: { mainUnit: "กล่อง" } };
// ราคากลางตั้งไว้ตอนสินค้ายังนับเป็นกล่อง (6,450.75/กล่อง = 21.15/ม.) แล้วเปิดใช้หลายหน่วย
const cable = { id: "C", name: "สาย CAT6", bomCode: "UTP", refCost: 6450.75, refCostUnit: "ม.", refCostPer: 305, ...units };
// ชีตคิดราคาต่อกล่อง
const byBox = { id: "B", name: "สายต่อกล่อง", bomCode: "BOX", refCost: 3050, refCostUnit: "กล่อง", refCostPer: 1, ...units };
const resolver = (list: any[]): CodeResolver => (code) => {
  const p = list.find((x) => x.bomCode === code); if (!p) return null;
  const c = bomRefUnitCost(p);
  return { productId: p.id, name: p.name, unit: c.unit, cost: c.cost, ...(c.per !== 1 ? { per: c.per, baseUnit: c.baseUnit } : {}) };
};
const spec = (code: string): BomSpec => ({ kind: "T", inputs: [{ key: "routeM", label: "ระยะ", unit: "ม." }], comps: [{ code, terms: [{ input: "routeM", k: 1 }] }] });

describe("ราคากลางของสินค้าหลายหน่วย", () => {
  it("ราคาต่อกล่องเดิมไม่กลายเป็นราคาต่อเมตร", () => {
    expect(refCostStockUnits(cable)).toBe(305);
    expect(bomUnitCost(cable)).toMatchObject({ cost: 21.15, basis: "ref" });
    expect(bomRefUnitCost(cable)).toMatchObject({ cost: 21.15, unit: "เมตร", per: 1 });
    expect(refCostUnitLabel(cable)).toBe("กล่อง");
    expect(materialUnitCost(cable, "กล่อง")).toBeCloseTo(6450.75, 2);
    expect(materialUnitCost(cable, "เมตร")).toBe(21.15);
  });
  it("ชีตคิดต่อกล่อง: สูตรนับกล่อง สต็อกนับเมตร", () => {
    expect(bomUnitCost(byBox).cost).toBe(10);
    expect(refPerOf(byBox)).toBeCloseTo(1 / 305, 12);
    expect(bomRefUnitCost(byBox)).toMatchObject({ cost: 3050, unit: "กล่อง", baseUnit: "เมตร" });
    const r = expandBom(spec("BOX"), { routeM: 2 }, DEFAULT_BOM_SETTINGS, resolver([byBox]));
    expect(r.costPerUnit).toBe(6100);
    expect(bomToRecipe(spec("BOX"), r.items).materials[0]).toMatchObject({ unit: "เมตร", qty: 610, cost: 10 });
  });
  it("หน่วยในชีตไม่อยู่ในสายหน่วย: ไม่เดา ใช้ต้นทุนเฉลี่ย · สินค้าหน่วยเดียวเหมือนเดิม", () => {
    const odd = { ...cable, refCostUnit: "เส้น", refCostPer: 1, refCost: 900, pricing: { costWAC: 9 } };
    expect(refCostStockUnits(odd)).toBeNull();
    expect(bomUnitCost(odd)).toEqual({ cost: 9, basis: "wac" });
    expect(bomRefUnitCost(odd)).toMatchObject({ cost: 900, unit: "เส้น", per: 1 });
    const single = { unit: "กล่อง", refCost: 6450.75, refCostUnit: "ม.", refCostPer: 305 };
    expect(refCostStockUnits(single)).toBe(1);
    expect(bomRefUnitCost(single)).toMatchObject({ cost: 21.15, unit: "ม.", per: 305, baseUnit: "กล่อง" });
    expect(materialUnitCost(single, "อะไรก็ได้")).toBe(6450.75);
  });
});

describe("ขอซื้อจาก BOM ของสินค้าหลายหน่วย", () => {
  const rows = (p: any, m: number) => jobBom([{ units: 1, items: expandBom(spec(p.bomCode), { routeM: m }, DEFAULT_BOM_SETTINGS, resolver([p])).items }]).rows;
  it("ผูกราคากลางกับสินค้านั้นตรง ๆ: 1,309 ม. = 5 กล่อง", () => {
    expect(purchaseRows(rows(cable, 1309), new Map([["C", cable]]))[0]).toMatchObject({ unit: "กล่อง", qty: 5, unitCost: 6450.75, mapped: true });
    expect(purchaseRows(rows(byBox, 2), new Map([["B", byBox]]))[0]).toMatchObject({ unit: "กล่อง", qty: 2, unitCost: 3050 });
  });
  it("สินค้ากลาง → รุ่นจริงที่เปลี่ยนไปนับเป็นเมตร: ไม่ใช้ per เดิมซ้ำ", () => {
    const g = { id: "G", name: "สายกลาง", unit: "ม.", bomCode: "G", refCost: 21.15, refCostUnit: "ม.", realModels: [{ productId: "R", primary: true, per: 305 }] };
    const real = { id: "R", name: "Link", ...units, pricing: { costWAC: 9.180328 } };
    expect(purchaseRows(rows(g, 1309), new Map<string, any>([["G", g], ["R", real]]))[0]).toMatchObject({ productId: "R", unit: "กล่อง", qty: 5, unitCost: 2800 });
    expect(modelPerStock(real, "ม.", { productId: "R", per: 305 })).toBe(1);
  });
  it("หน่วยสินค้ากลางคนละคำ: ใช้หน่วยที่จำไว้ตอนตั้ง per", () => {
    const real = { unit: "หัว", baseUnit: "หัว", conversions: [{ toUnit: "แพ็ค", relativeRate: 10, relativeToUnit: "หัว" }], unitPricing: { mainUnit: "แพ็ค" } };
    expect(modelPerStock(real, "อัน", { productId: "R", per: 10, unit: "แพ็ค" })).toBe(1);
    expect(modelPerStock({ unit: "แพ็ค" }, "อัน", { productId: "R", per: 10, unit: "แพ็ค" })).toBe(10);
    expect(normalizeRealModels([{ productId: "R", per: 10, unit: "แพ็ค" }])).toEqual([{ productId: "R", primary: true, per: 10, unit: "แพ็ค" }]);
  });
});

describe("วัสดุในสูตรงานบริการของสินค้าหลายหน่วย", () => {
  const recipe = normalizeRecipe({ laborCost: 100, materials: [{ productId: "C", name: "สาย", unit: "กล่อง", qty: 0.1, cost: 6450.75 }, { productId: "S", name: "น็อต", unit: "ตัว", qty: 2 }] })!;
  it("server ใส่ตัวแปลงของวัสดุ ทับค่าที่หน้าจอส่งมา แล้วจอง/เบิกเป็นเมตร", async () => {
    products.set("C", cable); products.set("S", { unit: "ตัว" });
    const raw = { productId: "SVC", itemType: "SERVICE", unit: "จุด", qty: 10, recipe: { ...recipe, materials: recipe.materials.map((m) => ({ ...m, uomConversionFactor: 99 })) } };
    const [line] = await applyUnitFactors("X", [raw], "unit");
    expect(line.recipe.materials[0]).toMatchObject({ uomConversionFactor: 305, baseUom: "เมตร" });
    expect(line.recipe.materials[1].uomConversionFactor).toBeUndefined();
    expect(recipeRequirement(line.recipe, 10).map((m) => m.qty)).toEqual([305, 20]);
    expect(soPickRemaining({ items: [line] }).get("C")).toBe(305); // ผ่าน normalizeRecipe แล้วตัวแปลงยังอยู่
  });
  it("ต้นทุนสูตรคิดตามหน่วยของวัสดุ", () => {
    expect(recipeCost(recipe, (id, unit) => (id === "C" ? materialUnitCost(cable, unit) : 5)).total).toBe(755.08);
  });
});
