import { describe, expect, it } from "vitest";
import { isValidThaiTaxId } from "@/lib/party-identity";
import { newSellingCostLine, nextSellingCostStatus, normalizeSellingCosts, sellingCostErrors, sellingCostSummary, type SellingCostLine } from "@/lib/selling-costs";

/** เลขผู้เสียภาษีทดสอบที่ผ่านสูตรตรวจหลักสุดท้าย */
const taxId = (prefix12: string) => Array.from({ length: 10 }, (_, d) => prefix12 + d).find(isValidThaiTaxId)!;
const BROKER_TAX = taxId("010553600031");

const quote = {
  taxType: "EXCLUSIVE", vatRate: 7,
  lines: [{ qty: 1, unitPrice: 100000, costPrice: 70000 }, { qty: 1, unitPrice: 50000, costPrice: 1, isOptional: true }, { itemType: "GROUP_HEADER" }],
};
const staff = (o: Partial<SellingCostLine> = {}) => ({ ...newSellingCostLine("a"), payeeId: "U1", payeeName: "สมชาย", value: 10, ...o });
const broker = (o: Partial<SellingCostLine> = {}) => ({
  ...newSellingCostLine("b", "BROKER_FEE", [0, 1, 3, 5]), payeeName: "บจก. นายหน้า", payeeTaxId: BROKER_TAX, value: 5000, agreementRef: "AG-1", declared: true, ...o,
});

describe("ยอดค่าใช้จ่ายการขาย", () => {
  it("คิดจากกำไรหรือยอดก่อน VAT ไม่นับรายการทางเลือก และหักจากกำไร", () => {
    const s = sellingCostSummary([staff(), staff({ id: "c", basis: "PCT_REVENUE", value: 1 }), broker()], quote);
    expect(s).toMatchObject({ revenue: 100000, cost: 70000, grossProfit: 30000, grossProfitPercent: 30, total: 9000, netProfit: 21000, netProfitPercent: 21, warning: null });
    expect(s.lines.map((l) => l.amount)).toEqual([3000, 1000, 5000]);
    expect(s.lines[2]).toMatchObject({ whtAmount: 150, netPay: 4850 });
    expect(s.byPayee).toEqual([expect.objectContaining({ key: "U1", amount: 4000 }), expect.objectContaining({ amount: 5000, netPay: 4850 })]);
  });
  it("ใบราคารวม VAT ถอด VAT ก่อน และหักส่วนลดท้ายบิล", () => {
    const s = sellingCostSummary([staff({ basis: "PCT_REVENUE" })], {
      taxType: "INCLUSIVE", vatRate: 7, lines: [{ qty: 1, unitPrice: 11700, costPrice: 5000 }], docDiscountType: "AMOUNT", docDiscountValue: 1000,
    });
    expect(s).toMatchObject({ revenue: 10000, total: 1000, netProfit: 4000 });
  });
  it("ใบที่ขาดทุน: % ของกำไร = 0 · จ่ายเกินกำไร = เตือน", () => {
    expect(sellingCostSummary([staff()], { ...quote, lines: [{ qty: 1, unitPrice: 10, costPrice: 20 }] }).total).toBe(0);
    expect(sellingCostSummary([broker({ value: 40000 })], quote).warning).toContain("ขาดทุน");
  });
});

describe("ตรวจผู้รับเงิน", () => {
  const customer = { id: "C1", name: "บริษัท ลูกค้า จำกัด", taxId: taxId("010554200001"), contactNames: ["คุณ วิภา ใจดี"] };
  it("รายการครบถ้วนผ่าน", () => expect(sellingCostErrors([staff(), broker()], customer)).toEqual({}));
  it.each([
    [staff({ payeeId: "" }), "เลือกพนักงาน"],
    [staff({ value: 0 }), "มากกว่า 0"],
    [staff({ value: 101 }), "ไม่เกิน 100"],
    [broker({ agreementRef: "" }), "ข้อตกลง"],
    [broker({ payeeTaxId: "" }), "เลขผู้เสียภาษี"],
    [broker({ payeeTaxId: "123" }), "13 หลัก"],
    [broker({ payeeTaxId: customer.taxId }), "เงินคืนลูกค้า"],
    [broker({ payeeName: "วิภา ใจดี" }), "ผู้ติดต่อของลูกค้า"],
    [broker({ declared: false }), "คำรับรอง"],
  ])("ไม่ผ่าน: %#", (line, message) => expect(Object.values(sellingCostErrors([line], customer))[0]).toContain(message));
  it("ประเภทที่ไม่รู้จักบันทึกไม่ได้ และล้างฟิลด์ที่ไม่เกี่ยวกับประเภท", () => {
    const [other] = normalizeSellingCosts([{ type: "OTHER", value: 1 }]);
    expect(sellingCostErrors([other])[other.id]).toContain("ประเภท");
    expect(normalizeSellingCosts([{ type: "STAFF_COMMISSION", whtRate: 3, payeeTaxId: "1" }])[0]).toMatchObject({ whtRate: 0, payeeTaxId: "" });
  });
});

describe("สถานะอนุมัติ", () => {
  const prev = { status: "APPROVED", approvedTotal: 3000, lines: [{ ...staff(), amount: 3000 }] };
  it("คงอนุมัติเมื่อรายการเดิมและยอดไม่เพิ่ม", () => {
    expect(nextSellingCostStatus(prev, [staff()], 3000)).toBe("APPROVED");
    expect(nextSellingCostStatus(prev, [staff()], 2500)).toBe("APPROVED");
  });
  it("ยอดเพิ่ม รายการเปลี่ยน หรือใหม่ ต้องอนุมัติ", () => {
    expect(nextSellingCostStatus(prev, [staff()], 3000.01)).toBe("PENDING");
    expect(nextSellingCostStatus(prev, [staff({ payeeId: "U2" })], 3000)).toBe("PENDING");
    expect(nextSellingCostStatus(null, [staff()], 1)).toBe("PENDING");
    expect(nextSellingCostStatus(prev, [], 0)).toBe("NONE");
  });
});
