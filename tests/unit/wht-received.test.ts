import { describe, expect, it } from "vitest";
import { summarizeWhtReceived, validateRange, validateWhtCert, whtReceivedRow } from "@/lib/wht-received";

const receipt = (over: any = {}) => ({
  receiptNo: "RE-0001", paymentDate: "2026-11-10", customerId: "C1", customerName: "บริษัท เอ จำกัด",
  customerSnapshot: { name: "บริษัท เอ จำกัด", taxId: "0105555555552" },
  invoiceNo: "IV-0001", status: "posted", totalWht: 300,
  lines: [{ invoiceNo: "IV-0001", whtRate: 3, whtBase: 10000, whtAmount: 300 }],
  ...over,
});

describe("whtReceivedRow", () => {
  it("แถวจากใบเสร็จที่ลูกค้าหักภาษีไว้", () => {
    expect(whtReceivedRow("RE-0001", receipt())).toEqual({
      receiptNo: "RE-0001", paymentDate: "2026-11-10", customerId: "C1", customerName: "บริษัท เอ จำกัด",
      customerTaxId: "0105555555552", invoiceNos: "IV-0001", rates: [3], whtBase: 10000, whtAmount: 300, cert: null,
    });
  });

  it("ข้ามใบที่ไม่มีภาษีถูกหัก ยกเลิกแล้ว ถูกลบ หรือเป็นตัวอย่าง", () => {
    expect(whtReceivedRow("x", receipt({ totalWht: 0, lines: [{ whtAmount: 0 }] }))).toBeNull();
    expect(whtReceivedRow("x", receipt({ status: "cancelled" }))).toBeNull();
    expect(whtReceivedRow("x", receipt({ isDeleted: true }))).toBeNull();
    expect(whtReceivedRow("x", receipt({ isSample: true }))).toBeNull();
    expect(whtReceivedRow("x", null)).toBeNull();
  });

  it("หลายใบแจ้งหนี้ต่างอัตรา รวมยอดเป็นสตางค์", () => {
    const row = whtReceivedRow("RE-2", receipt({
      lines: [
        { invoiceNo: "IV-1", whtRate: 3, whtBase: 0.1, whtAmount: 0.01 },
        { invoiceNo: "IV-2", whtRate: 1, whtBase: 0.2, whtAmount: 0.02 },
        { invoiceNo: "IV-3", whtRate: 0, whtBase: 0, whtAmount: 0 },
      ],
    }))!;
    expect(row.whtAmount).toBe(0.03);
    expect(row.whtBase).toBe(0.3);
    expect(row.rates).toEqual([1, 3]);
  });

  it("ใบเสร็จรุ่นเก่าไม่มียอดรายบรรทัด ใช้ totalWht", () => {
    expect(whtReceivedRow("RE-3", receipt({ lines: [], totalWht: 150 }))!.whtAmount).toBe(150);
  });

  it("อ่านสถานะหนังสือรับรองที่บันทึกไว้", () => {
    const row = whtReceivedRow("RE-4", receipt({ whtCert: { certNo: "50T-123", receivedDate: "2026-11-20", note: "" } }))!;
    expect(row.cert).toEqual({ certNo: "50T-123", receivedDate: "2026-11-20", note: "" });
  });
});

describe("summarizeWhtReceived", () => {
  it("สรุปยอดได้รับแล้ว ค้างรับ และแยกลูกค้า เรียงค้างมากสุดก่อน", () => {
    const rows = [
      whtReceivedRow("a", receipt({ receiptNo: "RE-1", totalWht: 300 }))!,
      whtReceivedRow("b", receipt({ receiptNo: "RE-2", customerId: "C2", customerName: "บริษัท บี จำกัด", lines: [{ whtRate: 3, whtBase: 30000, whtAmount: 900 }] }))!,
      whtReceivedRow("c", receipt({ receiptNo: "RE-3", whtCert: { certNo: "X1", receivedDate: "2026-11-15" } }))!,
    ];
    const s = summarizeWhtReceived(rows);
    expect(s).toMatchObject({ count: 3, whtBase: 50000, whtAmount: 1500, receivedCount: 1, receivedAmount: 300, pendingCount: 2, pendingAmount: 1200 });
    expect(s.byCustomer.map((c) => [c.customerId, c.whtAmount, c.pendingAmount, c.pendingCount])).toEqual([
      ["C2", 900, 900, 1],
      ["C1", 600, 300, 1],
    ]);
  });

  it("ยอดรวมไม่เพี้ยนจากทศนิยม", () => {
    const rows = Array.from({ length: 10 }, (_, i) => whtReceivedRow(`r${i}`, receipt({ receiptNo: `RE-${i}`, lines: [{ whtRate: 3, whtBase: 3.33, whtAmount: 0.1 }] }))!);
    expect(summarizeWhtReceived(rows).whtAmount).toBe(1);
  });
});

describe("validateWhtCert", () => {
  it("ตรวจเลขที่และวันที่", () => {
    expect(validateWhtCert({ certNo: "50T-1", receivedDate: "2026-11-20" }, "2026-11-10", "2026-12-02")).toBeNull();
    expect(validateWhtCert({ certNo: "", receivedDate: "2026-11-20" }, "2026-11-10", "2026-12-02")).toBe("กรุณาระบุเลขที่หนังสือรับรอง");
    expect(validateWhtCert({ certNo: "x".repeat(61), receivedDate: "2026-11-20" }, "", "")).toContain("ยาวเกิน");
    expect(validateWhtCert({ certNo: "A", receivedDate: "2026-02-30" }, "", "")).toBe("วันที่ได้รับหนังสือไม่ถูกต้อง");
    expect(validateWhtCert({ certNo: "A", receivedDate: "2026-11-01" }, "2026-11-10", "2026-12-02")).toContain("ไม่ก่อนวันที่รับชำระ");
    expect(validateWhtCert({ certNo: "A", receivedDate: "2026-12-03" }, "2026-11-10", "2026-12-02")).toContain("อนาคต");
  });
});

describe("validateRange", () => {
  it("ช่วงวันที่ไม่เกิน 1 ปี", () => {
    expect(validateRange("2026-01-01", "2026-12-31")).toBeNull();
    expect(validateRange("2026-01-01", "2027-01-03")).toBe("ช่วงวันที่ต้องไม่เกิน 1 ปี");
    expect(validateRange("2026-12-01", "2026-11-01")).toContain("ไม่หลัง");
    expect(validateRange("2026-13-01", "2026-12-01")).toBe("ช่วงวันที่ไม่ถูกต้อง");
  });
});
