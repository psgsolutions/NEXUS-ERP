import { describe, expect, it } from "vitest";
import { canViewFundVouchers } from "@/lib/petty-cash";

describe("canViewFundVouchers", () => {
  it("ฝ่ายบัญชี/การเงินดูได้ทุกกองทุน", () => {
    expect(canViewFundVouchers(["ACCOUNTANT"], "u1", "someone-else")).toBe(true);
  });

  it("ผู้ถือเงินดูได้เฉพาะกองทุนของตัวเอง", () => {
    expect(canViewFundVouchers(["SALES"], "u1", "u1")).toBe(true);
    expect(canViewFundVouchers(["SALES"], "u1", "u2")).toBe(false);
  });

  it("ไม่มีผู้ถือเงินหรือไม่มี uid ไม่ผ่าน", () => {
    expect(canViewFundVouchers(["SALES"], "u1", undefined)).toBe(false);
    expect(canViewFundVouchers(["SALES"], "", "")).toBe(false);
  });
});
