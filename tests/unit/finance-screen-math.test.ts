import { describe, expect, it } from "vitest";
import { sumBaht } from "@/lib/money";
import { reconcileResult, type BookEntry } from "@/lib/subledgers";
import { balancingLine, journalTotals } from "@/lib/journal-posting";
import { yearToDateProfit } from "@/lib/financial-reports";
import { editInboxLine } from "@/lib/expense-inbox";

describe("รวมเงินเป็นสตางค์", () => {
  it("ไม่มีเศษลอยตัว รับค่าว่างและข้อความมีจุลภาคได้", () => {
    expect(sumBaht([0.1, 0.2])).toBe(0.3);
    expect(sumBaht(["1,000.10", undefined, null, "", -0.1])).toBe(1000);
    expect(sumBaht([])).toBe(0);
  });
});

describe("กระทบยอดธนาคาร", () => {
  const e = (key: string, inAmount: number, outAmount: number): BookEntry => ({ key, date: "2026-12-01", docNo: key, kind: "", party: "", method: "", inAmount, outAmount, balance: 0 });
  const book = { closing: 1500.3, entries: [e("a", 1000.1, 0), e("b", 0, 200.2), e("c", 700.4, 0)] };
  const rows = [{ date: "2026-12-01", description: "", amount: 1000.1 }, { date: "2026-12-02", description: "ค่าธรรมเนียม", amount: -15.5 }];
  it("ยอดหลังปรับ = ยอดสมุด − ค้างในสมุด + ยังไม่บันทึก", () => {
    const r = reconcileResult(book, rows, [{ bookKey: "a", rowIndex: 0 }], "984.60");
    expect(r.outstanding.map((x) => x.key)).toEqual(["b", "c"]);
    expect(r.unrecorded.map((x) => x.i)).toEqual([1]);
    expect(r).toMatchObject({ outstandingTotal: 500.2, unrecordedTotal: -15.5, adjusted: 984.6, difference: 0 });
  });
});

describe("รายการบัญชี", () => {
  it("ผลต่างเดบิตเครดิต และเติมยอดให้สมดุล", () => {
    const lines = [{ debit: "100.10", credit: "" }, { debit: "0.20", credit: "" }, { debit: "", credit: "50" }];
    const t = journalTotals({ lines });
    expect(t).toMatchObject({ debit: 100.3, credit: 50, diff: 50.3 });
    expect(balancingLine(lines[2], t.diff)).toEqual({ debit: 0, credit: 100.3 });
    expect(balancingLine({ debit: 0, credit: 0 }, -20)).toEqual({ debit: 20, credit: 0 });
  });
  it("กำไรปีนี้นับเฉพาะรายการที่ลงบัญชีแล้วของปีนี้", () => {
    const j = (date: string, status: string, amount: number) => ({ id: date + status, date, status, items: [{ accountCode: "4111-00", debit: 0, credit: amount }, { accountCode: "1111-00", debit: amount, credit: 0 }] });
    const list = [j("2026-03-01", "posted", 100), j("2026-12-31", "posted", 10), j("2026-04-01", "draft", 999), j("2026-05-01", "cancelled", 999), j("2025-12-31", "posted", 999)];
    expect(yearToDateProfit(list, "2026-12")).toBe(110);
  });
});

describe("บิลจากรูปถ่าย", () => {
  const l = { description: "สาย", qty: 3, unitPrice: 33.33, amount: 99.99 };
  it("แก้จำนวนหรือราคาคิดยอดใหม่ แก้ชื่อหรือยอดเองไม่คิดทับ", () => {
    expect(editInboxLine(l, { qty: 2 }).amount).toBe(66.66);
    expect(editInboxLine(l, { description: "x" }).amount).toBe(99.99);
    expect(editInboxLine(l, { amount: 100 }).amount).toBe(100);
  });
});
