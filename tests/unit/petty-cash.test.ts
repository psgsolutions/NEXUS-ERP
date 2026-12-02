import { describe, expect, it } from "vitest";
import { adjustLimit, fundJournal, normalizeVoucherItems, replenishmentJournal, voucherAccount, voucherTotals } from "@/lib/petty-cash";
import { findAccount } from "@/lib/chart-of-accounts";

describe("ผังบัญชีเงินสดย่อย", () => {
  it("มีบัญชี 1111-01 เงินสดย่อย", () => {
    expect(findAccount("1111-01")).toMatchObject({ name: "เงินสดย่อย", type: "asset" });
  });
  it("จ่ายได้เฉพาะบัญชีค่าใช้จ่ายและงานระหว่างทำ", () => {
    expect(voucherAccount("5301-00")).toEqual({ code: "5301-00", name: "ค่าเดินทางและพาหนะ" });
    expect(voucherAccount("1161-00")?.code).toBe("1161-00");
    expect(voucherAccount("1111-00")).toBeNull();
    expect(voucherAccount("4111-00")).toBeNull();
    expect(voucherAccount("530100")).toBeNull();
  });
});

describe("normalizeVoucherItems", () => {
  it("ปัดเป็นสตางค์และเก็บเลขใบกำกับ", () => {
    const r = normalizeVoucherItems([{ accountCode: "5303-00", description: " กระดาษ A4 ", amount: "535.004", vat: 35, taxInvoiceNo: "INV-1" }]);
    expect(r.items).toEqual([{ accountCode: "5303-00", accountName: "ค่าวัสดุสิ้นเปลืองสำนักงาน", description: "กระดาษ A4", amount: 535, vat: 35, taxInvoiceNo: "INV-1" }]);
  });
  it.each([
    [[], "อย่างน้อย 1"],
    [[{ accountCode: "1112-00", description: "x", amount: 10 }], "บัญชีค่าใช้จ่าย"],
    [[{ accountCode: "5300-00", description: "", amount: 10 }], "รายละเอียด"],
    [[{ accountCode: "5300-00", description: "x", amount: 0 }], "จำนวนเงิน"],
    [[{ accountCode: "5300-00", description: "x", amount: 10, vat: 10, taxInvoiceNo: "a" }], "น้อยกว่ายอดจ่าย"],
    [[{ accountCode: "5300-00", description: "x", amount: 107, vat: 7 }], "เลขที่ใบกำกับภาษี"],
  ])("ปฏิเสธรายการผิด %#", (raw, msg) => {
    expect(normalizeVoucherItems(raw).error).toContain(msg);
  });
});

describe("บัญชีเงินสดย่อย", () => {
  const v1 = { items: normalizeVoucherItems([
    { accountCode: "5301-00", description: "ค่าแท็กซี่", amount: 150.5 },
    { accountCode: "5303-00", description: "กระดาษ", amount: 535, vat: 35, taxInvoiceNo: "T1" },
  ]).items! };
  const v2 = { items: normalizeVoucherItems([{ accountCode: "5301-00", description: "ค่าทางด่วน", amount: 60.25 }]).items! };

  it("ยอดรวมใบสำคัญจ่าย", () => {
    expect(voucherTotals(v1.items)).toEqual({ total: 685.5, vat: 35, net: 650.5 });
  });
  it("เบิกชดเชย: รวมตามบัญชี + ภาษีซื้อ / Cr เงินฝาก และสมดุล", () => {
    const j = replenishmentJournal([v1, v2], "TRANSFER");
    expect(j.lines).toEqual([
      { accountCode: "5301-00", accountName: "ค่าเดินทางและพาหนะ", debit: 210.75, credit: 0 },
      { accountCode: "5303-00", accountName: "ค่าวัสดุสิ้นเปลืองสำนักงาน", debit: 500, credit: 0 },
      { accountCode: "1151-00", accountName: "ภาษีซื้อ", debit: 35, credit: 0 },
      { accountCode: "1112-00", accountName: "เงินฝากธนาคาร", debit: 0, credit: 745.75 },
    ]);
    expect(j).toMatchObject({ total: 745.75, vat: 35, balanced: true, totalDebit: 745.75 });
  });
  it("ไม่มี VAT ไม่มีบรรทัดภาษีซื้อ", () => {
    expect(replenishmentJournal([v2], "CASH").lines.map((l) => l.accountCode)).toEqual(["5301-00", "1111-00"]);
  });
  it("ตั้งวงเงินและคืนเงิน", () => {
    expect(fundJournal(5000, "TRANSFER").lines).toEqual([
      { accountCode: "1111-01", accountName: "เงินสดย่อย", debit: 5000, credit: 0 },
      { accountCode: "1112-00", accountName: "เงินฝากธนาคาร", debit: 0, credit: 5000 },
    ]);
    expect(fundJournal(-2000, "CASH").lines).toEqual([
      { accountCode: "1111-00", accountName: "เงินสด", debit: 2000, credit: 0 },
      { accountCode: "1111-01", accountName: "เงินสดย่อย", debit: 0, credit: 2000 },
    ]);
  });
  it("ปรับวงเงิน: ลดได้ไม่เกินเงินในมือ", () => {
    expect(adjustLimit({ limit: 5000, balance: 1200 }, 8000)).toEqual({ delta: 3000, balance: 4200 });
    expect(adjustLimit({ limit: 5000, balance: 1200 }, 4000)).toEqual({ delta: -1000, balance: 200 });
    expect(adjustLimit({ limit: 5000, balance: 1200 }, 3000)).toHaveProperty("error");
    expect(adjustLimit({ limit: 5000, balance: 1200 }, 5000)).toHaveProperty("error");
    expect(adjustLimit({ limit: 5000, balance: 1200 }, 0)).toHaveProperty("error");
  });
});
