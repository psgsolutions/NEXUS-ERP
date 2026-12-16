"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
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
import { useAuth } from "@/context/AuthContext";
import { useSystemDialog } from "@/context/DialogContext";
import { useRealtimeDocument } from "@/hooks/useRealtimeDocument";
import { apiFetch } from "@/lib/api-client";
import {
  displayYear,
  formatAmount,
  resolveCompanySettings,
  type CalendarSystem as CalendarMode,
} from "@/lib/company-settings";
import { addDays, todayIn } from "@/lib/datetime";
import { fromSatang, toSatang } from "@/lib/money";
import { can } from "@/lib/permissions";
import {
  validateRange,
  validateWhtCert,
  type WhtReceivedCustomer,
  type WhtReceivedRow,
  type WhtReceivedSummary,
} from "@/lib/wht-received";

type ViewTab = "list" | "customers";
type StatusFilter = "all" | "pending" | "received";
type RangePreset = "year" | "quarter" | "month" | "90d" | "custom";

interface WhtReceivedResponse {
  success: boolean;
  from: string;
  to: string;
  rows: WhtReceivedRow[];
  summary: WhtReceivedSummary;
  truncated?: boolean;
  error?: string;
}

function formatDateKey(dateKey: string, calendar: CalendarMode): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "-";
  const [y, m, d] = dateKey.split("-").map(Number);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${displayYear(y, calendar)}`;
}

function presetDates(preset: Exclude<RangePreset, "custom">, today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  if (preset === "month") {
    return { from: `${y}-${String(m).padStart(2, "0")}-01`, to: today };
  }
  if (preset === "quarter") {
    const qStart = Math.floor((m - 1) / 3) * 3 + 1;
    return { from: `${y}-${String(qStart).padStart(2, "0")}-01`, to: today };
  }
  if (preset === "90d") {
    return { from: addDays(today, -90), to: today };
  }
  return { from: `${y}-01-01`, to: today };
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const EMPTY_SUMMARY: WhtReceivedSummary = {
  count: 0,
  whtBase: 0,
  whtAmount: 0,
  receivedCount: 0,
  receivedAmount: 0,
  pendingCount: 0,
  pendingAmount: 0,
  byCustomer: [],
};

export default function WhtReceivedPage() {
  const router = useRouter();
  const { companyId, roles } = useAuth();
  const { showConfirm } = useSystemDialog();
  const canEdit = can(roles, "finance:edit");

  const { data: companyDoc } = useRealtimeDocument<any>(companyId ? `companies/${companyId}` : null);
  const settings = useMemo(() => resolveCompanySettings(companyDoc), [companyDoc]);
  const today = useMemo(() => todayIn(settings.timezone), [settings.timezone]);

  const [tab, setTab] = useState<ViewTab>("list");
  const [preset, setPreset] = useState<RangePreset>("year");
  const [from, setFrom] = useState<string>(() => presetDates("year", todayIn()).from);
  const [to, setTo] = useState<string>(() => presetDates("year", todayIn()).to);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string>("");

  const [rows, setRows] = useState<WhtReceivedRow[]>([]);
  const [summary, setSummary] = useState<WhtReceivedSummary>(EMPTY_SUMMARY);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // แผงบันทึก/แก้ไขหนังสือรับรอง 50 ทวิ ด้านขวา (ไม่ใช้หน้าต่างลอย)
  const [editingRow, setEditingRow] = useState<WhtReceivedRow | null>(null);
  const [certNo, setCertNo] = useState("");
  const [receivedDate, setReceivedDate] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);

  const [toast, setToast] = useState({ message: "", isVisible: false });
  const showToast = (message: string) => setToast({ message, isVisible: true });

  const money = useCallback((n: number) => formatAmount(n, settings.locale), [settings.locale]);
  const fmtDate = useCallback((d: string) => formatDateKey(d, settings.calendar), [settings.calendar]);

  const rangeError = useMemo(() => validateRange(from, to), [from, to]);

  const load = useCallback(async () => {
    if (!companyId || rangeError) return;
    setLoading(true);
    setError("");
    try {
      const res = await apiFetch("/api/finance/wht-received", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // โหลดทุกสถานะครั้งเดียว แล้วกรองสถานะในหน้าจอ (เปลี่ยนตัวกรองไม่ต้องอ่านใบเสร็จทั้งช่วงซ้ำ)
        body: JSON.stringify({ companyId, action: "list", from, to, status: "all" }),
      });
      const result: WhtReceivedResponse = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || "โหลดทะเบียนภาษีถูกหัก ณ ที่จ่ายไม่สำเร็จ");
      }
      setRows(result.rows || []);
      setSummary(result.summary || EMPTY_SUMMARY);
      setTruncated(Boolean(result.truncated));
    } catch (e: any) {
      setError(e?.message || "โหลดข้อมูลไม่สำเร็จ");
      setRows([]);
      setSummary(EMPTY_SUMMARY);
      setTruncated(false);
    } finally {
      setLoading(false);
    }
  }, [companyId, from, to, rangeError]);

  useEffect(() => {
    load();
  }, [load]);

  const handlePresetChange = (value: string) => {
    const next = value as RangePreset;
    setPreset(next);
    if (next !== "custom") {
      const range = presetDates(next, today);
      setFrom(range.from);
      setTo(range.to);
    }
  };

  const customerKeyOf = (c: { customerId: string; customerName: string }) => c.customerId || c.customerName;

  const selectedCustomerObj = useMemo(
    () => summary.byCustomer.find((c) => customerKeyOf(c) === selectedCustomerKey) || null,
    [summary.byCustomer, selectedCustomerKey]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (selectedCustomerKey && customerKeyOf(r) !== selectedCustomerKey) return false;
      if (statusFilter === "pending" && r.cert) return false;
      if (statusFilter === "received" && !r.cert) return false;
      if (!q) return true;
      return (
        r.receiptNo.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.customerTaxId.toLowerCase().includes(q) ||
        r.invoiceNos.toLowerCase().includes(q) ||
        (r.cert?.certNo || "").toLowerCase().includes(q)
      );
    });
  }, [rows, searchQuery, selectedCustomerKey, statusFilter]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return summary.byCustomer;
    return summary.byCustomer.filter(
      (c) => c.customerName.toLowerCase().includes(q) || c.customerTaxId.toLowerCase().includes(q)
    );
  }, [summary.byCustomer, searchQuery]);

  const filteredTotals = useMemo(() => {
    let baseSatang = 0;
    let amountSatang = 0;
    for (const r of filteredRows) {
      baseSatang += toSatang(r.whtBase);
      amountSatang += toSatang(r.whtAmount);
    }
    return {
      whtBase: fromSatang(baseSatang),
      whtAmount: fromSatang(amountSatang),
    };
  }, [filteredRows]);

  const customerTotals = useMemo(() => {
    let count = 0;
    let pendingCount = 0;
    let amountSatang = 0;
    let pendingSatang = 0;
    for (const c of filteredCustomers) {
      count += c.count;
      pendingCount += c.pendingCount;
      amountSatang += toSatang(c.whtAmount);
      pendingSatang += toSatang(c.pendingAmount);
    }
    return {
      count,
      pendingCount,
      whtAmount: fromSatang(amountSatang),
      pendingAmount: fromSatang(pendingSatang),
    };
  }, [filteredCustomers]);

  const receivedPercent = useMemo(() => {
    const totalSatang = toSatang(summary.whtAmount);
    if (totalSatang <= 0) return 0;
    return Math.min(100, Math.round((toSatang(summary.receivedAmount) / totalSatang) * 100));
  }, [summary.whtAmount, summary.receivedAmount]);

  const topPendingCustomers = useMemo(
    () => summary.byCustomer.filter((c) => c.pendingCount > 0).slice(0, 5),
    [summary.byCustomer]
  );

  const openEditor = (row: WhtReceivedRow) => {
    setEditingRow(row);
    setCertNo(row.cert?.certNo || "");
    setReceivedDate(row.cert?.receivedDate || (today >= row.paymentDate ? today : row.paymentDate));
    setNote(row.cert?.note || "");
    setFormError("");
    requestAnimationFrame(() => {
      editorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  const closeEditor = () => {
    if (saving) return;
    setEditingRow(null);
    setFormError("");
  };

  const handleSaveCert = async () => {
    if (!companyId || !editingRow) return;
    const bad = validateWhtCert({ certNo, receivedDate }, editingRow.paymentDate, today);
    if (bad) {
      setFormError(bad);
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const res = await apiFetch("/api/finance/wht-received", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          action: "mark",
          receiptNo: editingRow.receiptNo,
          certNo: certNo.trim(),
          receivedDate,
          note: note.trim(),
        }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || "บันทึกหนังสือรับรองไม่สำเร็จ");
      }
      showToast(`บันทึกเลขที่หนังสือ 50 ทวิ สำหรับใบเสร็จ ${editingRow.receiptNo} แล้ว`);
      setEditingRow(null);
      await load();
    } catch (e: any) {
      setFormError(e?.message || "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const handleClearCert = async (row: WhtReceivedRow) => {
    if (!companyId || !canEdit) return;
    const ok = await showConfirm(
      `ยืนยันล้างสถานะได้รับหนังสือรับรอง 50 ทวิ ของใบเสร็จ ${row.receiptNo} (${row.cert?.certNo || "-"}) ใช่หรือไม่?`
    );
    if (!ok) return;
    setSaving(true);
    setFormError("");
    try {
      const res = await apiFetch("/api/finance/wht-received", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, action: "clear", receiptNo: row.receiptNo }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || "ล้างสถานะหนังสือรับรองไม่สำเร็จ");
      }
      showToast(`ล้างสถานะหนังสือ 50 ทวิ ของใบเสร็จ ${row.receiptNo} แล้ว`);
      if (editingRow?.receiptNo === row.receiptNo) setEditingRow(null);
      await load();
    } catch (e: any) {
      setError(e?.message || "ล้างสถานะไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    if (tab === "customers") {
      const csvRows: (string | number)[][] = [
        ["สรุปภาษีถูกหัก ณ ที่จ่าย แยกรายลูกค้า", `${fmtDate(from)} - ${fmtDate(to)}`],
        [],
        ["ชื่อลูกค้า", "เลขผู้เสียภาษี", "จำนวนใบเสร็จ", "ยอดภาษีถูกหักรวม", "ค้างรับ 50 ทวิ (ใบ)", "ยอดค้างรับ 50 ทวิ"],
        ...filteredCustomers.map((c: WhtReceivedCustomer) => [
          c.customerName,
          c.customerTaxId || "-",
          c.count,
          c.whtAmount,
          c.pendingCount,
          c.pendingAmount,
        ]),
      ];
      downloadCsv(`wht_received_customers_${from}_${to}.csv`, csvRows);
      return;
    }

    const csvRows: (string | number)[][] = [
      ["ทะเบียนภาษีเงินได้ถูกหัก ณ ที่จ่าย", `${fmtDate(from)} - ${fmtDate(to)}`],
      [],
      [
        "วันที่รับชำระ",
        "เลขที่ใบเสร็จ",
        "ชื่อลูกค้า",
        "เลขผู้เสียภาษี",
        "เลขที่ใบกำกับภาษี",
        "อัตรา (%)",
        "ฐานภาษี",
        "ยอดภาษีถูกหัก",
        "สถานะหนังสือ 50 ทวิ",
        "เลขที่หนังสือรับรอง",
        "วันที่ได้รับหนังสือ",
        "หมายเหตุ",
      ],
      ...filteredRows.map((r) => [
        fmtDate(r.paymentDate),
        r.receiptNo,
        r.customerName,
        r.customerTaxId || "-",
        r.invoiceNos || "-",
        r.rates.length ? r.rates.join(", ") : "-",
        r.whtBase,
        r.whtAmount,
        r.cert ? "ได้รับแล้ว" : "ค้างรับหนังสือ",
        r.cert?.certNo || "",
        r.cert?.receivedDate ? fmtDate(r.cert.receivedDate) : "",
        r.cert?.note || "",
      ]),
    ];
    downloadCsv(`wht_received_${from}_${to}.csv`, csvRows);
  };

  const handleSelectCustomer = (c: WhtReceivedCustomer) => {
    setSelectedCustomerKey(customerKeyOf(c));
    setTab("list");
  };

  const header = (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/[0.02] border border-white/5 p-4 sm:p-5 rounded-3xl backdrop-blur-xl">
      <div className="flex items-center gap-3.5">
        <PillButton
          variant="glass"
          onClick={() => router.push("/finance")}
          className="w-9 h-9 p-0 flex items-center justify-center shrink-0"
          aria-label="กลับหน้าการเงินและบัญชี"
        >
          <ArrowLeft size={18} />
        </PillButton>
        <div className="w-9 h-9 rounded-xl bg-nexus-teal/10 flex items-center justify-center text-nexus-teal border border-nexus-teal/20 shrink-0">
          <FileCheck2 size={18} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight leading-none">
            ทะเบียนภาษีถูกหัก ณ ที่จ่าย
          </h1>
          <p className="text-[12px] text-white/60 font-medium mt-1.5 leading-none">
            ติดตามหนังสือรับรอง 50 ทวิ จากลูกค้า เพื่อใช้เครดิตภาษี ภ.ง.ด.50 และ ภ.ง.ด.51 · บัญชี 1154-00
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <PillButton
          variant="glass"
          className="h-9 px-4 text-[12px] font-bold"
          onClick={load}
          disabled={loading || Boolean(rangeError)}
        >
          <RefreshCw size={14} className={cn("mr-1.5", loading && "animate-spin")} />
          รีเฟรช
        </PillButton>
        <PillButton
          variant="primary"
          className="h-9 px-4 text-[12px] font-bold"
          onClick={handleExportCsv}
          disabled={loading || (tab === "list" ? filteredRows.length === 0 : filteredCustomers.length === 0)}
        >
          <Download size={14} className="mr-1.5" />
          ส่งออกตาราง
        </PillButton>
      </div>
    </div>
  );

  const leftContent = (
    <div className="space-y-4 pb-10">
      {/* แถบสลับมุมมองและตัวกรองช่วงวันที่ */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillTabs
          tabs={[
            { id: "list", label: `รายการใบเสร็จ (${filteredRows.length})`, icon: <FileCheck2 size={14} /> },
            { id: "customers", label: `สรุปรายลูกค้า (${filteredCustomers.length})`, icon: <Building2 size={14} /> },
          ]}
          activeTab={tab}
          onTabChange={(id) => setTab(id as ViewTab)}
        />

        <div className="flex flex-wrap items-center gap-2">
          <PillSelect
            noUsageSort
            value={preset}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="h-9 px-4 w-[140px] text-[14px]"
            aria-label="ช่วงเวลาลัด"
          >
            <option value="year">ปีปัจจุบัน</option>
            <option value="quarter">ไตรมาสนี้</option>
            <option value="month">เดือนนี้</option>
            <option value="90d">90 วันล่าสุด</option>
            <option value="custom">กำหนดเอง</option>
          </PillSelect>

          <PillInput
            type="date"
            value={from}
            max={to}
            onChange={(e) => {
              setPreset("custom");
              setFrom(e.target.value);
            }}
            className="h-9 px-4 w-[155px] text-[14px] font-mono"
            aria-label="วันที่เริ่มต้น"
          />
          <span className="text-[12px] text-white/40 font-semibold">ถึง</span>
          <PillInput
            type="date"
            value={to}
            min={from}
            onChange={(e) => {
              setPreset("custom");
              setTo(e.target.value);
            }}
            className="h-9 px-4 w-[155px] text-[14px] font-mono"
            aria-label="วันที่สิ้นสุด"
          />
        </div>
      </div>

      {/* แถบค้นหาและตัวกรองสถานะ */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <NexusSearchInput
          placeholder={
            tab === "list"
              ? "ค้นหาเลขใบเสร็จ, ชื่อลูกค้า, เลขผู้เสียภาษี, ใบกำกับภาษี หรือเลขที่ 50 ทวิ..."
              : "ค้นหาชื่อลูกค้า หรือเลขประจำตัวผู้เสียภาษี..."
          }
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1"
        />
        {tab === "list" && (
          <PillSelect
            noUsageSort
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="h-9 px-4 w-full md:w-[210px] text-[14px]"
            aria-label="สถานะหนังสือรับรอง"
          >
            <option value="all">ทุกสถานะ ({summary.count})</option>
            <option value="pending">ยังค้างรับ 50 ทวิ ({summary.pendingCount})</option>
            <option value="received">ได้รับ 50 ทวิ แล้ว ({summary.receivedCount})</option>
          </PillSelect>
        )}
      </div>

      {/* แสดงป้ายตัวกรองลูกค้าเมื่อคลิกเลือกจากสรุปรายลูกค้า */}
      {selectedCustomerKey && tab === "list" && (
        <div className="flex items-center justify-between gap-3 px-4 py-2 rounded-2xl bg-nexus-blue/10 border border-nexus-blue/30">
          <div className="flex items-center gap-2 text-[12px] text-white">
            <Building2 size={14} className="text-nexus-blue shrink-0" />
            <span className="text-white/60">กำลังกรองเฉพาะลูกค้า:</span>
            <span className="font-bold text-white">{selectedCustomerObj?.customerName || selectedCustomerKey}</span>
            {selectedCustomerObj?.customerTaxId && (
              <span className="font-mono text-nexus-blue">{selectedCustomerObj.customerTaxId}</span>
            )}
          </div>
          <PillButton
            variant="glass"
            className="h-8 px-3 text-[12px]"
            onClick={() => setSelectedCustomerKey("")}
          >
            <X size={13} className="mr-1" />
            ล้างตัวกรอง
          </PillButton>
        </div>
      )}

      {/* ข้อความเตือนช่วงวันที่หรือข้อผิดพลาด */}
      {(rangeError || error) && (
        <div className="p-3.5 rounded-2xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{rangeError || error}</span>
        </div>
      )}

      {truncated && (
        <div className="p-3.5 rounded-2xl bg-warning/10 border border-warning/30 text-warning text-[12px] font-bold flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>ข้อมูลในช่วงนี้มีจำนวนมาก ระบบแสดงสูงสุด 2,000 รายการ กรุณาเลือกช่วงวันที่ให้แคบลง</span>
        </div>
      )}

      {/* ตารางหลัก */}
      <GlassCard accentColor="teal" className="p-0 overflow-hidden">
        <div className="px-5 py-3.5 bg-white/[0.04] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="px-2 py-0.5 rounded-full bg-nexus-teal/15 border border-nexus-teal/30 text-[11px] font-mono font-bold text-nexus-teal">
              01
            </span>
            <div>
              <h2 className="text-[14px] font-bold text-white">
                {tab === "list" ? "รายการใบเสร็จที่มีภาษีถูกหัก ณ ที่จ่าย" : "สรุปยอดภาษีถูกหัก ณ ที่จ่าย แยกรายลูกค้า"}
              </h2>
              <p className="text-[12px] text-white/50">
                ช่วงวันที่รับชำระ {fmtDate(from)} ถึง {fmtDate(to)}
              </p>
            </div>
          </div>
          <div className="text-[12px] text-white/60">
            รวม{" "}
            <span className="font-mono font-bold text-nexus-teal">
              {tab === "list" ? money(filteredTotals.whtAmount) : money(customerTotals.whtAmount)}
            </span>{" "}
            บาท
          </div>
        </div>

        <div className="p-2 overflow-x-auto custom-scrollbar">
          {loading && rows.length === 0 ? (
            <div className="py-16 flex items-center justify-center gap-2 text-[14px] text-white/50">
              <Loader2 size={18} className="animate-spin text-nexus-teal" />
              <span>กำลังโหลดทะเบียนภาษีถูกหัก ณ ที่จ่าย...</span>
            </div>
          ) : tab === "list" ? (
            <NexusTable
              headers={
                canEdit
                  ? [
                      "วันที่รับชำระ",
                      "เลขที่ใบเสร็จ",
                      "ลูกค้า",
                      "ใบกำกับภาษี",
                      "อัตรา",
                      "ฐานภาษี",
                      "ยอดภาษีถูกหัก",
                      "หนังสือ 50 ทวิ",
                      "จัดการ",
                    ]
                  : [
                      "วันที่รับชำระ",
                      "เลขที่ใบเสร็จ",
                      "ลูกค้า",
                      "ใบกำกับภาษี",
                      "อัตรา",
                      "ฐานภาษี",
                      "ยอดภาษีถูกหัก",
                      "หนังสือ 50 ทวิ",
                    ]
              }
              itemCount={filteredRows.length}
            >
              {filteredRows.length === 0 ? (
                <NexusTableRow>
                  <NexusTableCell colSpan={canEdit ? 9 : 8} className="text-center py-14 text-white/40 text-[14px]">
                    ไม่พบรายการภาษีถูกหัก ณ ที่จ่ายในช่วงวันที่ที่เลือก
                  </NexusTableCell>
                </NexusTableRow>
              ) : (
                <>
                  {filteredRows.map((row) => {
                    const isSelected = editingRow?.receiptNo === row.receiptNo;
                    return (
                      <NexusTableRow
                        key={row.receiptNo}
                        className={cn(isSelected && "bg-nexus-teal/10")}
                      >
                        <NexusTableCell className="w-[1%] whitespace-nowrap font-mono text-[12px] text-white/70">
                          {fmtDate(row.paymentDate)}
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap">
                          <Link
                            href={`/finance/receipts/${encodeURIComponent(row.receiptNo)}`}
                            className="font-mono font-bold text-[12px] text-nexus-teal hover:underline"
                          >
                            {row.receiptNo}
                          </Link>
                        </NexusTableCell>
                        <NexusTableCell>
                          <div className="font-medium text-[14px] text-white leading-snug">{row.customerName || "-"}</div>
                          {row.customerTaxId && (
                            <div className="font-mono text-[11px] text-white/40 mt-0.5">{row.customerTaxId}</div>
                          )}
                        </NexusTableCell>
                        <NexusTableCell className="max-w-[180px]">
                          <div className="font-mono text-[12px] text-nexus-blue truncate" title={row.invoiceNos}>
                            {row.invoiceNos || "-"}
                          </div>
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap text-center font-mono text-[12px] text-white/70">
                          {row.rates.length ? `${row.rates.join(" / ")}%` : "-"}
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-mono text-[14px] text-white/70">
                          {row.whtBase > 0 ? money(row.whtBase) : "-"}
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-mono font-bold text-[14px] text-nexus-teal">
                          {money(row.whtAmount)}
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap">
                          {row.cert ? (
                            <div className="space-y-0.5">
                              <StatusBadge status="active" label="ได้รับแล้ว" />
                              <div className="font-mono text-[12px] text-white font-bold pt-0.5" title={row.cert.note || undefined}>
                                {row.cert.certNo}
                              </div>
                              <div className="font-mono text-[11px] text-white/50">
                                รับเมื่อ {fmtDate(row.cert.receivedDate)}
                              </div>
                            </div>
                          ) : (
                            <StatusBadge status="warning" label="ค้างรับ 50 ทวิ" />
                          )}
                        </NexusTableCell>
                        {canEdit && (
                          <NexusTableCell className="w-[1%] whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <PillButton
                                variant={row.cert ? "glass" : "primary"}
                                className="h-8 px-3 text-[12px]"
                                onClick={() => openEditor(row)}
                                disabled={saving}
                              >
                                <Pencil size={12} className="mr-1" />
                                {row.cert ? "แก้ไข" : "บันทึก 50 ทวิ"}
                              </PillButton>
                              {row.cert && (
                                <PillButton
                                  variant="danger"
                                  className="h-8 w-8 p-0 flex items-center justify-center"
                                  onClick={() => handleClearCert(row)}
                                  disabled={saving}
                                  title="ล้างสถานะได้รับหนังสือ"
                                  aria-label={`ล้างสถานะหนังสือ ${row.receiptNo}`}
                                >
                                  <Trash2 size={13} />
                                </PillButton>
                              )}
                            </div>
                          </NexusTableCell>
                        )}
                      </NexusTableRow>
                    );
                  })}
                  <NexusTableRow className="bg-white/[0.04] font-bold">
                    <NexusTableCell colSpan={5} className="text-right text-[12px] text-white/70">
                      รวมที่แสดง ({filteredRows.length} รายการ)
                    </NexusTableCell>
                    <NexusTableCell className="text-right font-mono text-[14px] text-white">
                      {money(filteredTotals.whtBase)}
                    </NexusTableCell>
                    <NexusTableCell className="text-right font-mono text-[14px] text-nexus-teal">
                      {money(filteredTotals.whtAmount)}
                    </NexusTableCell>
                    <NexusTableCell colSpan={canEdit ? 2 : 1}>{null}</NexusTableCell>
                  </NexusTableRow>
                </>
              )}
            </NexusTable>
          ) : (
            <NexusTable
              headers={[
                "ลูกค้า",
                "เลขประจำตัวผู้เสียภาษี",
                "จำนวนใบเสร็จ",
                "ยอดภาษีถูกหักรวม",
                "ค้างรับ 50 ทวิ",
                "ยอดค้างรับ 50 ทวิ",
                "รายการ",
              ]}
              itemCount={filteredCustomers.length}
            >
              {filteredCustomers.length === 0 ? (
                <NexusTableRow>
                  <NexusTableCell colSpan={7} className="text-center py-14 text-white/40 text-[14px]">
                    ยังไม่มีข้อมูลสรุปรายลูกค้าในช่วงวันที่ที่เลือก
                  </NexusTableCell>
                </NexusTableRow>
              ) : (
                <>
                  {filteredCustomers.map((c) => {
                    const key = customerKeyOf(c);
                    return (
                      <NexusTableRow key={key}>
                        <NexusTableCell className="font-medium text-[14px] text-white">
                          {c.customerName || "-"}
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap font-mono text-[12px] text-white/60">
                          {c.customerTaxId || "-"}
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-mono text-[14px] text-white/80">
                          {c.count} ใบ
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-mono font-bold text-[14px] text-nexus-teal">
                          {money(c.whtAmount)}
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
                          {c.pendingCount > 0 ? (
                            <StatusBadge status="warning" label={`ค้าง ${c.pendingCount} ใบ`} />
                          ) : (
                            <StatusBadge status="active" label="ครบแล้ว" />
                          )}
                        </NexusTableCell>
                        <NexusTableCell
                          className={cn(
                            "w-[1%] whitespace-nowrap text-right font-mono font-bold text-[14px]",
                            c.pendingAmount > 0 ? "text-warning" : "text-white/40"
                          )}
                        >
                          {c.pendingAmount > 0 ? money(c.pendingAmount) : "-"}
                        </NexusTableCell>
                        <NexusTableCell className="w-[1%] whitespace-nowrap text-right">
                          <PillButton
                            variant="glass"
                            className="h-8 px-3 text-[12px]"
                            onClick={() => handleSelectCustomer(c)}
                          >
                            ดูรายการ
                          </PillButton>
                        </NexusTableCell>
                      </NexusTableRow>
                    );
                  })}
                  <NexusTableRow className="bg-white/[0.04] font-bold">
                    <NexusTableCell colSpan={2} className="text-right text-[12px] text-white/70">
                      รวมทั้งหมด ({filteredCustomers.length} ราย)
                    </NexusTableCell>
                    <NexusTableCell className="text-right font-mono text-[14px] text-white">
                      {customerTotals.count} ใบ
                    </NexusTableCell>
                    <NexusTableCell className="text-right font-mono text-[14px] text-nexus-teal">
                      {money(customerTotals.whtAmount)}
                    </NexusTableCell>
                    <NexusTableCell className="text-center font-mono text-[12px] text-warning">
                      ค้าง {customerTotals.pendingCount} ใบ
                    </NexusTableCell>
                    <NexusTableCell className="text-right font-mono text-[14px] text-warning">
                      {money(customerTotals.pendingAmount)}
                    </NexusTableCell>
                    <NexusTableCell>{null}</NexusTableCell>
                  </NexusTableRow>
                </>
              )}
            </NexusTable>
          )}
        </div>
      </GlassCard>
    </div>
  );

  const rightSidebar = (
    <div className="p-4 xl:p-5 space-y-6 pb-10">
      {/* แผงบันทึกเลขที่หนังสือรับรอง 50 ทวิ (แสดงเมื่อกดบันทึก/แก้ไขแถวใดแถวหนึ่ง) */}
      {editingRow && canEdit && (
        <div ref={editorRef}>
          <GlassCard accentColor="emerald" className="p-0 overflow-hidden">
            <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-mono font-bold text-emerald-400">
                  50 ทวิ
                </span>
                <h3 className="text-[14px] font-bold text-white">
                  {editingRow.cert ? "แก้ไขหนังสือรับรอง" : "บันทึกหนังสือรับรอง"}
                </h3>
              </div>
              <PillButton
                variant="glass"
                className="h-8 w-8 p-0 flex items-center justify-center"
                onClick={closeEditor}
                disabled={saving}
                aria-label="ปิดฟอร์มบันทึก"
              >
                <X size={14} />
              </PillButton>
            </div>

            <div className="p-4 space-y-4">
              {/* ข้อมูลใบเสร็จที่เลือก */}
              <div className="p-3 rounded-2xl bg-black/40 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-white/50">เลขที่ใบเสร็จ</span>
                  <span className="font-mono font-bold text-[14px] text-nexus-teal">{editingRow.receiptNo}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-white/50">วันที่รับชำระ</span>
                  <span className="font-mono text-[12px] text-white/80">{fmtDate(editingRow.paymentDate)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-white/50">ยอดภาษีถูกหัก</span>
                  <span className="font-mono font-bold text-[14px] text-emerald-400">
                    {money(editingRow.whtAmount)} บาท
                  </span>
                </div>
                <div className="pt-1 border-t border-white/5 text-[12px] text-white/80 truncate" title={editingRow.customerName}>
                  {editingRow.customerName}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">
                  เลขที่หนังสือรับรอง 50 ทวิ <span className="text-red-500 font-bold">*</span>
                </label>
                <PillInput
                  value={certNo}
                  onChange={(e) => setCertNo(e.target.value.slice(0, 60))}
                  maxLength={60}
                  placeholder="เช่น WHT-69/0042 หรือ เล่มที่/เลขที่"
                  className="w-full h-9 text-[14px] font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">
                  วันที่ได้รับหนังสือ <span className="text-red-500 font-bold">*</span>
                </label>
                <PillInput
                  type="date"
                  value={receivedDate}
                  min={editingRow.paymentDate}
                  max={today}
                  onChange={(e) => setReceivedDate(e.target.value)}
                  className="w-full h-9 text-[14px] font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">หมายเหตุเพิ่มเติม</label>
                <PillInput
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 300))}
                  maxLength={300}
                  placeholder="ระบุชื่อผู้ส่งหรือที่เก็บเอกสาร (ถ้ามี)"
                  className="w-full h-9 text-[14px]"
                />
              </div>

              {formError && (
                <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold">
                  {formError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <PillButton
                  variant="save"
                  className="flex-1 h-9 text-[14px] font-bold"
                  onClick={handleSaveCert}
                  disabled={saving}
                >
                  {saving ? <Loader2 size={14} className="animate-spin mr-1.5" /> : <CheckCircle2 size={14} className="mr-1.5" />}
                  บันทึกข้อมูล
                </PillButton>
                <PillButton
                  variant="glass"
                  className="h-9 px-4 text-[14px]"
                  onClick={closeEditor}
                  disabled={saving}
                >
                  ยกเลิก
                </PillButton>
              </div>

              {editingRow.cert && (
                <PillButton
                  variant="danger"
                  className="w-full h-9 text-[12px] font-bold"
                  onClick={() => handleClearCert(editingRow)}
                  disabled={saving}
                >
                  <Trash2 size={13} className="mr-1.5" />
                  ล้างสถานะได้รับหนังสือ
                </PillButton>
              )}
            </div>
          </GlassCard>
        </div>
      )}

      {/* การ์ดสรุปยอดภาษีถูกหักทั้งช่วง */}
      <GlassCard accentColor="teal" className="p-0 overflow-hidden">
        <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full bg-nexus-teal/15 border border-nexus-teal/30 text-[11px] font-mono font-bold text-nexus-teal">
            01
          </span>
          <h3 className="text-[14px] font-bold text-white">สรุปยอดภาษีถูกหัก ณ ที่จ่าย</h3>
        </div>
        <div className="p-4 space-y-3.5">
          <div className="p-3.5 rounded-2xl bg-black/40 border border-white/5">
            <div className="text-[12px] font-semibold text-white/50">ยอดภาษีถูกหักรวมทั้งช่วง</div>
            <div className="text-2xl font-bold font-mono text-right text-nexus-teal mt-1">
              {money(summary.whtAmount)}
            </div>
            <div className="flex items-center justify-between text-[11px] text-white/40 mt-1.5">
              <span>จำนวน {summary.count} ใบเสร็จ</span>
              <span className="font-mono">ฐานภาษี {money(summary.whtBase)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-400">
                <CheckCircle2 size={13} />
                <span>ได้รับแล้ว</span>
              </div>
              <div className="font-mono font-bold text-right text-[14px] text-emerald-400 mt-1.5">
                {money(summary.receivedAmount)}
              </div>
              <div className="text-[11px] text-white/50 text-right mt-0.5">{summary.receivedCount} ใบ</div>
            </div>

            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-400">
                <Clock size={13} />
                <span>ยังค้างรับ</span>
              </div>
              <div className="font-mono font-bold text-right text-[14px] text-amber-400 mt-1.5">
                {money(summary.pendingAmount)}
              </div>
              <div className="text-[11px] text-white/50 text-right mt-0.5">{summary.pendingCount} ใบ</div>
            </div>
          </div>

          {/* แถบความคืบหน้าการเก็บหนังสือ 50 ทวิ */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-white/60">ความคืบหน้าได้รับหนังสือ 50 ทวิ</span>
              <span className="font-mono font-bold text-nexus-teal">{receivedPercent}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden opacity-50">
              <div
                className="h-full rounded-full bg-nexus-teal transition-all duration-300"
                style={{ width: `${receivedPercent}%` }}
              />
            </div>
          </div>
        </div>
      </GlassCard>

      {/* การ์ดลูกค้าที่ค้างส่งหนังสือ 50 ทวิ สูงสุด */}
      <GlassCard accentColor="blue" className="p-0 overflow-hidden">
        <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full bg-nexus-blue/15 border border-nexus-blue/30 text-[11px] font-mono font-bold text-nexus-blue">
            02
          </span>
          <h3 className="text-[14px] font-bold text-white">ลูกค้าค้างส่ง 50 ทวิ สูงสุด</h3>
        </div>
        <div className="p-4 space-y-2.5">
          {topPendingCustomers.length === 0 ? (
            <div className="py-6 text-center text-[12px] text-white/40">
              ไม่มีลูกค้าค้างส่งหนังสือรับรองในช่วงนี้
            </div>
          ) : (
            topPendingCustomers.map((c) => {
              const key = customerKeyOf(c);
              return (
                <div
                  key={key}
                  className="p-3 rounded-2xl bg-black/30 border border-white/5 flex items-center justify-between gap-2 hover:border-nexus-blue/30 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-bold text-white truncate" title={c.customerName}>
                      {c.customerName}
                    </div>
                    <div className="text-[11px] text-amber-400 font-mono mt-0.5">
                      ค้าง {c.pendingCount} ใบ · {money(c.pendingAmount)} บาท
                    </div>
                  </div>
                  <PillButton
                    variant="glass"
                    className="h-8 px-2.5 text-[11px] shrink-0"
                    onClick={() => handleSelectCustomer(c)}
                  >
                    กรอง
                  </PillButton>
                </div>
              );
            })
          )}
        </div>
      </GlassCard>
    </div>
  );

  return (
    <>
      <NexusPageLayout header={header} leftContent={leftContent} rightSidebar={rightSidebar} />
      <Toast
        message={toast.message}
        isVisible={toast.isVisible}
        onClose={() => setToast((prev) => ({ ...prev, isVisible: false }))}
      />
    </>
  );
}
