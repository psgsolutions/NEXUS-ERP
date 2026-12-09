"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { where } from "firebase/firestore";
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Clock,
  FileText,
  Landmark,
  Loader2,
  Printer,
  Smartphone,
  Wallet,
} from "lucide-react";
import { DocumentPdfModal } from "@/components/documents/DocumentPdfViewer";
import { BankPaymentFields, bankError, bankPayload, emptyBank } from "@/components/finance/BankPaymentFields";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import {
  GlassCard,
  NexusSearchInput,
  NexusTable,
  NexusTableCell,
  NexusTableRow,
  PillButton,
  PillInput,
  PillSelect,
  PillTabs,
  StatusBadge,
  Toast,
  cn,
} from "@/components/ui/Base";
import { SmartSelect } from "@/components/ui/SmartComponents";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useRealtimeDocument } from "@/hooks/useRealtimeDocument";
import { apiFetch } from "@/lib/api-client";
import {
  displayYear,
  formatAmount,
  resolveCompanySettings,
  type CalendarSystem as CalendarMode,
} from "@/lib/company-settings";
import { todayIn } from "@/lib/datetime";
import {
  depositAmounts,
  depositRoom,
  openDeposits,
  salesOrderTotals,
  sumDeposits,
} from "@/lib/deposits";
import { fromSatang, percentOfSatang, toSatang } from "@/lib/money";
import { can } from "@/lib/permissions";

type FilterTab = "all" | "open" | "applied" | "cancelled";
type PayMethod = "TRANSFER" | "EWALLET" | "CHEQUE" | "CASH";

/** สถานะใบสั่งขายที่ยังรับมัดจำได้ ตามที่ API เขียนจริง (Draft/Confirmed จากหน้าสร้าง, DELIVERED จากการส่งของ) */
const OPEN_SO_STATUSES = ["Draft", "DRAFT", "Confirmed", "CONFIRMED", "DELIVERED"];

const METHODS: { id: PayMethod; label: string; icon: React.ReactNode }[] = [
  { id: "TRANSFER", label: "โอนเงิน", icon: <Landmark size={14} /> },
  { id: "EWALLET", label: "e-Wallet", icon: <Smartphone size={14} /> },
  { id: "CHEQUE", label: "เช็ค", icon: <FileText size={14} /> },
  { id: "CASH", label: "เงินสด", icon: <Banknote size={14} /> },
];

