import { useMemo } from "react";
import { limit, orderBy } from "firebase/firestore";
import { useSharedDocs } from "@/hooks/useSharedDocs";
import { opportunityRow, SALES_LIST_LABEL, salesRow, type SalesListKind } from "@/lib/sales-rows";

/** max = 0 โหลดครบทุกใบ */
function useList(companyId: string | null | undefined, kind: SalesListKind, timezone: string, max: number) {
  const { docs, size, loading, error } = useSharedDocs(companyId ? `companies/${companyId}/${kind}` : "", max ? [orderBy("createdAt", "desc"), limit(max)] : [], true);
  const rows = useMemo(() => docs.map((x) => salesRow(kind, x.docId, x.data, timezone)), [docs, kind, timezone]);
  return { rows, loading, truncated: max > 0 && size >= max, failed: error ? SALES_LIST_LABEL[kind] : "" };
}

/** รายการเอกสารของหน้า "งานขาย": ล่าสุด listLimit ใบต่อประเภท · ใบแจ้งหนี้โหลดครบเพราะใช้นับยอดค้างชำระ */
export function useSalesLists(companyId: string | null | undefined, timezone: string, listLimit: number) {
  const quotations = useList(companyId, "quotations", timezone, listLimit);
  const orders = useList(companyId, "sales_orders", timezone, listLimit);
  const invoices = useList(companyId, "invoices", timezone, 0);
  const receipts = useList(companyId, "receipts", timezone, listLimit);
  const billingNotes = useList(companyId, "billing_notes", timezone, listLimit);
  const cndn = useList(companyId, "cndn", timezone, listLimit);
  const { docs: oppDocs, loading: oppLoading } = useSharedDocs(companyId ? `companies/${companyId}/opportunities` : "");
  const opportunities = useMemo(() => oppDocs.map((x) => opportunityRow(x.docId, x.data)), [oppDocs]);
  const all = [quotations, orders, invoices, receipts, billingNotes, cndn];
  return {
    quotations: quotations.rows, orders: orders.rows, invoices: invoices.rows, receipts: receipts.rows, billingNotes: billingNotes.rows, cndn: cndn.rows, opportunities,
    /** โหลดครั้งแรกของแต่ละรายการ (แสดงโครงร่างแทนข้อความ "ไม่มีข้อมูล") */
    loading: { quotations: quotations.loading, orders: orders.loading, invoices: invoices.loading, receipts: receipts.loading, billingNotes: billingNotes.loading, cndn: cndn.loading, opportunities: oppLoading },
    truncated: all.some((l) => l.truncated),
    loadErrors: all.map((l) => l.failed).filter(Boolean),
  };
}
