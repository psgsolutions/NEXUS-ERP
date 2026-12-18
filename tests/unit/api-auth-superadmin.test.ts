import { beforeEach, describe, expect, it, vi } from "vitest";

// SUPERADMIN ของ API ต้องมาจาก custom claim อย่างเดียว ไม่ใช่ตำแหน่งในโปรไฟล์
const state = vi.hoisted(() => ({ token: {} as any, profile: {} as any }));
vi.mock("@/lib/firebase-admin", () => ({
  adminAuth: { verifyIdToken: async () => state.token },
  adminDb: { collection: () => ({ doc: () => ({ get: async () => ({ data: () => state.profile }) }) }) },
}));

import { requireApiUser } from "@/lib/api-auth";

const call = (companyId: string) => requireApiUser(new Request("http://localhost", { headers: { authorization: "Bearer t" } }), companyId);

describe("requireApiUser: SUPERADMIN", () => {
  beforeEach(() => { state.token = { uid: "u" }; state.profile = {}; });

  it("มี claim: เข้าได้ทุกบริษัท แม้ไม่มีโปรไฟล์", async () => {
    state.token = { uid: "u", superadmin: true };
    expect((await call("B")).roles).toEqual(["SUPERADMIN"]);
  });

  it.each([
    ["role", { role: "SUPERADMIN", companyId: "A" }],
    ["roles", { roles: ["SUPERADMIN", "SALES"], companyId: "A" }],
  ])("โปรไฟล์ %s เป็น SUPERADMIN แต่ไม่มี claim: ข้ามบริษัทไม่ได้และไม่ได้ตำแหน่งนั้น", async (_k, profile) => {
    state.profile = profile;
    await expect(call("B")).rejects.toMatchObject({ status: 403 });
    expect((await call("A")).roles).not.toContain("SUPERADMIN");
  });

  it("role: SUPERADMIN ใน token แต่ไม่มี claim superadmin ไม่นับ", async () => {
    state.token = { uid: "u", role: "SUPERADMIN", companyId: "A" };
    await expect(call("B")).rejects.toMatchObject({ status: 403 });
  });

  it("ผู้ใช้ทั่วไปได้ตำแหน่งตามโปรไฟล์เหมือนเดิม", async () => {
    state.profile = { roles: ["EXECUTIVE", "SALES"], companyId: "A" };
    expect((await call("A")).roles).toEqual(["EXECUTIVE", "SALES"]);
  });
});
