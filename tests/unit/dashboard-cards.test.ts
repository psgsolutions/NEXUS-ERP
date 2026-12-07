import { describe, expect, it } from "vitest";
import { cashCalendar, taxDue, topSales } from "@/lib/dashboard-cards";
import { startOfDayMs } from "@/lib/datetime";

const TZ = "Asia/Bangkok";
const due = (d: string) => startOfDayMs(d, TZ) + 10 * 3600e3;

describe("cashCalendar", () => {
  const today = "2026-12-02";
  const ar = [
    { name: "A", outstanding: 1000, dueMs: due("2026-11-20") }, // เกินกำหนด
    { name: "B", outstanding: 5000.5, dueMs: due("2026-12-02") }, // สัปดาห์ 1 (วันนี้)
    { name: "C", outstanding: 2000, dueMs: due("2026-12-09") }, // สัปดาห์ 2 (วันแรก)
    { name: "D", outstanding: 700, dueMs: 0 }, // ไม่ระบุวัน
    { name: "E", outstanding: 9999, dueMs: due("2027-03-01") }, // เกินช่วง
    { name: "F", outstanding: 0, dueMs: due("2026-12-03") }, // ไม่มียอดค้าง
  ];
  const ap = [
    { name: "X", outstanding: 3000.25, dueMs: due("2026-12-08") }, // สัปดาห์ 1 (วันสุดท้าย)
    { name: "Y", outstanding: 400, dueMs: due("2026-10-01") }, // เกินกำหนด
  ];
  const r = cashCalendar(10000, ar, ap, today, TZ, 4);

  it("แบ่งช่วงเกินกำหนด / รายสัปดาห์ / ไม่ระบุวัน", () => {
    expect(r.weeks.map((w) => w.key)).toEqual(["overdue", "2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23", "nodate"]);
    expect(r.weeks[0]).toMatchObject({ inflow: 1000, outflow: 400, net: 600, projected: 10600, inCount: 1, outCount: 1 });
    expect(r.weeks[1]).toMatchObject({ start: "2026-12-02", end: "2026-12-08", inflow: 5000.5, outflow: 3000.25, net: 2000.25, projected: 12600.25 });
    expect(r.weeks[2]).toMatchObject({ inflow: 2000, projected: 14600.25 });
    expect(r.weeks[5]).toMatchObject({ inflow: 700, projected: 0 });
  });
  it("ยอดคงเหลือคาดการณ์ไม่รวมรายการไม่ระบุวันและเกินช่วง", () => {
    expect(r.closing).toBe(14600.25);
  });
});

describe("taxDue", () => {
  it("ภ.พ.30 ยื่นวันที่ 15 (อินเทอร์เน็ต 23) ของเดือนถัดไป", () => {
    expect(taxDue("VAT30", "2026-11", 1234.5, 10, false, "2026-12-02")).toEqual({
      form: "VAT30", label: "ภ.พ.30", period: "2026-11", amount: 1234.5, count: 10, dueDate: "2026-12-15", eDueDate: "2026-12-23", filed: false, daysLeft: 21,
    });
  });
  it("ภ.ง.ด.53 ข้ามปี และนับวันเลยกำหนดติดลบ", () => {
    const t = taxDue("PND53", "2026-12", 300, 2, true, "2027-01-20");
    expect(t).toMatchObject({ dueDate: "2027-01-07", eDueDate: "2027-01-15", filed: true, daysLeft: -5 });
  });
});

describe("topSales", () => {
  const row = (key: string, revenue: number) => ({ key, name: key, docs: 1, qty: 1, revenue, cost: 0, profit: revenue, margin: 100, costMissing: false });
  it("ตัด N อันดับ และรวมที่เหลือ", () => {
    const r = topSales([row("a", 100.1), row("b", 300), row("c", 50.2), row("d", 200)], 2);
    expect(r.top.map((x) => x.key)).toEqual(["b", "d"]);
    expect(r.others).toBe(150.3);
    expect(r.total).toBe(650.3);
  });
});
