import { describe, expect, it } from "vitest";
import { ACCOUNT_CODE_PATTERN, CHART_OF_ACCOUNTS, LEGACY_ACCOUNT_CODES, findAccount, normalizeAccountCode, planAccountCodeFixes, resolveAccountCode } from "@/lib/chart-of-accounts";
import { normalizeAccountCode as fromReports } from "@/lib/financial-reports";
import { computePP30 } from "@/lib/tax-calc";
import { ambiguousAccountCode, chartAccountCode } from "@/lib/import/opening";

describe("รหัสบัญชีรูปแบบเดียว XXXX-XX", () => {
  it("ผังบัญชีทุกรหัสเป็น XXXX-XX และตารางรหัสเก่าชี้ไปรหัสที่มีในผัง", () => {
    for (const a of CHART_OF_ACCOUNTS) expect(a.code).toMatch(ACCOUNT_CODE_PATTERN);
    for (const to of Object.values(LEGACY_ACCOUNT_CODES)) expect(findAccount(to)).toBeTruthy();
  });

  it("แปลงรหัสเก่าตามความหมาย ไม่ใช่แค่ใส่ขีด", () => {
    expect(normalizeAccountCode("213100")).toBe("2121-00"); // ภาษีขาย ไม่ใช่ 2131-00 (ภ.ง.ด.1)
    expect(normalizeAccountCode("115100")).toBe("1151-00");
    expect(normalizeAccountCode("114100")).toBe("1161-00"); // WIP ไม่ใช่ 1141-00 (สินค้าคงเหลือ)
    expect(normalizeAccountCode("41100")).toBe("4111-00");
    expect(normalizeAccountCode("411100")).toBe("4111-00");
    expect(normalizeAccountCode("1131")).toBe("1131-00");
    expect(normalizeAccountCode(" 2121-00 ")).toBe("2121-00");
    expect(normalizeAccountCode("")).toBe("");
    expect(resolveAccountCode("2121-00").source).toBe("canonical");
    expect(resolveAccountCode("213100").source).toBe("legacy");
    expect(resolveAccountCode("411100").source).toBe("format");
    expect(resolveAccountCode("ABC").source).toBe("unknown");
  });

  it("รายงานการเงินใช้ตัวแปลงเดียวกัน", () => {
    expect(fromReports).toBe(normalizeAccountCode);
  });

  it("ภ.พ.30 นับภาษีขาย/ซื้อทั้งรหัสใหม่และรหัสเก่า แต่ไม่นับ 2131-00 (ภ.ง.ด.1) เป็นภาษีขาย", () => {
    const r = computePP30("A", "2026-11", [{ date: "2026-11-02", items: [
      { accountCode: "213100", credit: 70 }, { accountCode: "2121-00", credit: 7 },
      { accountCode: "115100", debit: 14 }, { accountCode: "1151-00", debit: 21 },
      { accountCode: "2131-00", credit: 300 },
    ] }], []);
    expect(r.outputVat).toBe(77);
    expect(r.inputVat).toBe(35);
  });
});

describe("แผนย้ายรหัสบัญชี (planAccountCodeFixes)", () => {
  it("แก้เฉพาะบรรทัดที่ยังไม่เป็น XXXX-XX และแยกบรรทัดที่ต้องให้คนตรวจ", () => {
    const fixes = planAccountCodeFixes([
      { accountCode: "2121-00", accountName: "ภาษีขาย" },
      { accountCode: "213100", accountName: "ภาษีขาย" },
      { accountCode: "111100", accountName: "เงินสด" },
      { accountCode: "213200", accountName: "อะไรสักอย่าง" },
      { accountCode: "411100" },
      { accountCode: "999999", accountName: "x" },
      { code: "41100" },
      { accountCode: "" },
    ]);
    expect(fixes.map((f) => [f.index, f.from, f.to, f.source, !!f.review])).toEqual([
      [1, "213100", "2121-00", "legacy", false],
      [2, "111100", "1111-00", "format", false],
      [3, "213200", "2132-00", "format", true],
      [4, "411100", "4111-00", "format", true],
      [5, "999999", "9999-99", "format", true],
      [6, "41100", "4111-00", "legacy", false],
    ]);
    expect(fixes[5].field).toBe("code");
  });

  it("เลือกฟิลด์ได้ (glAccountId ของบรรทัดใบเสนอราคา)", () => {
    const f = planAccountCodeFixes([{ glAccountId: "411100", productName: "x" }], ["glAccountId"]);
    expect(f[0]).toMatchObject({ field: "glAccountId", to: "4111-00" });
  });

  it("ไม่มีอะไรให้แก้เมื่อทุกบรรทัดเป็น XXXX-XX (รันซ้ำได้)", () => {
    expect(planAccountCodeFixes([{ accountCode: "1111-00" }, { accountCode: "4111-00" }])).toEqual([]);
    expect(planAccountCodeFixes(undefined)).toEqual([]);
  });
});

describe("นำเข้ายอดยกมา: รหัสกำกวมต้องใส่ขีด", () => {
  it("213100 กำกวม (ภาษีขายผังเก่า หรือ 2131-00) นำเข้าไม่ได้", () => {
    expect(ambiguousAccountCode("213100")).toBe(true);
    expect(chartAccountCode("213100")).toBe("");
    expect(chartAccountCode("2131-00")).toBe("2131-00");
    expect(chartAccountCode("2121-00")).toBe("2121-00");
  });
  it("115100 ไม่กำกวม (ผังเก่าและผังใหม่ = ภาษีซื้อ)", () => {
    expect(ambiguousAccountCode("115100")).toBe(false);
    expect(chartAccountCode("115100")).toBe("1151-00");
  });
});
