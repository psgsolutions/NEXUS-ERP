/**
 * แปลงเอกสารขายจากฐานข้อมูลเป็นแถวในตารางหน้า "งานขาย" (ย้ายออกจากหน้าจอ · ไม่มีข้อมูลจำลอง)
 * ข้อมูลดิบอยู่ก่อน ค่าที่จัดรูปแบบแล้ววางทับ · docId = ID จริงของเอกสาร (ใช้ลบ/อ้างอิง), id = เลขเอกสารที่แสดง
 */
import { docDateKey, todayIn } from "@/lib/datetime";
import { quotationCanDelete, quotationStage, quotationValidUntil } from "@/lib/quotation-status";

export const toMoney = (n: any): string => `฿${Number(n || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const firstOf = (d: any, keys: string[]) => keys.map(k => d[k]).find(v => v !== undefined && v !== null && v !== "");

export const SALES_LIST_LABEL = { quotations: "ใบเสนอราคา", sales_orders: "ใบสั่งขาย", invoices: "ใบแจ้งหนี้", receipts: "ใบเสร็จ", billing_notes: "ใบวางบิล", cndn: "ใบลดหนี้/เพิ่มหนี้" } as const;
export type SalesListKind = keyof typeof SALES_LIST_LABEL;

const display = (kind: SalesListKind, d: any, timezone: string): Record<string, any> => {
  const toDateStr = (v: any) => docDateKey(v, timezone) || "-";
  switch (kind) {
    case "quotations": return {
      id: firstOf(d, ["documentNo", "quotationNo", "quoteNo", "quoteId"]) || "-",
      title: firstOf(d, ["projectName", "subject", "title"]) || "-",
      value: toMoney(firstOf(d, ["grandTotal", "totalRevenue", "netTotal"])),
      status: d.status || "DRAFT",
      stage: quotationStage(d, todayIn(timezone)),
      validUntil: quotationValidUntil(d),
      canDelete: quotationCanDelete(d),
    };
    case "sales_orders": return {
      id: firstOf(d, ["documentNo", "soId", "soNo", "orderNo", "orderId"]) || "-",
      date: toDateStr(firstOf(d, ["convertedAt", "date", "createdAt"])),
      total: toMoney(firstOf(d, ["grandTotal", "totalRevenue", "totalAmount", "netTotal"])),
      status: d.status || "Pending",
    };
    case "invoices": return {
      id: firstOf(d, ["invoiceNo", "documentNo", "docNumber", "invNo"]) || "-",
      soId: firstOf(d, ["orderRefNo", "soId"]) || "-",
      date: toDateStr(firstOf(d, ["issueDate", "issuedAt", "createdAt"])),
      dueDate: toDateStr(d.dueDate),
      total: toMoney(firstOf(d, ["grandTotal", "totalRevenue", "totalAmount"])),
      status: String(d.status || "").toLowerCase() === "cancelled" ? "cancelled" : d.paymentStatus === "paid" || d.status === "Paid" ? "paid" : d.paymentStatus === "partial" ? "partial" : "pending",
      isSample: !!d.isSample,
      refundDue: Number(d.refundDue) || 0,
      replacedByNo: d.replacedByNo || "",
    };
    case "receipts": return {
      id: firstOf(d, ["receiptNo", "documentNo", "docNumber"]) || "-",
      invoiceId: d.docKind === "deposit"
        ? `มัดจำ · ${firstOf(d, ["salesOrderNo", "salesOrderId"]) || "-"}`
        : firstOf(d, ["invoiceNo", "invoiceRefNo", "invoiceId"]) || "-",
      docKind: d.docKind || "",
      date: toDateStr(firstOf(d, ["paymentDate", "createdAt"])),
      total: toMoney(firstOf(d, ["amount", "grandTotal", "totalAmount", "totalRevenue"])),
      status: String(d.status || "").toLowerCase() === "cancelled" ? "cancelled" : "paid",
    };
    case "billing_notes": return {
      id: firstOf(d, ["billingNoteNo", "documentNo", "docNumber", "billingNo"]) || "-",
      date: toDateStr(firstOf(d, ["issueDate", "createdAt"])),
      dueDate: toDateStr(d.dueDate),
      total: toMoney(firstOf(d, ["totalAmount", "grandTotal"])),
      status: d.status === "paid" || d.status === "Paid" ? "Paid" : "Pending",
    };
    case "cndn": return {
      id: firstOf(d, ["documentNo", "cndnNo", "docNumber"]) || "-",
      date: toDateStr(firstOf(d, ["issueDate", "createdAt"])),
      total: toMoney(firstOf(d, ["totalAmount", "grandTotal"])),
      type: d.type || "CN",
      invoiceNo: d.invoiceNo || d.refInvoiceId || "-",
      reason: d.reason || "",
      status: d.status || "issued",
      cancellable: !!d.invoiceDocId && !d.isSample,
    };
  }
};

export function salesRow(kind: SalesListKind, docId: string, d: any, timezone: string): any {
  return { ...d, docId, customerNameRaw: firstOf(d, ["customerName", "customerId", "customer"]) || "", ...display(kind, d, timezone) };
}

export const opportunityRow = (docId: string, d: any): any => ({
  id: docId,
  customerName: d.customerName || d.customer || "Unknown",
  projectValue: d.projectValue || d.value || 0,
  lastContact: d.lastContact || "ไม่ทราบ",
  aiScore: d.aiScore || d.score || 0,
  sentiment: d.sentiment || "Neutral",
  nextStep: d.nextStep || "N/A",
  ...d,
});
