import { describe, expect, it } from "vitest";
import { DEFAULT_BOM_SETTINGS, addComp, compQty, expandBom, normalizeBomSpec, productCode, removeComp, setCompQty, type BomSpec } from "@/lib/bom";

/** แก้สูตรจากตารางขยายในหน้างานบริการ: ปรับจำนวน ลบ เพิ่ม */
const s = DEFAULT_BOM_SETTINGS;
const spec: BomSpec = {
  kind: "TEST", inputs: [{ key: "routeM", label: "ระยะ", unit: "ม." }],
  comps: [
    { code: "UTP-CAT6", terms: [{ input: "routeM" }] },
    { code: "RJ45-PLUG", fixed: 2 },
    { code: "LAB-UTP", fixed: 1, labor: true },
  ],
};
const PRICE: Record<string, number> = { "UTP-CAT6": 12.5, "RJ45-PLUG": 6, "LAB-UTP": 800, "@p1": 100 };
const resolve = (code: string) => (code in PRICE ? { productId: code.replace(/^@/, ""), name: code, unit: "หน่วย", cost: PRICE[code] } : null);

describe("แก้สูตร BOM จากตารางขยาย", () => {
  it("ปรับจำนวนรายการตามระยะ = เก็บส่วนต่าง ระยะเปลี่ยนยังคิดตาม", () => {
    const next = setCompQty(spec, 0, 35, { routeM: 30 }, s);
    expect(next.comps[0].adj).toBe(5);
    expect(compQty(next.comps[0], { routeM: 30 }, s)).toBe(35);
    expect(compQty(next.comps[0], { routeM: 40 }, s)).toBe(45);
    // คืนจำนวนตามสูตร = ไม่เก็บ adj
    expect(setCompQty(next, 0, 30, { routeM: 30 }, s).comps[0].adj).toBeUndefined();
  });

  it("ปรับจำนวนรายการคงที่ = แก้ค่าคงที่ ลดเป็น 0 แล้วไม่แสดงในผลแตก", () => {
    const next = setCompQty(spec, 1, 4, {}, s);
    expect(next.comps[1]).toEqual({ code: "RJ45-PLUG", fixed: 4 });
    const zero = setCompQty(spec, 1, 0, {}, s);
    expect(expandBom(zero, { routeM: 10 }, s, resolve).items.map((i) => i.code)).toEqual(["UTP-CAT6", "LAB-UTP"]);
  });

  it("ลบรายการ ต้นทุนรวมลดตาม", () => {
    const before = expandBom(spec, { routeM: 10 }, s, resolve).costPerUnit;
    const after = expandBom(removeComp(spec, 2), { routeM: 10 }, s, resolve).costPerUnit;
    expect(before - after).toBe(800);
  });

  it("เพิ่มสินค้าไม่มีราคากลาง (@รหัสสินค้า) และเพิ่มซ้ำ = รวมจำนวน", () => {
    let next = addComp(spec, productCode("p1"), 1);
    next = addComp(next, productCode("p1"), 2);
    expect(next.comps).toHaveLength(4);
    expect(next.comps[3]).toEqual({ code: "@p1", fixed: 3, group: "เพิ่มเอง" });
    const res = expandBom(next, { routeM: 10 }, s, resolve);
    expect(res.items.find((i) => i.code === "@p1")).toMatchObject({ comp: 3, productId: "p1", qtyPerUnit: 3, costPerUnit: 300 });
  });

  it("บันทึกแล้วโหลดกลับ (normalize) เก็บ adj และรหัส @ ไว้", () => {
    const edited = addComp(setCompQty(spec, 0, 32, { routeM: 30 }, s), productCode("p1"), 1, { labor: true });
    const back = normalizeBomSpec(JSON.parse(JSON.stringify(edited)))!;
    expect(back.comps[0].adj).toBe(2);
    expect(back.comps[3]).toMatchObject({ code: "@p1", fixed: 1, labor: true });
  });
});
