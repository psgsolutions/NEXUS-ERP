import { describe, expect, it } from "vitest";
import { isSuperAdminAccount } from "@/lib/user-status";

// SUPERADMIN มาจาก custom claim อย่างเดียว — ให้ตรงกับ isSuperAdmin() ใน firestore.rules
describe("isSuperAdminAccount", () => {
  it("claim superadmin: true เท่านั้นที่เป็น SUPERADMIN", () => {
    expect(isSuperAdminAccount({ superadmin: true })).toBe(true);
  });
  it("ไม่มี claim / claim ไม่ใช่ boolean true ไม่นับ", () => {
    expect(isSuperAdminAccount(null)).toBe(false);
    expect(isSuperAdminAccount(undefined)).toBe(false);
    expect(isSuperAdminAccount({})).toBe(false);
    expect(isSuperAdminAccount({ superadmin: "true" })).toBe(false);
    expect(isSuperAdminAccount({ superadmin: 1 })).toBe(false);
    expect(isSuperAdminAccount({ superadmin: false })).toBe(false);
  });
  it("uid/อีเมลเดิมที่เคยฝังในโค้ดไม่ได้สิทธิ์ถ้าไม่มี claim", () => {
    expect(isSuperAdminAccount({ uid: "fgIglIug2dh4aNMMeachaugIyFM2", email: "sadmin@admin.com" })).toBe(false);
  });
});
