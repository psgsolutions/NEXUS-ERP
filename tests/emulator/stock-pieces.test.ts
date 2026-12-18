import * as admin from "firebase-admin";
import { beforeAll, describe, expect, it, vi } from "vitest";

// กันยิงฐานจริง: ต้องเป็น emulator เท่านั้น
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("ต้องรันผ่าน firebase emulators:exec (ดู tests/emulator/vitest.config.mts)");

vi.mock("@/lib/api-auth", async (orig) => ({ ...(await orig<object>()), requireApiUser: async () => ({ uid: "u1", email: "t@example.com", roles: ["SUPERADMIN"] }) }));
import { processStockMovements, type StockMovement } from "@/lib/stock-service";
import { convertStockUnit } from "@/lib/stock-unit-convert.server";
import { POST as lotsApi } from "@/app/api/inventory/lots/route";

const C = "T1";
let db: admin.firestore.Firestore;
const cable = { name: "สาย", unit: "ม.", baseUnit: "ม.", companyId: C, conversions: [{ toUnit: "ขด", relativeRate: 100, relativeToUnit: "ม." }], unitPricing: { mainUnit: "ขด" }, stockStatus: { onHand: 0, reserved: 0, available: 0 } };
const mv = (productId: string, type: "IN" | "OUT", quantity: number, x: Partial<StockMovement> = {}): StockMovement => ({ companyId: C, productId, type, quantity, userId: "u1", ...x });
const status = async (id: string) => (await db.doc(`products/${id}`).get()).get("stockStatus");
const lots = async (id: string) => (await db.collection(`companies/${C}/stock_lots`).where("productId", "==", id).get()).docs.map((d) => d.data()).sort((a, b) => (a.lotNo < b.lotNo ? -1 : 1));
const api = async (body: object) => { const r = await lotsApi(new Request("http://x", { method: "POST", body: JSON.stringify({ companyId: C, ...body }) })); const d = await r.json(); return { code: r.status, ...d }; };

beforeAll(async () => {
  admin.initializeApp({ projectId: "demo-nexus" });
  db = admin.firestore();
  await db.doc(`companies/${C}`).set({ name: "T" });
  await Promise.all([
    db.doc("products/CAB").set(cable), db.doc("products/OLD").set({ ...cable, stockStatus: { onHand: 0, reserved: 0, available: 0 } }),
    db.doc("products/PCS").set({ name: "หัว", unit: "หัว", companyId: C, conversions: [{ toUnit: "กล่อง", relativeRate: 100, relativeToUnit: "หัว" }], baseUnit: "หัว", unitPricing: { mainUnit: "กล่อง" }, stockStatus: { onHand: 0, reserved: 0, available: 0 } }),
    db.doc("products/BOX").set({ name: "สายกล่อง", unit: "กล่อง", companyId: C, stockStatus: { onHand: 0, reserved: 0, available: 0 } }),
  ]);
});

