import { NextResponse } from "next/server";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { can } from "@/lib/permissions";
import { agingSummary, cashBalance, payableRows, profitOverview, receivableRows } from "@/lib/executive-metrics";
import { normalizePoStatus } from "@/lib/procurement-status";
import { quotationStage } from "@/lib/quotation-status";
import { getCompanySettings } from "@/lib/company-settings.server";
import { addMonths, thisMonthIn, todayIn } from "@/lib/datetime";
import { roundBaht } from "@/lib/money";
import { cashCalendar, taxDue, topSales } from "@/lib/dashboard-cards";
import { buildWhtRecords, computePP30 } from "@/lib/tax-calc";
import { salesProfit } from "@/lib/management-reports";
import { getRecords } from "@/lib/master-store.server";

/**
 * [API-SERVER] ภาพรวมการเงินสำหรับผู้บริหาร
 * Endpoint: POST /api/reports/executive  { companyId }
 * - เฉพาะผู้มีสิทธิ์ dashboard:executive
 * - คำนวณที่ server จากข้อมูลจริง: เงินสด/เงินฝาก ลูกหนี้ เจ้าหนี้ (แยกอายุหนี้) รายได้-ค่าใช้จ่าย-กำไร 12 เดือน และงานที่รอเป็นรายได้/รายจ่าย
 * - การ์ดเพิ่ม (ส่ง include: [...] เฉพาะที่ต้องการ เพราะอ่านข้อมูลเพิ่ม):
 *    "cashCalendar" ปฏิทินกระแสเงินสด 8 สัปดาห์ (ลูกหนี้/เจ้าหนี้ตามวันครบกำหนด + เงินคงเหลือคาดการณ์)
 *    "taxDue" ภาษีงวดก่อนที่ต้องยื่น (ภ.พ.30, ภ.ง.ด.3, ภ.ง.ด.53) กำหนดยื่น และยื่นแล้วหรือยัง
 *    "topSales" ยอดขายเดือนนี้ 5 อันดับแรก รายลูกค้าและรายสินค้า
 */

