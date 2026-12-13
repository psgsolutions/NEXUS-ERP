import { beforeEach, describe, expect, it, vi } from "vitest";

// ไม่แตะฐานข้อมูล: จำลองผู้ใช้ เครือ และการอ่านสินค้า · adminDb ถูกเรียก = ผ่านด่านตรวจแล้ว
const getRecord = vi.hoisted(() => vi.fn());
vi.mock("@/lib/master-store.server", async (o) => ({ ...(await o<Record<string, unknown>>()), getRecord }));
vi.mock("@/lib/api-auth", async (o) => ({
  ...(await o<Record<string, unknown>>()),
  requireApiUser: async () => ({ uid: "u", email: null, role: "SUPERADMIN", roles: ["SUPERADMIN"], companyId: "T" }),
}));
vi.mock("@/lib/company-group.server", () => ({ groupIdOfCompany: async () => "T", canEditMaster: async () => true, companiesInGroup: async () => [] }));
vi.mock("@/lib/firebase-admin", () => ({
  adminDb: { collection: () => ({ doc: () => ({}) }), doc: () => { throw new Error("REACHED_DB"); }, runTransaction: () => { throw new Error("REACHED_DB"); } },
}));

import { POST } from "@/app/api/master-data/route";

const conversions = [{ toUnit: "กล่อง", relativeRate: 305, relativeToUnit: "เมตร" }];
const unitPricing = { mainUnit: "กล่อง", mainCost: 6450.75, mainPrice: 7500 };
const send = async (body: Record<string, unknown>) => {
  const res = await POST(new Request("http://localhost/api/master-data", { method: "POST", body: JSON.stringify({ companyId: "T", entity: "products", id: "P1", ...body }) }));
  return { status: res.status, body: await res.json() };
};

describe("master-data: ตั้งหน่วยของสินค้าที่บริษัทยังไม่ได้ใช้", () => {
  beforeEach(() => getRecord.mockReset().mockResolvedValue(null));

  it.each([["conversions", { conversions }], ["unitPricing", { unitPricing }]])("update %s = 409 ไม่เดาหน่วย", async (_k, changes) => {
    const r = await send({ action: "update", changes });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("นำสินค้ามาใช้ในบริษัทก่อน");
  });

  it("adopt พร้อมตั้งหน่วย = 409", async () => {
    expect((await send({ action: "adopt", data: { conversions, unitPricing } })).status).toBe(409);
  });

  it("สินค้าที่บริษัทใช้อยู่แล้ว และการแก้ฟิลด์อื่น ไม่ถูกกั้น", async () => {
    expect((await send({ action: "update", changes: { note: "x" } })).status).not.toBe(409);
    getRecord.mockResolvedValue({ data: { unit: "เมตร", baseUnit: "เมตร", conversions, unitPricing } });
    expect((await send({ action: "update", changes: { conversions, unitPricing } })).status).not.toBe(409);
  });
});
