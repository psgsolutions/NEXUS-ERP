import { describe, expect, it } from "vitest";
import { LOADING_SNAP, sharedView, type RealtimeSnap } from "@/lib/realtime-store";
import { opportunityRow, salesRow } from "@/lib/sales-rows";
import { mergeStockMovements } from "@/lib/stock-movement-list";
import { limit, orderBy, where } from "firebase/firestore";

const TZ = "Asia/Bangkok";
const snap = (n: number): RealtimeSnap => ({ data: [n], loading: false, error: null });
const none = () => undefined;

describe("sharedView", () => {
  it("กลุ่มเดิมเปลี่ยนจำนวนที่โหลด แสดงชุดเดิมไว้ก่อน", () => {
    expect(sharedView({ key: "a|300", group: "a", snap: snap(1) }, "a|600", "a", none).data).toEqual([1]);
  });
  it("คนละบริษัทหรือคนละสินค้า ไม่แสดงข้อมูลเดิม", () => {
    expect(sharedView({ key: "a|300", group: "a", snap: snap(1) }, "b|300", "b", none)).toBe(LOADING_SNAP);
  });
  it("มีชุดที่เก็บไว้แล้ว ใช้ทันที · ไม่มี path = ยังไม่โหลด", () => {
    expect(sharedView({ key: "", group: "", snap: LOADING_SNAP }, "a", "a", () => snap(2)).data).toEqual([2]);
    expect(sharedView({ key: "a", group: "a", snap: snap(1) }, "", "", none)).toBe(LOADING_SNAP);
  });
});

it("key ของ query แยกตามบริษัท การเรียง และจำนวนจริง", () => {
  const k = (c: string, n: number, f = "createdAt") => JSON.stringify([where("companyId", "==", c), orderBy(f, "desc"), limit(n)]);
  expect(new Set([k("a", 20), k("b", 20), k("a", 300), k("a", 20, "timestamp")]).size).toBe(4);
});

describe("salesRow", () => {
  it("docId เป็น ID จริงแม้ข้อมูลมีช่อง id/docId ของตัวเอง", () => {
    const r = salesRow("invoices", "REAL", { id: "OLD", docId: "X", invoiceNo: "INV-1", grandTotal: 1070, dueDate: "2026-12-31", paymentStatus: "partial" }, TZ);
    expect(r).toMatchObject({ docId: "REAL", id: "INV-1", total: "฿1,070.00", dueDate: "2026-12-31", status: "partial", date: "-" });
  });
  it("ยกเลิกแล้วต้องเป็นยกเลิกแม้จ่ายแล้ว · มัดจำแสดงเลขใบสั่งขาย", () => {
    expect(salesRow("invoices", "a", { status: "Cancelled", paymentStatus: "paid" }, TZ).status).toBe("cancelled");
    expect(salesRow("receipts", "a", { docKind: "deposit", salesOrderNo: "SO-1" }, TZ).invoiceId).toBe("มัดจำ · SO-1");
  });
  it("โอกาสขายใช้ค่าเริ่มต้นเมื่อไม่มีข้อมูล", () => {
    expect(opportunityRow("o1", { customer: "ก" })).toMatchObject({ id: "o1", customerName: "ก", projectValue: 0 });
  });
});

it("รวมประวัติสต็อกสองแหล่ง ใหม่สุดก่อน และจำกัดจำนวน", () => {
  const rows = mergeStockMovements([{ docId: "l", data: { createdAt: "2026-12-01T00:00:00Z" } }], [{ docId: "e", data: { timestamp: { seconds: 1_800_000_000 } } }, { docId: "old", data: { timestamp: "2020-01-01" } }], 2);
  expect(rows.map((r) => r.id)).toEqual(["e", "l"]);
  expect(rows[0].fromLocation).toBe("EXTERNAL");
});