const r2 = roundBaht;
const CARDS = ["cashCalendar", "taxDue", "topSales"] as const;
const num = (v: any) => Number(v) || 0;
const live = (x: any) => x.isDeleted !== true && x.isSample !== true && String(x.status || "").toLowerCase() !== "cancelled";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = String(body.companyId || "").trim();
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const apiUser = await requireApiUser(request, companyId);
    if (!can(apiUser.roles, "dashboard:executive")) throw new ApiAuthError(403, "แดชบอร์ดผู้บริหารเปิดได้เฉพาะผู้บริหาร");

    const col = (c: string) => adminDb.collection(`companies/${companyId}/${c}`).get().then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() } as any)));
    // สมุดรายวันอยู่ใต้บริษัทที่เดียว (root journal_entries ว่างแล้ว ตรวจ 2026-10-30)
    const [journals, invoices, expenses, quotations, salesOrders, purchaseOrders] = await Promise.all([
      col("journal_entries"),
      col("invoices"),
      col("expenses"),
      col("quotations"),
      col("sales_orders"),
      col("purchase_orders"),
    ]);
    const allJournals = journals;
    const now = Date.now();
    const include = new Set((Array.isArray(body.include) ? body.include : []).map(String).filter((c: string) => (CARDS as readonly string[]).includes(c)));
    const cards: Record<string, unknown> = {};
    if (include.size) {
      const { timezone } = await getCompanySettings(companyId);
      const today = todayIn(timezone, now);
      const month = thisMonthIn(timezone, now);
      if (include.has("cashCalendar")) {
        cards.cashCalendar = cashCalendar(cashBalance(allJournals).total, receivableRows(invoices), payableRows(expenses), today, timezone);
      }
      if (include.has("taxDue")) {
        const period = addMonths(month, -1);
        const wht = await col("withholding_taxes");
        const supplierIds = Array.from(new Set(wht.map((w: any) => w.supplierId).filter(Boolean).map(String)));
        const taxIds = new Map(Array.from((await getRecords("suppliers", companyId, supplierIds)).entries()).map(([id, d]) => [id, String(d.taxId || d.tax_id || "")]));
        const docs = wht.map((w: any) => ({ id: w.id, data: w }));
        const locks = await adminDb.getAll(...(["VAT30", "PND3", "PND53"] as const).map((t) => adminDb.doc(`companies/${companyId}/tax_filing_locks/${companyId}_${t}_${period}`)));
        const filed = (i: number) => locks[i].exists;
        const pp30 = computePP30(companyId, period, allJournals, invoices);
        const pnd = (t: "PND3" | "PND53") => buildWhtRecords(docs, taxIds, period, t);
        const p3 = pnd("PND3"), p53 = pnd("PND53");
        cards.taxDue = [
          taxDue("VAT30", period, pp30.netVatPayable, pp30.journalCount, filed(0), today),
          taxDue("PND3", period, p3.reduce((s, r) => s + r.whtAmount, 0), p3.length, filed(1), today),
          taxDue("PND53", period, p53.reduce((s, r) => s + r.whtAmount, 0), p53.length, filed(2), today),
        ];
      }
      if (include.has("topSales")) {
        const notes = await col("cndn");
        const from = `${month}-01`, to = `${month}-31`;
        cards.topSales = {
          month,
          byCustomer: topSales(salesProfit(invoices, notes, from, to, "customer").rows),
          byProduct: topSales(salesProfit(invoices, notes, from, to, "product").rows),
        };
      }
    }

    const profit = profitOverview(allJournals, now);
    const thisMonth = profit.months[profit.months.length - 1];
    const draftJournals = allJournals.filter((j: any) => live(j) && String(j.status || "").toLowerCase() === "draft").length;

    // งานที่จะกลายเป็นรายได้/รายจ่าย
    const openQuotes = quotations.filter((q: any) => live(q) && ["pending", "sent", "draft"].includes(quotationStage(q)));
    const openSOs = salesOrders.filter((s: any) => live(s) && !["COMPLETED", "CANCELLED"].includes(String(s.status || "").toUpperCase()) && !s.invoiceNo);
    const pendingPOs = purchaseOrders.filter((p: any) => live(p) && normalizePoStatus(p.status) === "PENDING_APPROVAL");
    const openPOs = purchaseOrders.filter((p: any) => live(p) && ["APPROVED", "PARTIAL_RECEIVED"].includes(normalizePoStatus(p.status)) && !p.expenseId);
    const sum = (rows: any[], f: (x: any) => number) => r2(rows.reduce((s, x) => s + f(x), 0));

    return NextResponse.json({
      success: true,
      generatedAt: new Date(now).toISOString(),
      ...cards,
      cash: cashBalance(allJournals),
      profit: {
        months: profit.months,
        thisMonth: { label: thisMonth.label, revenue: thisMonth.revenue, expense: thisMonth.expense, profit: r2(thisMonth.revenue - thisMonth.expense) },
        ytdRevenue: profit.ytdRevenue,
        ytdExpense: profit.ytdExpense,
        ytdProfit: profit.ytdProfit,
        draftJournals,
      },
      receivables: agingSummary(receivableRows(invoices), now),
      payables: agingSummary(payableRows(expenses), now),
      pipeline: {
        quotations: { count: openQuotes.length, amount: sum(openQuotes, (q) => num(q.grandTotal ?? q.totalAmount)) },
        salesOrders: { count: openSOs.length, amount: sum(openSOs, (s) => num(s.grandTotal ?? s.totalAmount)) },
        purchasePending: { count: pendingPOs.length, amount: sum(pendingPOs, (p) => num(p.totalAmount)) },
        purchaseOpen: { count: openPOs.length, amount: sum(openPOs, (p) => num(p.totalAmount)) },
      },
    });
  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("[EXECUTIVE_REPORT_ERROR]:", error);
    return NextResponse.json({ success: false, error: "โหลดข้อมูลผู้บริหารไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
  }
}