describe("เศษสายในระบบสต็อกจริง (emulator)", () => {
  it("รับ 3 ขด → ตัด 60 และ 30 → เศษแยกชิ้น ยอดรวมและต้นทุนถูก", async () => {
    await processStockMovements([mv("CAB", "IN", 300, { unitCost: 10 })]);
    expect((await status("CAB")).offcuts).toEqual([]);
    await processStockMovements([mv("CAB", "OUT", 60)]);
    expect(await status("CAB")).toMatchObject({ onHand: 240, available: 240, offcuts: [40] });
    // 30 ม. พอดีกับเศษ 40 → ไม่แกะขดใหม่
    await processStockMovements([mv("CAB", "OUT", 30)]);
    expect((await status("CAB")).offcuts).toEqual([10]);
    expect((await lots("CAB"))[0]).toMatchObject({ qtyRemaining: 210, packSize: 100, offcuts: [10], status: "open" });
    const last = (await db.collection(`companies/${C}/stock_movements`).where("productId", "==", "CAB").get()).docs.map((d) => d.data()).find((m) => m.quantity === 30)!;
    expect(last.lots[0]).toMatchObject({ qty: 30, unitCost: 10, cuts: [{ from: 40, qty: 30 }] });
    expect(last.totalValue).toBe(300);
  });

  it("ลูกค้าคืน 25 ม. = เศษชิ้นใหม่ · เลือกตัดจากเศษนั้นเองได้ · หมดแล้ว Lot ปิด", async () => {
    await processStockMovements([mv("CAB", "IN", 25, { unitCost: 12 })]);
    expect((await status("CAB")).offcuts).toEqual([25, 10]);
    const back = (await lots("CAB"))[1];
    await processStockMovements([mv("CAB", "OUT", 25, { lots: [{ lotNo: back.lotNo, qty: 25, piece: 25 }] })]);
    expect((await lots("CAB"))[1]).toMatchObject({ qtyRemaining: 0, status: "closed", offcuts: [] });
    expect(await status("CAB")).toMatchObject({ onHand: 210, offcuts: [10] });
    await expect(processStockMovements([mv("CAB", "OUT", 5, { lots: [{ lotNo: back.lotNo, qty: 5, piece: 25 }] })])).rejects.toThrow(/ไม่พบ Lot/);
    expect((await status("CAB")).onHand).toBe(210);
  });

  it("ตัดสองใบพร้อมกัน: เศษไม่ถูกใช้ซ้ำ ยอดรวมตรง", async () => {
    await Promise.all([processStockMovements([mv("CAB", "OUT", 8)]), processStockMovements([mv("CAB", "OUT", 8)])]);
    const st = await status("CAB"), lot = (await lots("CAB"))[0];
    expect(st.onHand).toBe(194);
    expect(st.offcuts).toEqual([92, 2]);
    expect(lot).toMatchObject({ qtyRemaining: 194, offcuts: [92, 2] });
  });

  it("API: ดูเศษของ Lot และแก้รายการเศษโดยยอดรวมเท่าเดิม", async () => {
    const open = await api({ action: "open", productId: "CAB" });
    expect(open.lots[0]).toMatchObject({ qtyRemaining: 194, packSize: 100, fullPacks: 1, offcuts: [92, 2] });
    const lotNo = open.lots[0].lotNo;
    expect((await api({ action: "setOffcuts", lotNo, offcuts: [50, 43], expectRemaining: 194 })).code).toBe(400);
    expect((await api({ action: "setOffcuts", lotNo, offcuts: [50, 44], expectRemaining: 210 })).code).toBe(409);
    expect(await api({ action: "setOffcuts", lotNo, offcuts: [44, 50], expectRemaining: 194 })).toMatchObject({ code: 200, lot: { fullPacks: 1, offcuts: [50, 44] } });
    expect(await status("CAB")).toMatchObject({ onHand: 194, offcuts: [50, 44] });
    expect((await api({ action: "trace", lotNo })).issues[0].cuts).toEqual([{ from: 100, qty: 60 }]);
  });

  it("Lot เดิมที่ไม่มีข้อมูลเศษ: ตัดครั้งแรกแล้วจึงเริ่มเก็บ", async () => {
    await db.doc(`companies/${C}/stock_lots/LOT-OLD`).set({ lotNo: "LOT-OLD", productId: "OLD", qtyReceived: 250, qtyRemaining: 250, unitCost: 5, receivedDate: "2026-01-01", status: "open" });
    await db.doc("products/OLD").update({ "stockStatus.onHand": 250, "stockStatus.available": 250 });
    await processStockMovements([mv("OLD", "IN", 130, { unitCost: 5 })]);
    expect((await status("OLD")).offcuts).toBeUndefined();
    await processStockMovements([mv("OLD", "OUT", 45)]);
    expect((await status("OLD")).offcuts).toEqual([30, 5]);
  });

  it("สินค้าที่ไม่ใช่ความยาว: เหมือนเดิม ไม่มีข้อมูลเศษ", async () => {
    await processStockMovements([mv("PCS", "IN", 250, { unitCost: 1 })]);
    await processStockMovements([mv("PCS", "OUT", 30)]);
    expect((await status("PCS")).offcuts).toBeUndefined();
    expect((await lots("PCS"))[0]).not.toHaveProperty("offcuts");
    expect((await api({ action: "open", productId: "PCS" })).lots[0]).not.toHaveProperty("offcuts");
  });

  it("แปลงกล่องเป็น ม.: 2.5 กล่อง = 2 กล่องเต็ม + เศษ 152.5", async () => {
    await processStockMovements([mv("BOX", "IN", 2.5, { unitCost: 3050 })]);
    const input = { baseUnit: "เมตร", conversions: [{ toUnit: "กล่อง", relativeRate: 305, relativeToUnit: "เมตร" }] };
    const plan = await convertStockUnit(C, "BOX", input, { apply: false, user: { uid: "u1", name: "t" } });
    expect(plan.blockers).toEqual([]);
    await convertStockUnit(C, "BOX", input, { apply: true, expect: { onHand: 2.5, reserved: 0, factor: 305 }, user: { uid: "u1", name: "t" } });
    expect(await status("BOX")).toMatchObject({ onHand: 762.5, offcuts: [152.5] });
    expect((await lots("BOX"))[0]).toMatchObject({ packSize: 305, offcuts: [152.5], unitCost: 10 });
  });
});