function formatDateKey(dateKey: string, calendar: CalendarMode): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "-";
  const [y, m, d] = dateKey.split("-").map(Number);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${displayYear(y, calendar)}`;
}

export default function SalesDepositsPageWrapper() {
  return (
    <Suspense fallback={<div className="p-10 text-white/40 text-[14px]">กำลังโหลดรายการเงินมัดจำ...</div>}>
      <SalesDepositsPage />
    </Suspense>
  );
}

function SalesDepositsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetSoId = searchParams?.get("so") || "";

  const { companyId, roles } = useAuth();
  const canCreate = can(roles, "finance:edit") || can(roles, "sales:billing");

  const { data: companyDoc } = useRealtimeDocument<any>(companyId ? `companies/${companyId}` : null);
  const settings = useMemo(() => resolveCompanySettings(companyDoc), [companyDoc]);
  const today = useMemo(() => todayIn(settings.timezone), [settings.timezone]);
  const money = useCallback((n: number) => formatAmount(n, settings.locale), [settings.locale]);
  const fmtDate = useCallback((d: string) => formatDateKey(d, settings.calendar), [settings.calendar]);

  // อ่านเฉพาะเอกสารมัดจำจาก receipts และใบสั่งขายของบริษัท
  const depositConstraints = useMemo(() => [where("docKind", "==", "deposit")], []);
  const { data: rawDeposits, loading: depositsLoading } = useRealtimeCollection<any>(
    companyId ? `companies/${companyId}/receipts` : "",
    depositConstraints,
    false
  );
  // โหลดเฉพาะใบสั่งขายที่ยังรับมัดจำได้ (ร่าง/อนุมัติ/ส่งของแล้ว) ไม่โหลดใบที่ออกใบกำกับหรือยกเลิกแล้ว เพื่อประหยัดโควตา
  const openOrderConstraints = useMemo(() => [where("status", "in", OPEN_SO_STATUSES)], []);
  const { data: openOrders } = useRealtimeCollection<any>(
    companyId ? `companies/${companyId}/sales_orders` : "",
    openOrderConstraints
  );
  // เปิดจากหน้าใบสั่งขาย (?so=): อ่านใบนั้นตรง ๆ ด้วย เผื่อสถานะรุ่นเก่าที่ไม่อยู่ในรายการข้างบน
  const { data: presetOrder } = useRealtimeDocument<any>(
    companyId && presetSoId && !presetSoId.includes("/") ? `companies/${companyId}/sales_orders/${presetSoId}` : null
  );
  const rawOrders = useMemo(() => {
    if (!presetOrder || presetOrder.companyId !== companyId || openOrders.some((o) => o.id === presetOrder.id)) return openOrders;
    return [...openOrders, presetOrder];
  }, [openOrders, presetOrder, companyId]);

  const deposits = useMemo(() => {
    return rawDeposits
      .filter((r) => r && r.isDeleted !== true && r.isSample !== true)
      .sort((a, b) => {
        const da = String(a.paymentDate || "");
        const db = String(b.paymentDate || "");
        return db.localeCompare(da) || String(b.receiptNo || b.id).localeCompare(String(a.receiptNo || a.id));
      });
  }, [rawDeposits]);

  // จัดกลุ่มมัดจำที่ยังไม่หักใบกำกับตาม salesOrderId เพื่อคำนวณยอดที่รับเพิ่มได้
  const openBySo = useMemo(() => {
    const grouped = new Map<string, { id: string; data: any }[]>();
    for (const r of deposits) {
      const soId = String(r.salesOrderId || "");
      if (!soId) continue;
      const list = grouped.get(soId) || [];
      list.push({ id: r.id, data: r });
      grouped.set(soId, list);
    }
    const out = new Map<string, ReturnType<typeof openDeposits>>();
    grouped.forEach((arr, key) => {
      out.set(key, openDeposits(arr));
    });
    return out;
  }, [deposits]);

  // ใบสั่งขายที่ยังรับมัดจำได้ (ไม่ยกเลิก ไม่ใช่ตัวอย่าง ยังไม่ออกใบกำกับภาษี และยังมียอดคงเหลือให้รับมัดจำ)
  const eligibleOrders = useMemo(() => {
    return rawOrders
      .filter((so) => {
        if (!so || so.isDeleted === true || so.isSample === true) return false;
        const st = String(so.status || "").toUpperCase();
        if (st === "CANCELLED" || st === "COMPLETED" || so.invoiceNo) return false;
        const totals = salesOrderTotals(so, settings.vatRate);
        if (totals.grandTotal <= 0) return false;
        const existing = openBySo.get(so.id) || [];
        return depositRoom(totals.grandTotal, existing) > 0;
      })
      .map((so) => {
        const soNo = String(so.documentNo || so.soId || so.orderId || so.id);
        const customerName = String(so.customerName || so.customerSnapshot?.name || so.customerId || "-");
        const totals = salesOrderTotals(so, settings.vatRate);
        const existing = openBySo.get(so.id) || [];
        const received = sumDeposits(existing);
        const room = depositRoom(totals.grandTotal, existing);
        return {
          id: so.id,
          soNo,
          customerName,
          totals,
          receivedGross: received.gross,
          room,
          raw: so,
        };
      })
      .sort((a, b) => b.soNo.localeCompare(a.soNo));
  }, [rawOrders, openBySo, settings.vatRate]);

  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [printDoc, setPrintDoc] = useState<{ id: string; title: string } | null>(null);

  // ฟอร์มรับเงินมัดจำ (ด้านขวา)
  const [salesOrderId, setSalesOrderId] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => todayIn());
  const [method, setMethod] = useState<PayMethod>("TRANSFER");
  const [bank, setBank] = useState(emptyBank);
  const [whtRate, setWhtRate] = useState<number>(0);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [createdReceipt, setCreatedReceipt] = useState<{ receiptNo: string; salesOrderNo: string; cash: number } | null>(null);
  const requestKey = useRef("");
  const [toast, setToast] = useState({ message: "", isVisible: false });

  // ตั้งค่าใบสั่งขายอัตโนมัติเมื่อเปิดจากลิงก์ ?so=...
  useEffect(() => {
    if (!presetSoId || salesOrderId) return;
    if (eligibleOrders.some((o) => o.id === presetSoId)) {
      setSalesOrderId(presetSoId);
    }
  }, [presetSoId, eligibleOrders, salesOrderId]);

  const selectedOrder = useMemo(
    () => eligibleOrders.find((o) => o.id === salesOrderId) || null,
    [eligibleOrders, salesOrderId]
  );

  const amountNum = Number(amountInput.replace(/,/g, "")) || 0;
  const preview = useMemo(() => {
    if (!selectedOrder || amountNum <= 0) return null;
    return depositAmounts(amountNum, selectedOrder.totals.vatType, settings.vatRate, whtRate);
  }, [selectedOrder, amountNum, settings.vatRate, whtRate]);

  const applyPercent = (pct: number) => {
    if (!selectedOrder) return;
    const baseTarget = pct === 100
      ? selectedOrder.room
      : Math.min(selectedOrder.room, fromSatang(percentOfSatang(toSatang(selectedOrder.totals.grandTotal), pct)));
    setAmountInput(baseTarget > 0 ? String(baseTarget) : "");
    setFormError("");
  };

  const handleCreateDeposit = async () => {
    if (!companyId || !canCreate) return;
    setFormError("");
    if (!selectedOrder) {
      setFormError("กรุณาเลือกใบสั่งขายที่ต้องการรับเงินมัดจำ");
      return;
    }
    if (!Number.isFinite(amountNum) || toSatang(amountNum) <= 0) {
      setFormError("กรุณาระบุยอดเงินมัดจำมากกว่า 0");
      return;
    }
    if (toSatang(amountNum) > toSatang(selectedOrder.room)) {
      setFormError(`ยอดมัดจำเกินยอดที่รับได้อีก (${money(selectedOrder.room)} บาท)`);
      return;
    }
    if (!paymentDate || paymentDate > today) {
      setFormError("วันที่รับเงินไม่ถูกต้องหรือเป็นวันในอนาคต");
      return;
    }
    const bErr = bankError(method, bank, "รับเงิน");
    if (bErr) {
      setFormError(bErr);
      return;
    }

    setSaving(true);
    try {
      if (!requestKey.current) requestKey.current = crypto.randomUUID();
      const res = await apiFetch("/api/sales/deposits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          action: "create",
          requestKey: requestKey.current,
          salesOrderId: selectedOrder.id,
          amount: amountNum,
          paymentDate,
          paymentMethod: method,
          ...bankPayload(method, bank),
          whtRate,
          reference: reference.trim(),
          note: note.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "บันทึกเงินมัดจำไม่สำเร็จ");
      }
      requestKey.current = "";
      setCreatedReceipt({ receiptNo: json.receiptNo, salesOrderNo: json.salesOrderNo, cash: json.cash });
      setToast({ message: `บันทึกใบรับเงินมัดจำ ${json.receiptNo} เรียบร้อยแล้ว`, isVisible: true });
      setAmountInput("");
      setReference("");
      setNote("");
      setWhtRate(0);
      if (json.remaining <= 0) {
        setSalesOrderId("");
      }
    } catch (e: any) {
      setFormError(e?.message || "บันทึกเงินมัดจำไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  // สรุปสถานะและรายการที่กรองแล้ว
  const counts = useMemo(() => {
    let open = 0;
    let applied = 0;
    let cancelled = 0;
    let openSatang = 0;
    let appliedSatang = 0;
    for (const r of deposits) {
      const st = String(r.status || "").toLowerCase();
      const gross = toSatang(r.depositGross ?? r.amount);
      if (st === "cancelled") {
        cancelled++;
      } else if (r.appliedInvoiceNo) {
        applied++;
        appliedSatang += gross;
      } else {
        open++;
        openSatang += gross;
      }
    }
    return {
      all: deposits.length,
      open,
      applied,
      cancelled,
      openAmount: fromSatang(openSatang),
      appliedAmount: fromSatang(appliedSatang),
      activeAmount: fromSatang(openSatang + appliedSatang),
    };
  }, [deposits]);

  const filteredDeposits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deposits.filter((r) => {
      const isCancelled = String(r.status || "").toLowerCase() === "cancelled";
      const isApplied = !isCancelled && Boolean(r.appliedInvoiceNo);
      const isOpen = !isCancelled && !isApplied;
      if (filterTab === "open" && !isOpen) return false;
      if (filterTab === "applied" && !isApplied) return false;
      if (filterTab === "cancelled" && !isCancelled) return false;
      if (!q) return true;
      return (
        String(r.receiptNo || r.id).toLowerCase().includes(q) ||
        String(r.salesOrderNo || "").toLowerCase().includes(q) ||
        String(r.customerName || "").toLowerCase().includes(q) ||
        String(r.appliedInvoiceNo || "").toLowerCase().includes(q)
      );
    });
  }, [deposits, filterTab, searchQuery]);

  const soOptions = useMemo(
    () =>
      eligibleOrders.map((o) => ({
        value: o.id,
        label: `${o.soNo} · ${o.customerName}`,
        description: `ยอดรวม ${money(o.totals.grandTotal)} · รับมัดจำได้อีก ${money(o.room)} บาท`,
      })),
    [eligibleOrders, money]
  );

  const header = (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/[0.02] border border-white/5 p-4 sm:p-5 rounded-3xl backdrop-blur-xl">
      <div className="flex items-center gap-3.5">
        <PillButton
          variant="glass"
          onClick={() => router.push("/sales?tab=receipts")}
          className="w-9 h-9 p-0 flex items-center justify-center shrink-0"
          aria-label="กลับหน้างานขาย"
        >
          <ArrowLeft size={18} />
        </PillButton>
        <div className="w-9 h-9 rounded-xl bg-nexus-teal/10 flex items-center justify-center text-nexus-teal border border-nexus-teal/20 shrink-0">
          <Wallet size={18} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight leading-none">
            ใบรับเงินมัดจำ / ใบกำกับภาษี
          </h1>
          <p className="text-[12px] text-white/60 font-medium mt-1.5 leading-none">
            รับเงินล่วงหน้าตามใบสั่งขาย ลงบัญชี 2151-00 และหักมัดจำอัตโนมัติเมื่อออกใบกำกับภาษี
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <PillButton
          variant="glass"
          className="h-9 px-4 text-[12px] font-bold"
          onClick={() => router.push("/sales/orders")}
        >
          ดูรายการใบสั่งขาย
        </PillButton>
      </div>
    </div>
  );

  const leftContent = (
    <div className="space-y-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillTabs
          tabs={[
            { id: "all", label: `ทั้งหมด (${counts.all})`, icon: <Wallet size={14} /> },
            { id: "open", label: `รอหักใบกำกับ (${counts.open})`, icon: <Clock size={14} /> },
            { id: "applied", label: `หักแล้ว (${counts.applied})`, icon: <CheckCircle2 size={14} /> },
            { id: "cancelled", label: `ยกเลิก (${counts.cancelled})`, icon: <AlertTriangle size={14} /> },
          ]}
          activeTab={filterTab}
          onTabChange={(id) => setFilterTab(id as FilterTab)}
        />
      </div>

      <NexusSearchInput
        placeholder="ค้นหาเลขใบรับเงินมัดจำ, ใบสั่งขาย, ชื่อลูกค้า หรือใบกำกับภาษีที่หัก..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        className="w-full"
      />

      <GlassCard accentColor="teal" className="p-0 overflow-hidden">
        <div className="px-5 py-3.5 bg-white/[0.04] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="px-2 py-0.5 rounded-full bg-nexus-teal/15 border border-nexus-teal/30 text-[11px] font-mono font-bold text-nexus-teal">
              01
            </span>
            <h2 className="text-[14px] font-bold text-white">รายการใบรับเงินมัดจำ</h2>
          </div>
          <span className="text-[12px] text-white/50">แสดง {filteredDeposits.length} รายการ</span>
        </div>

        <div className="p-2 overflow-x-auto custom-scrollbar">
          {depositsLoading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-[14px] text-white/50">
              <Loader2 size={18} className="animate-spin text-nexus-teal" />
              <span>กำลังโหลดรายการเงินมัดจำ...</span>
            </div>
          ) : (
            <NexusTable
              headers={[
                "วันที่รับเงิน",
                "เลขที่เอกสาร",
                "ใบสั่งขาย",
                "ลูกค้า",
                "ยอดมัดจำรวม",
                "รับเงินสุทธิ",
                "สถานะ",
                "จัดการ",
              ]}
              itemCount={filteredDeposits.length}
            >
              {filteredDeposits.length === 0 ? (
                <NexusTableRow>
                  <NexusTableCell colSpan={8} className="text-center py-14 text-white/40 text-[14px]">
                    ยังไม่มีรายการใบรับเงินมัดจำ
                  </NexusTableCell>
                </NexusTableRow>
              ) : (
                filteredDeposits.map((r) => {
                  const receiptNo = String(r.receiptNo || r.id);
                  const isCancelled = String(r.status || "").toLowerCase() === "cancelled";
                  const appliedInv = String(r.appliedInvoiceNo || "").trim();
                  const docTitle = r.isTaxInvoice ? "ใบรับเงินมัดจำ / ใบกำกับภาษี" : "ใบรับเงินมัดจำ";
                  return (
                    <NexusTableRow key={r.id}>
                      <NexusTableCell className="w-[1%] whitespace-nowrap font-mono text-[12px] text-white/70">
                        {fmtDate(String(r.paymentDate || ""))}
                      </NexusTableCell>
                      <NexusTableCell className="w-[1%] whitespace-nowrap">
                        <Link
                          href={`/finance/receipts/${encodeURIComponent(receiptNo)}`}
                          className="font-mono font-bold text-[12px] text-nexus-teal hover:underline"
                        >
                          {receiptNo}
                        </Link>
                      </NexusTableCell>
                      <NexusTableCell className="w-[1%] whitespace-nowrap">
                        {r.salesOrderId ? (
                          <Link
                            href={`/sales/orders/${encodeURIComponent(r.salesOrderId)}`}
                            className="font-mono text-[12px] text-nexus-blue hover:underline"
                          >
                            {r.salesOrderNo || r.salesOrderId}
                          </Link>
                        ) : (
                          <span className="font-mono text-[12px] text-white/50">{r.salesOrderNo || "-"}</span>
                        )}
                      </NexusTableCell>
                      <NexusTableCell>
                        <div className="font-medium text-[14px] text-white leading-snug">{r.customerName || "-"}</div>
                        <div className="text-[11px] text-white/40 mt-0.5">
                          {r.paymentMethodLabel || r.paymentMethod || "-"}
                          {r.bankAccount ? ` · ${r.bankAccount}` : ""}
                        </div>
                      </NexusTableCell>
                      <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-mono font-bold text-[14px] text-white">
                        {money(Number(r.depositGross ?? r.amount ?? 0))}
                      </NexusTableCell>
                      <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-mono font-bold text-[14px] text-nexus-teal">
                        {money(Number(r.cashReceived ?? r.amount ?? 0))}
                      </NexusTableCell>
                      <NexusTableCell className="w-[1%] whitespace-nowrap">
                        {isCancelled ? (
                          <StatusBadge status="danger" label="ยกเลิกแล้ว" />
                        ) : appliedInv ? (
                          <div className="space-y-0.5">
                            <StatusBadge status="active" label="หักใบกำกับแล้ว" />
                            <div className="font-mono text-[11px] text-emerald-400">{appliedInv}</div>
                          </div>
                        ) : (
                          <StatusBadge status="warning" label="รอหักใบกำกับ" />
                        )}
                      </NexusTableCell>
                      <NexusTableCell className="w-[1%] whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <PillButton
                            variant="glass"
                            className="h-8 px-2.5 text-[12px]"
                            onClick={() => setPrintDoc({ id: receiptNo, title: `${docTitle} ${receiptNo}` })}
                          >
                            <Printer size={13} className="mr-1" />
                            พิมพ์
                          </PillButton>
                          <PillButton
                            variant="glass"
                            className="h-8 px-2.5 text-[12px]"
                            onClick={() => router.push(`/finance/receipts/${encodeURIComponent(receiptNo)}`)}
                          >
                            รายละเอียด
                          </PillButton>
                        </div>
                      </NexusTableCell>
                    </NexusTableRow>
                  );
                })
              )}
            </NexusTable>
          )}
        </div>
      </GlassCard>
    </div>
  );

  const rightSidebar = (
    <div className="p-4 xl:p-5 space-y-6 pb-10">
      {/* การ์ดรับเงินมัดจำใหม่ */}
      {canCreate && (
        <GlassCard accentColor="emerald" className="p-0 overflow-hidden">
          <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-mono font-bold text-emerald-400">
              รับเงิน
            </span>
            <h3 className="text-[14px] font-bold text-white">บันทึกรับเงินมัดจำ</h3>
          </div>

          <div className="p-4 space-y-4">
            {createdReceipt && (
              <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                <div className="flex items-center gap-2 text-[12px] font-bold text-emerald-400">
                  <CheckCircle2 size={14} />
                  <span>บันทึก {createdReceipt.receiptNo} สำเร็จ</span>
                </div>
                <p className="text-[12px] text-white/70">
                  ใบสั่งขาย <span className="font-mono text-white">{createdReceipt.salesOrderNo}</span> · รับสุทธิ{" "}
                  <span className="font-mono font-bold text-emerald-400">{money(createdReceipt.cash)}</span> บาท
                </p>
                <div className="flex items-center gap-2">
                  <PillButton
                    variant="primary"
                    className="h-8 px-3 text-[12px]"
                    onClick={() =>
                      setPrintDoc({
                        id: createdReceipt.receiptNo,
                        title: `ใบรับเงินมัดจำ ${createdReceipt.receiptNo}`,
                      })
                    }
                  >
                    <Printer size={13} className="mr-1" />
                    พิมพ์เอกสาร
                  </PillButton>
                  <PillButton
                    variant="glass"
                    className="h-8 px-3 text-[12px]"
                    onClick={() => router.push(`/finance/receipts/${encodeURIComponent(createdReceipt.receiptNo)}`)}
                  >
                    เปิดเอกสาร
                  </PillButton>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">
                เลือกใบสั่งขาย <span className="text-red-500 font-bold">*</span>
              </label>
              <SmartSelect
                value={salesOrderId}
                onChange={(v) => {
                  setSalesOrderId(v);
                  setAmountInput("");
                  setFormError("");
                }}
                options={soOptions}
                placeholder="พิมพ์ค้นหาเลขที่ใบสั่งขายหรือชื่อลูกค้า..."
                className="w-full"
              />
              {eligibleOrders.length === 0 && (
                <p className="text-[11px] text-white/40 ml-1">
                  ยังไม่มีใบสั่งขายที่เปิดรับเงินมัดจำได้ (ต้องยังไม่ออกใบกำกับภาษี)
                </p>
              )}
            </div>

            {selectedOrder && (
              <div className="p-3 rounded-2xl bg-black/40 border border-white/10 space-y-1.5 text-[12px]">
                <div className="flex justify-between gap-2">
                  <span className="text-white/50">ยอดรวมใบสั่งขาย</span>
                  <span className="font-mono font-bold text-white">{money(selectedOrder.totals.grandTotal)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-white/50">รับมัดจำไปแล้ว</span>
                  <span className="font-mono text-white/80">{money(selectedOrder.receivedGross)}</span>
                </div>
                <div className="flex justify-between gap-2 pt-1 border-t border-white/5">
                  <span className="text-white/70 font-bold">รับมัดจำได้อีก</span>
                  <span className="font-mono font-bold text-nexus-teal">{money(selectedOrder.room)} บาท</span>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[12px] font-bold text-white/70 ml-1">
                  ยอดเงินมัดจำรวมภาษี <span className="text-red-500 font-bold">*</span>
                </label>
                {selectedOrder && (
                  <div className="flex items-center gap-1">
                    {[30, 50, 100].map((pct) => (
                      <PillButton
                        key={pct}
                        variant="glass"
                        className="h-8 px-2 text-[11px]"
                        onClick={() => applyPercent(pct)}
                        disabled={saving}
                      >
                        {pct}%
                      </PillButton>
                    ))}
                  </div>
                )}
              </div>
              <PillInput
                type="number"
                min="0"
                step="0.01"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="ระบุยอดมัดจำรวมภาษี (ก่อนหัก ณ ที่จ่าย)"
                className="w-full h-9 text-[14px] font-mono text-right"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">
                  วันที่รับเงิน <span className="text-red-500 font-bold">*</span>
                </label>
                <PillInput
                  type="date"
                  value={paymentDate}
                  max={today}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full h-9 text-[14px] font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">หัก ณ ที่จ่าย</label>
                <PillSelect
                  value={String(whtRate)}
                  onChange={(e) => setWhtRate(Number(e.target.value) || 0)}
                  className="w-full h-9 text-[14px] font-mono"
                >
                  {settings.whtRates.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate === 0 ? "ไม่หัก (0%)" : `หัก ${rate}%`}
                    </option>
                  ))}
                </PillSelect>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">วิธีรับเงิน</label>
              <div className="grid grid-cols-2 gap-1.5">
                {METHODS.map((m) => (
                  <PillButton
                    key={m.id}
                    variant={method === m.id ? "primary" : "glass"}
                    className="h-9 px-2 text-[12px] font-bold"
                    onClick={() => setMethod(m.id)}
                  >
                    <span className="mr-1">{m.icon}</span>
                    {m.label}
                  </PillButton>
                ))}
              </div>
            </div>

            <BankPaymentFields method={method} value={bank} onChange={setBank} purpose="รับเงิน" chequeIncoming />

            <div className="space-y-1.5">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">เลขที่อ้างอิง / สลิปโอน</label>
              <PillInput
                value={reference}
                onChange={(e) => setReference(e.target.value.slice(0, 120))}
                maxLength={120}
                placeholder="ระบุเลขอ้างอิงการโอน (ถ้ามี)"
                className="w-full h-9 text-[14px]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">หมายเหตุ</label>
              <PillInput
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 500))}
                maxLength={500}
                placeholder="บันทึกเพิ่มเติมบนเอกสาร (ถ้ามี)"
                className="w-full h-9 text-[14px]"
              />
            </div>

            {/* สรุปยอดคำนวณก่อนบันทึก */}
            {preview && (
              <div className="p-3.5 rounded-2xl bg-nexus-teal/5 border border-nexus-teal/20 space-y-1.5 text-[12px]">
                <div className="flex justify-between">
                  <span className="text-white/60">มูลค่ามัดจำก่อนภาษี (2151-00)</span>
                  <span className="font-mono text-white">{money(preview.base)}</span>
                </div>
                {preview.vat > 0 && (
                  <div className="flex justify-between">
                    <span className="text-white/60">ภาษีขาย {settings.vatRate}% (2121-00)</span>
                    <span className="font-mono text-white">{money(preview.vat)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-white/60">ยอดมัดจำรวม</span>
                  <span className="font-mono font-bold text-white">{money(preview.gross)}</span>
                </div>
                {preview.wht > 0 && (
                  <div className="flex justify-between">
                    <span className="text-amber-400">หัก ณ ที่จ่าย {whtRate}% (1154-00)</span>
                    <span className="font-mono text-amber-400">-{money(preview.wht)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-white/10 text-[14px] font-bold">
                  <span className="text-white">เงินที่ได้รับจริง</span>
                  <span className="font-mono text-nexus-teal">{money(preview.cash)} บาท</span>
                </div>
              </div>
            )}

            {formError && (
              <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold">
                {formError}
              </div>
            )}

            <PillButton
              variant="save"
              className="w-full h-9 text-[14px] font-bold"
              onClick={handleCreateDeposit}
              disabled={saving || !selectedOrder}
            >
              {saving ? (
                <Loader2 size={14} className="animate-spin mr-1.5" />
              ) : (
                <CheckCircle2 size={14} className="mr-1.5" />
              )}
              ออกใบรับเงินมัดจำ
            </PillButton>
          </div>
        </GlassCard>
      )}

      {/* การ์ดสรุปยอดเงินมัดจำ */}
      <GlassCard accentColor="blue" className="p-0 overflow-hidden">
        <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full bg-nexus-blue/15 border border-nexus-blue/30 text-[11px] font-mono font-bold text-nexus-blue">
            02
          </span>
          <h3 className="text-[14px] font-bold text-white">ภาพรวมเงินมัดจำลูกค้า</h3>
        </div>
        <div className="p-4 space-y-3">
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
            <div className="text-[11px] font-bold text-amber-400">ยอดมัดจำรอหักใบกำกับภาษี</div>
            <div className="text-xl font-bold font-mono text-right text-amber-400 mt-1">
              {money(counts.openAmount)}
            </div>
            <div className="text-[11px] text-white/50 text-right mt-0.5">{counts.open} ใบ</div>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
            <div className="text-[11px] font-bold text-emerald-400">หักในใบกำกับภาษีแล้ว</div>
            <div className="text-xl font-bold font-mono text-right text-emerald-400 mt-1">
              {money(counts.appliedAmount)}
            </div>
            <div className="text-[11px] text-white/50 text-right mt-0.5">{counts.applied} ใบ</div>
          </div>
        </div>
      </GlassCard>
    </div>
  );

  return (
    <>
      <NexusPageLayout header={header} leftContent={leftContent} rightSidebar={rightSidebar} />
      <DocumentPdfModal
        open={!!printDoc}
        onClose={() => setPrintDoc(null)}
        source={printDoc ? { type: "receipt", id: printDoc.id } : undefined}
        title={printDoc?.title || ""}
      />
      <Toast
        message={toast.message}
        isVisible={toast.isVisible}
        onClose={() => setToast((prev) => ({ ...prev, isVisible: false }))}
      />
    </>
  );
}
