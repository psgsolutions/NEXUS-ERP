import { describe, expect, it } from "vitest";
import { channelProblem, glOfAccountType, normalizeAccountType } from "@/lib/payment-channels";
import { findAccount } from "@/lib/chart-of-accounts";
import { isCashAccount } from "@/lib/management-reports";

describe("ช่องทาง e-Wallet", () => {
  it("ผังบัญชีมี 1114-00 และนับเป็นเงินสดในงบกระแสเงินสด", () => {
    expect(findAccount("1114-00")).toMatchObject({ name: "เงินใน e-Wallet", type: "asset" });
    expect(["1111-00", "1111-01", "1112-00", "1114-00"].every(isCashAccount)).toBe(true);
    expect(isCashAccount("1113-00")).toBe(false);
    expect(isCashAccount("1131-00")).toBe(false);
  });
  it("ชนิดบัญชีกำหนดรหัสบัญชีแยกประเภท", () => {
    expect(glOfAccountType("EWALLET").code).toBe("1114-00");
    expect(glOfAccountType("CURRENT").code).toBe("1112-00");
    expect(glOfAccountType(undefined).code).toBe("1112-00");
    expect(normalizeAccountType("ewallet")).toBe("EWALLET");
    expect(normalizeAccountType("x")).toBe("SAVINGS");
  });
  it("วิธีรับ/จ่ายต้องตรงกับชนิดบัญชี", () => {
    expect(channelProblem("CASH", null)).toBeNull();
    expect(channelProblem("EWALLET", "EWALLET")).toBeNull();
    expect(channelProblem("EWALLET", null)).toMatch(/เลือกบัญชี e-Wallet/);
    expect(channelProblem("EWALLET", "SAVINGS")).toMatch(/ไม่ใช่บัญชี e-Wallet/);
    expect(channelProblem("TRANSFER", "EWALLET")).toMatch(/วิธี e-Wallet เท่านั้น/);
    expect(channelProblem("CHEQUE", "EWALLET")).toMatch(/วิธี e-Wallet เท่านั้น/);
    expect(channelProblem("TRANSFER", "CURRENT")).toBeNull();
    expect(channelProblem("TRANSFER", null)).toBeNull();
  });
});
