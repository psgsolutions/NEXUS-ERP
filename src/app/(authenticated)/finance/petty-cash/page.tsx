"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Banknote,
  CheckCircle2,
  Clock,
  Landmark,
  Loader2,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Wallet,
  X,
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
import { useSystemDialog } from "@/context/DialogContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useRealtimeDocument } from "@/hooks/useRealtimeDocument";
import { apiFetch } from "@/lib/api-client";
import { CHART_OF_ACCOUNTS } from "@/lib/chart-of-accounts";
import {
  displayYear,
  formatAmount,
  resolveCompanySettings,
  type CalendarSystem as CalendarMode,
} from "@/lib/company-settings";
import { todayIn } from "@/lib/datetime";
import { fromSatang, toSatang } from "@/lib/money";
import { can } from "@/lib/permissions";
import {
  VOUCHER_STATUS_TH,
  WIP_ACCOUNT,
  adjustLimit,
  normalizeVoucherItems,
  replenishmentJournal,
  voucherTotals,
  type FundSource,
  type VoucherItem,
  type VoucherStatus,
} from "@/lib/petty-cash";

type VoucherFilter = "all" | VoucherStatus;
type PanelMode = "spend" | "replenish" | "setup" | "adjust" | "close" | "cancel";

interface PettyCashFund {
  id: string;
  name: string;
  custodianUid: string;
  custodianName: string;
  limit: number;
  balance: number;
  pendingTotal: number;
  pendingCount: number;
  status: "ACTIVE" | "CLOSED";
  openDate: string;
  closeDate?: string;
  lastReplenishDate?: string;
}

interface PettyCashVoucher {
  id: string;
  voucherNo: string;
  fundId: string;
  fundName: string;
  date: string;
  payee: string;
  items: VoucherItem[];
  total: number;
  vat: number;
  net: number;
  status: VoucherStatus;
  note?: string;
  cancelReason?: string;
  replenishDate?: string;
}

interface SpendLineDraft {
  id: string;
  accountCode: string;
  description: string;
  amount: string;
  vat: string;
  taxInvoiceNo: string;
}

const EXPENSE_ACCOUNTS = [
  ...CHART_OF_ACCOUNTS.filter((a) => a.type === "expense"),
  { code: WIP_ACCOUNT.code, name: WIP_ACCOUNT.name, type: "asset" as const },
];

const emptySpendLine = (): SpendLineDraft => ({
  id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  accountCode: "5300-00",
  description: "",
  amount: "",
  vat: "",
  taxInvoiceNo: "",
});

function formatDateKey(dateKey: string, calendar: CalendarMode): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "-";
  const [y, m, d] = dateKey.split("-").map(Number);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${displayYear(y, calendar)}`;
}

const SOURCE_OPTIONS: { id: FundSource; label: string; icon: React.ReactNode }[] = [
  { id: "TRANSFER", label: "โอนเงิน / ธนาคาร", icon: <Landmark size={14} /> },
  { id: "CASH", label: "เงินสด", icon: <Banknote size={14} /> },
];

export default function PettyCashPage() {
  const router = useRouter();
  const { companyId, roles, user } = useAuth();
  const { showConfirm } = useSystemDialog();
  const canFinance = can(roles, "finance:edit");

  const { data: companyDoc } = useRealtimeDocument<any>(companyId ? `companies/${companyId}` : null);
  const settings = useMemo(() => resolveCompanySettings(companyDoc), [companyDoc]);
  const today = useMemo(() => todayIn(settings.timezone), [settings.timezone]);
  const money = useCallback((n: number) => formatAmount(n, settings.locale), [settings.locale]);
  const fmtDate = useCallback((d: string) => formatDateKey(d, settings.calendar), [settings.calendar]);

  // รายชื่อผู้ใช้ในบริษัท สำหรับเลือกผู้ถือเงินสดย่อยตอนตั้งกองทุน
  const { data: companyUsers } = useRealtimeCollection<any>(companyId && canFinance ? "users" : "");
  const custodianOptions = useMemo(() => {
    return companyUsers
      .filter((u) => !["SUSPENDED", "REJECTED", "PENDING"].includes(String(u.status || "ACTIVE").toUpperCase()))
      .map((u) => {
        const label = String(u.displayName || u.name || u.email || u.id);
        return {
          value: String(u.id),
          label,
          description: String(u.email || ""),
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label, "th"));
  }, [companyUsers]);

  const [funds, setFunds] = useState<PettyCashFund[]>([]);
  const [selectedFundId, setSelectedFundId] = useState("");
  const [vouchers, setVouchers] = useState<PettyCashVoucher[]>([]);
  const [loadingFunds, setLoadingFunds] = useState(false);
  const [loadingVouchers, setLoadingVouchers] = useState(false);
  const [pageError, setPageError] = useState("");

  const [voucherTab, setVoucherTab] = useState<VoucherFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedVoucherNos, setSelectedVoucherNos] = useState<string[]>([]);
  const [printDoc, setPrintDoc] = useState<{ id: string; title: string } | null>(null);

  const [panelMode, setPanelMode] = useState<PanelMode>("spend");
  const [saving, setSaving] = useState(false);
  const [panelError, setPanelError] = useState("");
  const [toast, setToast] = useState({ message: "", isVisible: false });
  const showToast = (message: string) => setToast({ message, isVisible: true });

  // ฟอร์มใบสำคัญจ่าย (spend)
  const [spendDate, setSpendDate] = useState(() => todayIn());
  const [spendPayee, setSpendPayee] = useState("");
  const [spendNote, setSpendNote] = useState("");
  const [spendLines, setSpendLines] = useState<SpendLineDraft[]>([emptySpendLine()]);
  const [lastCreatedVoucher, setLastCreatedVoucher] = useState<{ fundId: string; voucherNo: string; total: number } | null>(null);
  const spendReqKey = useRef("");

  // ฟอร์มตั้งกองทุน (setup)
  const [setupName, setSetupName] = useState("");
  const [setupCustodianUid, setSetupCustodianUid] = useState("");
  const [setupLimit, setSetupLimit] = useState("");
  const [setupDate, setSetupDate] = useState(() => todayIn());
  const [setupSource, setSetupSource] = useState<FundSource>("TRANSFER");
  const [setupBank, setSetupBank] = useState(emptyBank);

  // ฟอร์มเบิกชดเชย (replenish) / ปรับวงเงิน (adjust) / ปิดกองทุน (close)
  const [opDate, setOpDate] = useState(() => todayIn());
  const [opSource, setOpSource] = useState<FundSource>("TRANSFER");
  const [opBank, setOpBank] = useState(emptyBank);
  const [newLimitInput, setNewLimitInput] = useState("");
  const [closeReason, setCloseReason] = useState("");

  // ฟอร์มยกเลิกใบสำคัญจ่าย (cancel)
  const [cancelTarget, setCancelTarget] = useState<PettyCashVoucher | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const postPettyCash = useCallback(
    async (payload: Record<string, unknown>) => {
      const res = await apiFetch("/api/finance/petty-cash", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, ...payload }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || "ดำเนินการไม่สำเร็จ");
      }
      return json;
    },
    [companyId]
  );

  const loadFunds = useCallback(
    async (preferFundId?: string) => {
      if (!companyId) return;
      setLoadingFunds(true);
      setPageError("");
      try {
        const res = await postPettyCash({ action: "list" });
        const list: PettyCashFund[] = (res.funds || []).sort((a: PettyCashFund, b: PettyCashFund) => {
          if (a.status !== b.status) return a.status === "ACTIVE" ? -1 : 1;
          return String(a.name || "").localeCompare(String(b.name || ""), "th");
        });
        setFunds(list);
        setSelectedFundId((prev) => {
          const target = preferFundId || prev;
          if (target && list.some((f) => f.id === target)) return target;
          return list[0]?.id || "";
        });
      } catch (e: any) {
        setPageError(e?.message || "โหลดรายการกองทุนเงินสดย่อยไม่สำเร็จ");
      } finally {
        setLoadingFunds(false);
      }
    },
    [companyId, postPettyCash]
  );

  const loadVouchers = useCallback(
    async (fundId: string) => {
      if (!companyId || !fundId) {
        setVouchers([]);
        return;
      }
      setLoadingVouchers(true);
      try {
        const res = await postPettyCash({ action: "list", fundId });
        if (res.fund) {
          setFunds((prev) => prev.map((f) => (f.id === res.fund.id ? res.fund : f)));
        }
        setVouchers(res.vouchers || []);
        setSelectedVoucherNos([]);
      } catch (e: any) {
        setPageError(e?.message || "โหลดรายการใบสำคัญจ่ายไม่สำเร็จ");
        setVouchers([]);
      } finally {
        setLoadingVouchers(false);
      }
    },
    [companyId, postPettyCash]
  );

  useEffect(() => {
    loadFunds();
  }, [loadFunds]);

  useEffect(() => {
    if (selectedFundId) {
      loadVouchers(selectedFundId);
    } else {
      setVouchers([]);
    }
  }, [selectedFundId, loadVouchers]);

  const selectedFund = useMemo(
    () => funds.find((f) => f.id === selectedFundId) || null,
    [funds, selectedFundId]
  );

  const isCustodian = Boolean(selectedFund && user?.uid && selectedFund.custodianUid === user.uid);
  const canSpend = Boolean(selectedFund && selectedFund.status === "ACTIVE" && (canFinance || isCustodian));

  // กรองใบสำคัญจ่าย
  const filteredVouchers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vouchers.filter((v) => {
      if (voucherTab !== "all" && v.status !== voucherTab) return false;
      if (!q) return true;
      const itemText = (v.items || []).map((it) => `${it.accountCode} ${it.description}`).join(" ").toLowerCase();
      return (
        String(v.voucherNo || "").toLowerCase().includes(q) ||
        String(v.payee || "").toLowerCase().includes(q) ||
        itemText.includes(q)
      );
    });
  }, [vouchers, voucherTab, searchQuery]);

  const pendingVouchers = useMemo(
    () => vouchers.filter((v) => v.status === "PENDING"),
    [vouchers]
  );

  const voucherCounts = useMemo(() => {
    let pending = 0;
    let reimbursed = 0;
    let cancelled = 0;
    for (const v of vouchers) {
      if (v.status === "PENDING") pending++;
      else if (v.status === "REIMBURSED") reimbursed++;
      else if (v.status === "CANCELLED") cancelled++;
    }
    return { all: vouchers.length, pending, reimbursed, cancelled };
  }, [vouchers]);

  // ยอดรวมใบสำคัญจ่ายที่กำลังกรอก
  const spendTotals = useMemo(
    () =>
      voucherTotals(
        spendLines.map((l) => ({
          amount: Number(l.amount) || 0,
          vat: Number(l.vat) || 0,
        }))
      ),
    [spendLines]
  );

  const spendOverBalance = Boolean(
    selectedFund && toSatang(spendTotals.total) > toSatang(selectedFund.balance)
  );

  // ตัวอย่างลงบัญชีเบิกชดเชย
  const replenishChosen = useMemo(() => {
    if (selectedVoucherNos.length > 0) {
      return pendingVouchers.filter((v) => selectedVoucherNos.includes(v.voucherNo));
    }
    return pendingVouchers;
  }, [pendingVouchers, selectedVoucherNos]);

  const replenishPreview = useMemo(() => {
    if (!replenishChosen.length) return null;
    return replenishmentJournal(replenishChosen, opSource);
  }, [replenishChosen, opSource]);

  const adjustPreview = useMemo(() => {
    if (!selectedFund || !newLimitInput) return null;
    return adjustLimit(
      { limit: Number(selectedFund.limit) || 0, balance: Number(selectedFund.balance) || 0 },
      Number(newLimitInput) || 0
    );
  }, [selectedFund, newLimitInput]);

  const toggleSelectVoucher = (voucherNo: string) => {
    setSelectedVoucherNos((prev) =>
      prev.includes(voucherNo) ? prev.filter((x) => x !== voucherNo) : [...prev, voucherNo]
    );
  };

  const updateSpendLine = (id: string, patch: Partial<SpendLineDraft>) => {
    setSpendLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const openMode = (mode: PanelMode) => {
    setPanelMode(mode);
    setPanelError("");
    if (mode === "adjust" && selectedFund) {
      setNewLimitInput(String(selectedFund.limit || ""));
    }
    if (mode === "replenish" || mode === "adjust" || mode === "close") {
      setOpDate(today);
    }
    if (mode === "setup") {
      setSetupDate(today);
    }
  };

  const handleSpendSubmit = async () => {
    if (!selectedFund || !canSpend) return;
    setPanelError("");
    if (!spendPayee.trim()) {
      setPanelError("กรุณาระบุชื่อผู้รับเงิน");
      return;
    }
    if (!spendDate || spendDate > today) {
      setPanelError("วันที่จ่ายไม่ถูกต้องหรือเป็นวันในอนาคต");
      return;
    }
    if (selectedFund.openDate && spendDate < selectedFund.openDate) {
      setPanelError("วันที่จ่ายต้องไม่ก่อนวันที่ตั้งกองทุน");
      return;
    }
    const parsed = normalizeVoucherItems(
      spendLines.map((l) => ({
        accountCode: l.accountCode,
        description: l.description,
        amount: Number(l.amount) || 0,
        vat: Number(l.vat) || 0,
        taxInvoiceNo: l.taxInvoiceNo,
      }))
    );
    if (parsed.error !== undefined) {
      setPanelError(parsed.error);
      return;
    }
    if (toSatang(spendTotals.total) > toSatang(selectedFund.balance)) {
      setPanelError(`ยอดจ่ายเกินเงินสดในมือ (คงเหลือ ${money(selectedFund.balance)} บาท) ให้เบิกชดเชยก่อน`);
      return;
    }

    setSaving(true);
    try {
      if (!spendReqKey.current) spendReqKey.current = crypto.randomUUID();
      const res = await postPettyCash({
        action: "spend",
        fundId: selectedFund.id,
        date: spendDate,
        payee: spendPayee.trim(),
        note: spendNote.trim(),
        items: parsed.items,
        requestKey: spendReqKey.current,
      });
      spendReqKey.current = "";
      setLastCreatedVoucher({ fundId: selectedFund.id, voucherNo: res.voucherNo, total: res.total });
      showToast(`บันทึกใบสำคัญจ่าย ${res.voucherNo} เรียบร้อยแล้ว`);
      setSpendPayee("");
      setSpendNote("");
      setSpendLines([emptySpendLine()]);
      await loadVouchers(selectedFund.id);
    } catch (e: any) {
      setPanelError(e?.message || "บันทึกใบสำคัญจ่ายไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const handleSetupSubmit = async () => {
    if (!canFinance) return;
    setPanelError("");
    if (!setupName.trim()) {
      setPanelError("กรุณาระบุชื่อกองทุน เช่น เงินสดย่อยสำนักงาน");
      return;
    }
    if (!setupCustodianUid) {
      setPanelError("กรุณาเลือกผู้ถือเงินสดย่อย");
      return;
    }
    const lim = Number(setupLimit) || 0;
    if (toSatang(lim) <= 0) {
      setPanelError("กรุณาระบุวงเงินสดย่อยมากกว่า 0");
      return;
    }
    const bErr = bankError(setupSource, setupBank, "จ่ายเงิน");
    if (bErr) {
      setPanelError(bErr);
      return;
    }
    const custodianName = custodianOptions.find((u) => u.value === setupCustodianUid)?.label || setupCustodianUid;

    setSaving(true);
    try {
      const res = await postPettyCash({
        action: "setup",
        name: setupName.trim(),
        custodianUid: setupCustodianUid,
        custodianName,
        limit: lim,
        date: setupDate,
        source: setupSource,
        ...bankPayload(setupSource, setupBank),
      });
      showToast(`ตั้งกองทุน "${setupName.trim()}" วงเงิน ${money(res.limit)} บาท แล้ว`);
      setSetupName("");
      setSetupCustodianUid("");
      setSetupLimit("");
      setPanelMode("spend");
      await loadFunds(res.fundId);
    } catch (e: any) {
      setPanelError(e?.message || "ตั้งกองทุนไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const handleReplenishSubmit = async () => {
    if (!selectedFund || !canFinance) return;
    setPanelError("");
    if (!replenishChosen.length) {
      setPanelError("ไม่มีใบสำคัญจ่ายที่รอเบิกชดเชย");
      return;
    }
    const bErr = bankError(opSource, opBank, "จ่ายเงิน");
    if (bErr) {
      setPanelError(bErr);
      return;
    }
    const ok = await showConfirm(
      `ยืนยันเบิกชดเชยกองทุน "${selectedFund.name}" จำนวน ${replenishChosen.length} ใบ รวม ${money(replenishPreview?.total || 0)} บาท?`
    );
    if (!ok) return;

    setSaving(true);
    try {
      const res = await postPettyCash({
        action: "replenish",
        fundId: selectedFund.id,
        voucherNos: selectedVoucherNos.length > 0 ? selectedVoucherNos : undefined,
        date: opDate,
        source: opSource,
        ...bankPayload(opSource, opBank),
      });
      showToast(`เบิกชดเชย ${res.voucherNos.length} ใบ รวม ${money(res.total)} บาท แล้ว (สร้างรายการบัญชีร่าง)`);
      setPanelMode("spend");
      await loadVouchers(selectedFund.id);
    } catch (e: any) {
      setPanelError(e?.message || "เบิกชดเชยไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustSubmit = async () => {
    if (!selectedFund || !canFinance) return;
    setPanelError("");
    if (!adjustPreview || "error" in adjustPreview) {
      setPanelError(adjustPreview && "error" in adjustPreview ? adjustPreview.error : "กรุณาระบุวงเงินใหม่");
      return;
    }
    const bErr = bankError(opSource, opBank, adjustPreview.delta > 0 ? "จ่ายเงิน" : "รับเงิน");
    if (bErr) {
      setPanelError(bErr);
      return;
    }
    const ok = await showConfirm(
      `ยืนยันปรับวงเงินกองทุน "${selectedFund.name}" เป็น ${money(Number(newLimitInput) || 0)} บาท?`
    );
    if (!ok) return;

    setSaving(true);
    try {
      const res = await postPettyCash({
        action: "adjust",
        fundId: selectedFund.id,
        limit: Number(newLimitInput),
        date: opDate,
        source: opSource,
        ...bankPayload(opSource, opBank),
      });
      showToast(`ปรับวงเงินเป็น ${money(res.limit)} บาท เรียบร้อยแล้ว`);
      setPanelMode("spend");
      await loadVouchers(selectedFund.id);
    } catch (e: any) {
      setPanelError(e?.message || "ปรับวงเงินไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const handleCloseSubmit = async () => {
    if (!selectedFund || !canFinance) return;
    setPanelError("");
    if (selectedFund.pendingCount > 0) {
      setPanelError("ยังมีใบสำคัญจ่ายค้างเบิกชดเชย กรุณาเบิกชดเชยหรือยกเลิกให้หมดก่อนปิดกองทุน");
      return;
    }
    const bErr = bankError(opSource, opBank, "รับเงิน");
    if (bErr) {
      setPanelError(bErr);
      return;
    }
    const ok = await showConfirm(
      `ยืนยันปิดกองทุน "${selectedFund.name}" และคืนเงินสดในมือ ${money(selectedFund.balance)} บาท?`
    );
    if (!ok) return;

    setSaving(true);
    try {
      const res = await postPettyCash({
        action: "close",
        fundId: selectedFund.id,
        date: opDate,
        source: opSource,
        reason: closeReason.trim(),
        ...bankPayload(opSource, opBank),
      });
      showToast(`ปิดกองทุนเรียบร้อยแล้ว คืนเงิน ${money(res.returned)} บาท`);
      setCloseReason("");
      setPanelMode("spend");
      await loadFunds(selectedFund.id);
      await loadVouchers(selectedFund.id);
    } catch (e: any) {
      setPanelError(e?.message || "ปิดกองทุนไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const handleCancelVoucherSubmit = async () => {
    if (!selectedFund || !cancelTarget) return;
    setPanelError("");
    if (!cancelReason.trim()) {
      setPanelError("กรุณาระบุเหตุผลการยกเลิก");
      return;
    }
    const ok = await showConfirm(`ยืนยันยกเลิกใบสำคัญจ่าย ${cancelTarget.voucherNo} (${money(cancelTarget.total)} บาท)?`);
    if (!ok) return;

    setSaving(true);
    try {
      await postPettyCash({
        action: "cancelVoucher",
        fundId: selectedFund.id,
        voucherNo: cancelTarget.voucherNo,
        reason: cancelReason.trim(),
      });
      showToast(`ยกเลิกใบสำคัญจ่าย ${cancelTarget.voucherNo} และคืนเงินสดในมือแล้ว`);
      setCancelTarget(null);
      setCancelReason("");
      setPanelMode("spend");
      await loadVouchers(selectedFund.id);
    } catch (e: any) {
      setPanelError(e?.message || "ยกเลิกใบสำคัญจ่ายไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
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
          <Wallet size={18} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight leading-none">เงินสดย่อย</h1>
          <p className="text-[12px] text-white/60 font-medium mt-1.5 leading-none">
            ระบบกำหนดวงเงิน ใบสำคัญจ่ายเงินสดย่อย (PCV) และเบิกชดเชย · บัญชี 1111-01
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0 flex-wrap">
        <PillButton
          variant="glass"
          className="h-9 px-4 text-[12px] font-bold"
          onClick={() => {
            loadFunds(selectedFundId);
            if (selectedFundId) loadVouchers(selectedFundId);
          }}
          disabled={loadingFunds || loadingVouchers}
        >
          <RefreshCw size={14} className={cn("mr-1.5", (loadingFunds || loadingVouchers) && "animate-spin")} />
          รีเฟรช
        </PillButton>
        {canFinance && (
          <PillButton
            variant="primary"
            className="h-9 px-4 text-[12px] font-bold"
            onClick={() => openMode("setup")}
          >
            <Plus size={14} className="mr-1.5" />
            ตั้งกองทุนใหม่
          </PillButton>
        )}
      </div>
    </div>
  );

  const leftContent = (
    <div className="space-y-5 pb-10">
      {pageError && (
        <div className="p-3.5 rounded-2xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{pageError}</span>
        </div>
      )}

      {/* รายการกองทุนเงินสดย่อย */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-bold text-white">กองทุนเงินสดย่อย ({funds.length})</h2>
          {selectedFund && selectedFund.status === "ACTIVE" && canFinance && (
            <div className="flex items-center gap-2 flex-wrap">
              <PillButton
                variant="save"
                className="h-8 px-3 text-[12px] font-bold"
                onClick={() => openMode("replenish")}
                disabled={pendingVouchers.length === 0}
              >
                <CheckCircle2 size={13} className="mr-1" />
                เบิกชดเชย ({selectedVoucherNos.length > 0 ? selectedVoucherNos.length : pendingVouchers.length})
              </PillButton>
              <PillButton
                variant="glass"
                className="h-8 px-3 text-[12px] font-bold"
                onClick={() => openMode("adjust")}
              >
                <SlidersHorizontal size={13} className="mr-1" />
                ปรับวงเงิน
              </PillButton>
              <PillButton
                variant="danger"
                className="h-8 px-3 text-[12px] font-bold"
                onClick={() => openMode("close")}
                disabled={selectedFund.pendingCount > 0}
              >
                <Lock size={13} className="mr-1" />
                ปิดกองทุน
              </PillButton>
            </div>
          )}
        </div>

        {loadingFunds && funds.length === 0 ? (
          <GlassCard className="py-10 flex items-center justify-center gap-2 text-[14px] text-white/50">
            <Loader2 size={18} className="animate-spin text-nexus-teal" />
            <span>กำลังโหลดกองทุนเงินสดย่อย...</span>
          </GlassCard>
        ) : funds.length === 0 ? (
          <GlassCard className="p-8 text-center space-y-2">
            <p className="text-[14px] font-bold text-white">ยังไม่มีกองทุนเงินสดย่อย</p>
            <p className="text-[12px] text-white/50">
              {canFinance
                ? "กดปุ่ม \"ตั้งกองทุนใหม่\" ด้านขวาบนเพื่อกำหนดวงเงินและเลือกผู้ถือเงินสดย่อย"
                : "ยังไม่มีกองทุนเงินสดย่อยที่คุณเป็นผู้ถือเงิน"}
            </p>
          </GlassCard>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {funds.map((f) => {
              const active = f.id === selectedFundId;
              const pct = f.limit > 0 ? Math.max(0, Math.min(100, Math.round((f.balance / f.limit) * 100))) : 0;
              return (
                <GlassCard
                  key={f.id}
                  accentColor={f.status === "CLOSED" ? "purple" : active ? "teal" : "blue"}
                  className={cn(
                    "p-4 space-y-3 transition-all",
                    active ? "ring-1 ring-nexus-teal/40 bg-nexus-teal/[0.04]" : "opacity-85 hover:opacity-100"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-bold text-white truncate" title={f.name}>
                        {f.name}
                      </h3>
                      <p className="text-[12px] text-white/50 truncate mt-0.5">ผู้ถือเงิน: {f.custodianName}</p>
                    </div>
                    <StatusBadge
                      status={f.status === "ACTIVE" ? "active" : "inactive"}
                      label={f.status === "ACTIVE" ? "ใช้งาน" : "ปิดแล้ว"}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[12px]">
                    <div className="p-2.5 rounded-xl bg-black/30 border border-white/5">
                      <div className="text-[11px] text-white/40">เงินสดในมือ</div>
                      <div className="font-mono font-bold text-[14px] text-nexus-teal text-right mt-0.5">
                        {money(f.balance)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-black/30 border border-white/5">
                      <div className="text-[11px] text-white/40">วงเงินตั้งไว้</div>
                      <div className="font-mono font-bold text-[14px] text-white text-right mt-0.5">
                        {money(f.limit)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-white/50">
                      <span>รอเบิกชดเชย {f.pendingCount || 0} ใบ</span>
                      <span className="font-mono text-amber-400">{money(f.pendingTotal || 0)} บาท</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden opacity-50">
                      <div className="h-full rounded-full bg-nexus-teal" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-white/40 font-mono">เปิด {fmtDate(f.openDate)}</span>
                    <PillButton
                      variant={active ? "primary" : "glass"}
                      className="h-8 px-3 text-[12px]"
                      onClick={() => {
                        setSelectedFundId(f.id);
                        setPanelMode("spend");
                        setPanelError("");
                      }}
                    >
                      {active ? "กำลังดู" : "เลือกกองทุน"}
                    </PillButton>
                  </div>
                </GlassCard>
              );
            })}
          </div>
        )}
      </div>

      {/* ตารางใบสำคัญจ่ายเงินสดย่อยของกองทุนที่เลือก */}
      {selectedFund && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PillTabs
              tabs={[
                { id: "all", label: `ทั้งหมด (${voucherCounts.all})`, icon: <Wallet size={14} /> },
                { id: "PENDING", label: `รอเบิกชดเชย (${voucherCounts.pending})`, icon: <Clock size={14} /> },
                { id: "REIMBURSED", label: `เบิกชดเชยแล้ว (${voucherCounts.reimbursed})`, icon: <CheckCircle2 size={14} /> },
                { id: "CANCELLED", label: `ยกเลิก (${voucherCounts.cancelled})`, icon: <Ban size={14} /> },
              ]}
              activeTab={voucherTab}
              onTabChange={(id) => setVoucherTab(id as VoucherFilter)}
            />
            {canSpend && panelMode !== "spend" && (
              <PillButton variant="primary" className="h-8 px-4 text-[12px] font-bold" onClick={() => openMode("spend")}>
                <Plus size={14} className="mr-1" />
                บันทึกใบสำคัญจ่าย
              </PillButton>
            )}
          </div>

          <NexusSearchInput
            placeholder="ค้นหาเลขที่ PCV, ผู้รับเงิน หรือรายละเอียดค่าใช้จ่าย..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full"
          />

          <GlassCard accentColor="teal" className="p-0 overflow-hidden">
            <div className="px-5 py-3.5 bg-white/[0.04] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="px-2 py-0.5 rounded-full bg-nexus-teal/15 border border-nexus-teal/30 text-[11px] font-mono font-bold text-nexus-teal">
                  PCV
                </span>
                <div>
                  <h2 className="text-[14px] font-bold text-white">ใบสำคัญจ่ายเงินสดย่อย · {selectedFund.name}</h2>
                  <p className="text-[12px] text-white/50">แสดงล่าสุดสูงสุด 200 รายการ</p>
                </div>
              </div>
              {selectedVoucherNos.length > 0 && canFinance && (
                <div className="flex items-center gap-2 text-[12px]">
                  <span className="text-nexus-teal font-bold">เลือก {selectedVoucherNos.length} ใบ</span>
                  <PillButton variant="glass" className="h-8 px-2.5 text-[11px]" onClick={() => setSelectedVoucherNos([])}>
                    ล้างที่เลือก
                  </PillButton>
                </div>
              )}
            </div>

            <div className="p-2 overflow-x-auto custom-scrollbar">
              {loadingVouchers ? (
                <div className="py-14 flex items-center justify-center gap-2 text-[14px] text-white/50">
                  <Loader2 size={18} className="animate-spin text-nexus-teal" />
                  <span>กำลังโหลดใบสำคัญจ่าย...</span>
                </div>
              ) : (
                <NexusTable
                  headers={
                    canFinance
                      ? ["เลือก", "วันที่", "เลขที่ PCV", "ผู้รับเงิน", "รายการจ่าย", "ภาษีซื้อ", "ยอดจ่ายรวม", "สถานะ", "จัดการ"]
                      : ["วันที่", "เลขที่ PCV", "ผู้รับเงิน", "รายการจ่าย", "ภาษีซื้อ", "ยอดจ่ายรวม", "สถานะ", "จัดการ"]
                  }
                  itemCount={filteredVouchers.length}
                >
                  {filteredVouchers.length === 0 ? (
                    <NexusTableRow>
                      <NexusTableCell colSpan={canFinance ? 9 : 8} className="text-center py-14 text-white/40 text-[14px]">
                        ยังไม่มีใบสำคัญจ่ายในกองทุนนี้
                      </NexusTableCell>
                    </NexusTableRow>
                  ) : (
                    filteredVouchers.map((v) => {
                      const canCancelThis = v.status === "PENDING" && (canFinance || isCustodian);
                      const checked = selectedVoucherNos.includes(v.voucherNo);
                      const badgeStatus =
                        v.status === "REIMBURSED" ? "active" : v.status === "CANCELLED" ? "danger" : "warning";
                      return (
                        <NexusTableRow key={v.id} className={cn(checked && "bg-nexus-teal/10")}>
                          {canFinance && (
                            <NexusTableCell className="w-[1%] text-center">
                              {v.status === "PENDING" ? (
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSelectVoucher(v.voucherNo)}
                                  aria-label={`เลือก ${v.voucherNo}`}
                                  className="w-4 h-4 accent-nexus-teal cursor-pointer"
                                />
                              ) : (
                                <span className="text-white/20">-</span>
                              )}
                            </NexusTableCell>
                          )}
                          <NexusTableCell className="w-[1%] whitespace-nowrap font-mono text-[12px] text-white/70">
                            {fmtDate(v.date)}
                          </NexusTableCell>
                          <NexusTableCell className="w-[1%] whitespace-nowrap font-mono font-bold text-[12px] text-nexus-teal">
                            {v.voucherNo}
                          </NexusTableCell>
                          <NexusTableCell className="font-medium text-[14px] text-white">
                            {v.payee}
                          </NexusTableCell>
                          <NexusTableCell>
                            <div className="space-y-0.5">
                              {(v.items || []).slice(0, 2).map((it, idx) => (
                                <div key={idx} className="text-[12px] text-white/80 truncate max-w-[260px]" title={`${it.accountCode} ${it.description}`}>
                                  <span className="font-mono text-nexus-blue mr-1.5">{it.accountCode}</span>
                                  {it.description}
                                </div>
                              ))}
                              {(v.items || []).length > 2 && (
                                <div className="text-[11px] text-white/40">+ อีก {v.items.length - 2} รายการ</div>
                              )}
                            </div>
                          </NexusTableCell>
                          <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-mono text-[12px] text-white/60">
                            {v.vat > 0 ? money(v.vat) : "-"}
                          </NexusTableCell>
                          <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-mono font-bold text-[14px] text-white">
                            {money(v.total)}
                          </NexusTableCell>
                          <NexusTableCell className="w-[1%] whitespace-nowrap">
                            <StatusBadge status={badgeStatus} label={VOUCHER_STATUS_TH[v.status] || v.status} />
                            {v.replenishDate && (
                              <div className="text-[11px] font-mono text-white/40 mt-0.5">{fmtDate(v.replenishDate)}</div>
                            )}
                          </NexusTableCell>
                          <NexusTableCell className="w-[1%] whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <PillButton
                                variant="glass"
                                className="h-8 px-2.5 text-[12px]"
                                onClick={() =>
                                  setPrintDoc({
                                    id: `${selectedFund.id}~${v.voucherNo}`,
                                    title: `ใบสำคัญจ่ายเงินสดย่อย ${v.voucherNo}`,
                                  })
                                }
                              >
                                <Printer size={13} className="mr-1" />
                                พิมพ์
                              </PillButton>
                              {canCancelThis && (
                                <PillButton
                                  variant="danger"
                                  className="h-8 w-8 p-0 flex items-center justify-center"
                                  onClick={() => {
                                    setCancelTarget(v);
                                    setCancelReason("");
                                    setPanelError("");
                                    setPanelMode("cancel");
                                  }}
                                  title="ยกเลิกใบสำคัญจ่าย"
                                  aria-label={`ยกเลิก ${v.voucherNo}`}
                                >
                                  <Ban size={13} />
                                </PillButton>
                              )}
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
      )}
    </div>
  );

  const rightSidebar = (
    <div className="p-4 xl:p-5 space-y-5 pb-10">
      {/* โหมดตั้งกองทุนใหม่ */}
      {panelMode === "setup" && canFinance && (
        <GlassCard accentColor="emerald" className="p-0 overflow-hidden">
          <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-white">ตั้งกองทุนเงินสดย่อยใหม่</h3>
            <PillButton variant="glass" className="h-8 w-8 p-0 flex items-center justify-center" onClick={() => setPanelMode("spend")}>
              <X size={14} />
            </PillButton>
          </div>
          <div className="p-4 space-y-3.5">
            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">
                ชื่อกองทุน <span className="text-red-500 font-bold">*</span>
              </label>
              <PillInput
                value={setupName}
                onChange={(e) => setSetupName(e.target.value.slice(0, 120))}
                maxLength={120}
                placeholder="เช่น เงินสดย่อยสำนักงาน"
                className="w-full h-9 text-[14px]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">
                ผู้ถือเงินสดย่อย <span className="text-red-500 font-bold">*</span>
              </label>
              <SmartSelect
                value={setupCustodianUid}
                onChange={setSetupCustodianUid}
                options={custodianOptions}
                placeholder="พิมพ์ค้นหาชื่อหรืออีเมลพนักงาน..."
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">
                  วงเงิน (บาท) <span className="text-red-500 font-bold">*</span>
                </label>
                <PillInput
                  type="number"
                  min="0"
                  step="0.01"
                  value={setupLimit}
                  onChange={(e) => setSetupLimit(e.target.value)}
                  placeholder="10000"
                  className="w-full h-9 text-[14px] font-mono text-right"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">
                  วันที่ตั้งกองทุน <span className="text-red-500 font-bold">*</span>
                </label>
                <PillInput
                  type="date"
                  value={setupDate}
                  max={today}
                  onChange={(e) => setSetupDate(e.target.value)}
                  className="w-full h-9 text-[14px] font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">จ่ายเงินตั้งวงเงินจาก</label>
              <div className="grid grid-cols-2 gap-1.5">
                {SOURCE_OPTIONS.map((s) => (
                  <PillButton
                    key={s.id}
                    variant={setupSource === s.id ? "primary" : "glass"}
                    className="h-9 px-2 text-[12px] font-bold"
                    onClick={() => setSetupSource(s.id)}
                  >
                    <span className="mr-1">{s.icon}</span>
                    {s.label}
                  </PillButton>
                ))}
              </div>
            </div>

            <BankPaymentFields method={setupSource} value={setupBank} onChange={setSetupBank} purpose="จ่ายเงิน" />

            {panelError && (
              <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold">
                {panelError}
              </div>
            )}

            <PillButton variant="save" className="w-full h-9 text-[14px] font-bold" onClick={handleSetupSubmit} disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin mr-1.5" /> : <CheckCircle2 size={14} className="mr-1.5" />}
              ยืนยันตั้งกองทุน
            </PillButton>
          </div>
        </GlassCard>
      )}

      {/* โหมดเบิกชดเชย */}
      {panelMode === "replenish" && canFinance && selectedFund && (
        <GlassCard accentColor="emerald" className="p-0 overflow-hidden">
          <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-white">เบิกชดเชยเงินสดย่อย</h3>
            <PillButton variant="glass" className="h-8 w-8 p-0 flex items-center justify-center" onClick={() => setPanelMode("spend")}>
              <X size={14} />
            </PillButton>
          </div>
          <div className="p-4 space-y-3.5">
            <div className="p-3 rounded-2xl bg-black/40 border border-white/10 space-y-1 text-[12px]">
              <div className="flex justify-between">
                <span className="text-white/50">กองทุน</span>
                <span className="font-bold text-white">{selectedFund.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">จำนวนใบสำคัญจ่ายที่เบิก</span>
                <span className="font-mono font-bold text-nexus-teal">{replenishChosen.length} ใบ</span>
              </div>
              {replenishPreview && (
                <>
                  <div className="flex justify-between">
                    <span className="text-white/50">ภาษีซื้อ (1151-00)</span>
                    <span className="font-mono text-white">{money(replenishPreview.vat)}</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-white/5 text-[14px] font-bold">
                    <span className="text-white">ยอดเบิกชดเชยรวม</span>
                    <span className="font-mono text-emerald-400">{money(replenishPreview.total)} บาท</span>
                  </div>
                </>
              )}
            </div>

            {replenishPreview && (
              <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/10 space-y-1 text-[11px]">
                <div className="font-bold text-white/60 mb-1">ตัวอย่างรายการบัญชี (ร่าง)</div>
                {replenishPreview.lines.map((l, idx) => (
                  <div key={idx} className="flex justify-between gap-2 font-mono">
                    <span className="text-white/70 truncate">
                      {l.debit > 0 ? "Dr" : "Cr"} {l.accountCode} {l.accountName}
                    </span>
                    <span className="text-white shrink-0">{money(l.debit > 0 ? l.debit : l.credit)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">
                วันที่เบิกชดเชย <span className="text-red-500 font-bold">*</span>
              </label>
              <PillInput type="date" value={opDate} max={today} onChange={(e) => setOpDate(e.target.value)} className="w-full h-9 text-[14px] font-mono" />
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">จ่ายเงินชดเชยจาก</label>
              <div className="grid grid-cols-2 gap-1.5">
                {SOURCE_OPTIONS.map((s) => (
                  <PillButton
                    key={s.id}
                    variant={opSource === s.id ? "primary" : "glass"}
                    className="h-9 px-2 text-[12px] font-bold"
                    onClick={() => setOpSource(s.id)}
                  >
                    <span className="mr-1">{s.icon}</span>
                    {s.label}
                  </PillButton>
                ))}
              </div>
            </div>

            <BankPaymentFields method={opSource} value={opBank} onChange={setOpBank} purpose="จ่ายเงิน" />

            {panelError && (
              <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold">
                {panelError}
              </div>
            )}

            <PillButton
              variant="save"
              className="w-full h-9 text-[14px] font-bold"
              onClick={handleReplenishSubmit}
              disabled={saving || replenishChosen.length === 0}
            >
              {saving ? <Loader2 size={14} className="animate-spin mr-1.5" /> : <CheckCircle2 size={14} className="mr-1.5" />}
              ยืนยันเบิกชดเชย
            </PillButton>
          </div>
        </GlassCard>
      )}

      {/* โหมดปรับวงเงิน */}
      {panelMode === "adjust" && canFinance && selectedFund && (
        <GlassCard accentColor="blue" className="p-0 overflow-hidden">
          <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-white">ปรับวงเงินกองทุน</h3>
            <PillButton variant="glass" className="h-8 w-8 p-0 flex items-center justify-center" onClick={() => setPanelMode("spend")}>
              <X size={14} />
            </PillButton>
          </div>
          <div className="p-4 space-y-3.5">
            <div className="p-3 rounded-2xl bg-black/40 border border-white/10 space-y-1 text-[12px]">
              <div className="flex justify-between">
                <span className="text-white/50">วงเงินปัจจุบัน</span>
                <span className="font-mono font-bold text-white">{money(selectedFund.limit)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">เงินสดในมือ</span>
                <span className="font-mono font-bold text-nexus-teal">{money(selectedFund.balance)}</span>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">
                วงเงินใหม่ (บาท) <span className="text-red-500 font-bold">*</span>
              </label>
              <PillInput
                type="number"
                min="0"
                step="0.01"
                value={newLimitInput}
                onChange={(e) => setNewLimitInput(e.target.value)}
                className="w-full h-9 text-[14px] font-mono text-right"
              />
            </div>

            {adjustPreview && !("error" in adjustPreview) && (
              <div className="p-3 rounded-2xl bg-nexus-blue/10 border border-nexus-blue/25 text-[12px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-white/70">{adjustPreview.delta > 0 ? "เติมเงินเข้ากองทุน" : "คืนเงินจากกองทุน"}</span>
                  <span className="font-mono font-bold text-nexus-teal">{money(Math.abs(adjustPreview.delta))} บาท</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-white/70">เงินสดในมือหลังปรับ</span>
                  <span className="font-mono font-bold text-white">{money(adjustPreview.balance)} บาท</span>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">วันที่ปรับวงเงิน</label>
              <PillInput type="date" value={opDate} max={today} onChange={(e) => setOpDate(e.target.value)} className="w-full h-9 text-[14px] font-mono" />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {SOURCE_OPTIONS.map((s) => (
                <PillButton
                  key={s.id}
                  variant={opSource === s.id ? "primary" : "glass"}
                  className="h-9 px-2 text-[12px] font-bold"
                  onClick={() => setOpSource(s.id)}
                >
                  <span className="mr-1">{s.icon}</span>
                  {s.label}
                </PillButton>
              ))}
            </div>

            <BankPaymentFields
              method={opSource}
              value={opBank}
              onChange={setOpBank}
              purpose={adjustPreview && !("error" in adjustPreview) && adjustPreview.delta < 0 ? "รับเงิน" : "จ่ายเงิน"}
            />

            {panelError && (
              <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold">
                {panelError}
              </div>
            )}

            <PillButton variant="confirm" className="w-full h-9 text-[14px] font-bold" onClick={handleAdjustSubmit} disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin mr-1.5" /> : <SlidersHorizontal size={14} className="mr-1.5" />}
              ยืนยันปรับวงเงิน
            </PillButton>
          </div>
        </GlassCard>
      )}

      {/* โหมดปิดกองทุน */}
      {panelMode === "close" && canFinance && selectedFund && (
        <GlassCard accentColor="purple" className="p-0 overflow-hidden">
          <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-white">ปิดกองทุนเงินสดย่อย</h3>
            <PillButton variant="glass" className="h-8 w-8 p-0 flex items-center justify-center" onClick={() => setPanelMode("spend")}>
              <X size={14} />
            </PillButton>
          </div>
          <div className="p-4 space-y-3.5">
            <div className="p-3 rounded-2xl bg-danger/10 border border-danger/25 text-[12px] text-white/80 space-y-1">
              <div className="font-bold text-danger">คืนเงินสดคงเหลือทั้งหมดเข้าบริษัท</div>
              <div className="flex justify-between">
                <span>เงินที่จะนำส่งคืน</span>
                <span className="font-mono font-bold text-white">{money(selectedFund.balance)} บาท</span>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">วันที่ปิดกองทุน</label>
              <PillInput type="date" value={opDate} max={today} onChange={(e) => setOpDate(e.target.value)} className="w-full h-9 text-[14px] font-mono" />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {SOURCE_OPTIONS.map((s) => (
                <PillButton
                  key={s.id}
                  variant={opSource === s.id ? "primary" : "glass"}
                  className="h-9 px-2 text-[12px] font-bold"
                  onClick={() => setOpSource(s.id)}
                >
                  <span className="mr-1">{s.icon}</span>
                  {s.label}
                </PillButton>
              ))}
            </div>

            <BankPaymentFields method={opSource} value={opBank} onChange={setOpBank} purpose="รับเงิน" />

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">เหตุผลการปิดกองทุน</label>
              <PillInput
                value={closeReason}
                onChange={(e) => setCloseReason(e.target.value.slice(0, 300))}
                maxLength={300}
                placeholder="เช่น จบโครงการ หรือเปลี่ยนผู้ถือเงิน"
                className="w-full h-9 text-[14px]"
              />
            </div>

            {panelError && (
              <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold">
                {panelError}
              </div>
            )}

            <PillButton variant="danger" className="w-full h-9 text-[14px] font-bold" onClick={handleCloseSubmit} disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin mr-1.5" /> : <Lock size={14} className="mr-1.5" />}
              ยืนยันปิดกองทุน
            </PillButton>
          </div>
        </GlassCard>
      )}

      {/* โหมดยกเลิกใบสำคัญจ่าย */}
      {panelMode === "cancel" && cancelTarget && (
        <GlassCard accentColor="purple" className="p-0 overflow-hidden">
          <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-white">ยกเลิกใบสำคัญจ่าย</h3>
            <PillButton variant="glass" className="h-8 w-8 p-0 flex items-center justify-center" onClick={() => setPanelMode("spend")}>
              <X size={14} />
            </PillButton>
          </div>
          <div className="p-4 space-y-3.5">
            <div className="p-3 rounded-2xl bg-black/40 border border-white/10 text-[12px] space-y-1">
              <div className="flex justify-between">
                <span className="text-white/50">เลขที่ PCV</span>
                <span className="font-mono font-bold text-nexus-teal">{cancelTarget.voucherNo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">ยอดที่คืนกลับเงินสดในมือ</span>
                <span className="font-mono font-bold text-white">{money(cancelTarget.total)} บาท</span>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">
                เหตุผลการยกเลิก <span className="text-red-500 font-bold">*</span>
              </label>
              <PillInput
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value.slice(0, 300))}
                maxLength={300}
                placeholder="เช่น บันทึกยอดผิด หรือยกเลิกรายการซื้อ"
                className="w-full h-9 text-[14px]"
              />
            </div>

            {panelError && (
              <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold">
                {panelError}
              </div>
            )}

            <div className="flex items-center gap-2">
              <PillButton variant="danger" className="flex-1 h-9 text-[14px] font-bold" onClick={handleCancelVoucherSubmit} disabled={saving}>
                {saving ? <Loader2 size={14} className="animate-spin mr-1.5" /> : <Ban size={14} className="mr-1.5" />}
                ยืนยันยกเลิก
              </PillButton>
              <PillButton variant="glass" className="h-9 px-4 text-[14px]" onClick={() => setPanelMode("spend")} disabled={saving}>
                กลับ
              </PillButton>
            </div>
          </div>
        </GlassCard>
      )}

      {/* โหมดเริ่มต้น: บันทึกใบสำคัญจ่ายเงินสดย่อย (PCV) */}
      {panelMode === "spend" && selectedFund && canSpend && (
        <GlassCard accentColor="teal" className="p-0 overflow-hidden">
          <div className="px-4 py-3 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-nexus-teal/15 border border-nexus-teal/30 text-[11px] font-mono font-bold text-nexus-teal">
                PCV
              </span>
              <h3 className="text-[14px] font-bold text-white">บันทึกใบสำคัญจ่าย</h3>
            </div>
            <span className="text-[11px] font-mono text-white/60">คงเหลือ {money(selectedFund.balance)}</span>
          </div>

          <div className="p-4 space-y-3.5">
            {lastCreatedVoucher && lastCreatedVoucher.fundId === selectedFund.id && (
              <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
                <div className="flex items-center gap-2 text-[12px] font-bold text-emerald-400">
                  <CheckCircle2 size={14} />
                  <span>ออกใบสำคัญจ่าย {lastCreatedVoucher.voucherNo} แล้ว</span>
                </div>
                <PillButton
                  variant="primary"
                  className="h-8 px-3 text-[12px]"
                  onClick={() =>
                    setPrintDoc({
                      id: `${lastCreatedVoucher.fundId}~${lastCreatedVoucher.voucherNo}`,
                      title: `ใบสำคัญจ่ายเงินสดย่อย ${lastCreatedVoucher.voucherNo}`,
                    })
                  }
                >
                  <Printer size={13} className="mr-1" />
                  พิมพ์ใบสำคัญจ่าย {lastCreatedVoucher.voucherNo}
                </PillButton>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">
                  วันที่จ่าย <span className="text-red-500 font-bold">*</span>
                </label>
                <PillInput
                  type="date"
                  value={spendDate}
                  min={selectedFund.openDate || undefined}
                  max={today}
                  onChange={(e) => setSpendDate(e.target.value)}
                  className="w-full h-9 text-[14px] font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-bold text-white/70 ml-1 block">
                  ผู้รับเงิน <span className="text-red-500 font-bold">*</span>
                </label>
                <PillInput
                  value={spendPayee}
                  onChange={(e) => setSpendPayee(e.target.value.slice(0, 200))}
                  maxLength={200}
                  placeholder="ชื่อร้านค้าหรือผู้รับเงิน"
                  className="w-full h-9 text-[14px]"
                />
              </div>
            </div>

            {/* รายการค่าใช้จ่าย */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-white/70 ml-1">
                  รายการจ่าย ({spendLines.length}) <span className="text-red-500 font-bold">*</span>
                </span>
                {spendLines.length < 30 && (
                  <PillButton
                    variant="glass"
                    className="h-8 px-2.5 text-[11px]"
                    onClick={() => setSpendLines((prev) => [...prev, emptySpendLine()])}
                  >
                    <Plus size={12} className="mr-1" />
                    เพิ่มรายการ
                  </PillButton>
                )}
              </div>

              {spendLines.map((line, idx) => {
                const hasVat = toSatang(line.vat) > 0;
                return (
                  <div key={line.id} className="p-3 rounded-2xl bg-black/35 border border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-bold text-white/50">รายการที่ {idx + 1}</span>
                      {spendLines.length > 1 && (
                        <PillButton
                          variant="danger"
                          className="h-8 w-8 p-0 flex items-center justify-center"
                          onClick={() => setSpendLines((prev) => prev.filter((x) => x.id !== line.id))}
                          aria-label={`ลบรายการที่ ${idx + 1}`}
                        >
                          <Trash2 size={12} />
                        </PillButton>
                      )}
                    </div>

                    <PillSelect
                      value={line.accountCode}
                      onChange={(e) => updateSpendLine(line.id, { accountCode: e.target.value })}
                      className="w-full h-9 text-[12px]"
                    >
                      {EXPENSE_ACCOUNTS.map((a) => (
                        <option key={a.code} value={a.code}>
                          {a.code} · {a.name}
                        </option>
                      ))}
                    </PillSelect>

                    <PillInput
                      value={line.description}
                      onChange={(e) => updateSpendLine(line.id, { description: e.target.value.slice(0, 200) })}
                      maxLength={200}
                      placeholder="รายละเอียด เช่น ค่าน้ำมัน, ค่าทางด่วน, ซื้ออุปกรณ์"
                      className="w-full h-9 text-[14px]"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-0.5">
                        <label className="text-[11px] text-white/50 ml-1 block">ยอดจ่ายรวม</label>
                        <PillInput
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.amount}
                          onChange={(e) => updateSpendLine(line.id, { amount: e.target.value })}
                          placeholder="0.00"
                          className="w-full h-9 text-[14px] font-mono text-right"
                        />
                      </div>
                      <div className="space-y-0.5">
                        <label className="text-[11px] text-white/50 ml-1 block">ภาษีซื้อ (ถ้ามี)</label>
                        <PillInput
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.vat}
                          onChange={(e) => updateSpendLine(line.id, { vat: e.target.value })}
                          placeholder="0.00"
                          className="w-full h-9 text-[14px] font-mono text-right"
                        />
                      </div>
                    </div>

                    {hasVat && (
                      <div className="space-y-0.5">
                        <label className="text-[11px] text-white/60 ml-1 block">
                          เลขที่ใบกำกับภาษี <span className="text-red-500 font-bold">*</span>
                        </label>
                        <PillInput
                          value={line.taxInvoiceNo}
                          onChange={(e) => updateSpendLine(line.id, { taxInvoiceNo: e.target.value.slice(0, 60) })}
                          maxLength={60}
                          placeholder="ระบุเลขที่ใบกำกับภาษีเต็มรูป"
                          className="w-full h-9 text-[14px] font-mono"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-bold text-white/70 ml-1 block">หมายเหตุ</label>
              <PillInput
                value={spendNote}
                onChange={(e) => setSpendNote(e.target.value.slice(0, 500))}
                maxLength={500}
                placeholder="บันทึกเพิ่มเติม (ถ้ามี)"
                className="w-full h-9 text-[14px]"
              />
            </div>

            {/* สรุปยอด */}
            <div className="p-3.5 rounded-2xl bg-nexus-teal/5 border border-nexus-teal/20 space-y-1.5 text-[12px]">
              <div className="flex justify-between">
                <span className="text-white/60">ก่อนภาษี</span>
                <span className="font-mono text-white">{money(spendTotals.net)}</span>
              </div>
              {spendTotals.vat > 0 && (
                <div className="flex justify-between">
                  <span className="text-white/60">ภาษีซื้อ</span>
                  <span className="font-mono text-white">{money(spendTotals.vat)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1.5 border-t border-white/10 text-[14px] font-bold">
                <span className="text-white">รวมจ่ายทั้งสิ้น</span>
                <span className={cn("font-mono", spendOverBalance ? "text-danger" : "text-nexus-teal")}>
                  {money(spendTotals.total)} บาท
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-white/50">
                <span>เงินสดในมือหลังจ่าย</span>
                <span className={cn("font-mono", spendOverBalance ? "text-danger font-bold" : "text-white/70")}>
                  {money(fromSatang(toSatang(selectedFund.balance) - toSatang(spendTotals.total)))} บาท
                </span>
              </div>
            </div>

            {panelError && (
              <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold">
                {panelError}
              </div>
            )}

            <PillButton
              variant="save"
              className="w-full h-9 text-[14px] font-bold"
              onClick={handleSpendSubmit}
              disabled={saving || spendOverBalance}
            >
              {saving ? <Loader2 size={14} className="animate-spin mr-1.5" /> : <CheckCircle2 size={14} className="mr-1.5" />}
              บันทึกใบสำคัญจ่าย (PCV)
            </PillButton>
          </div>
        </GlassCard>
      )}
    </div>
  );

  return (
    <>
      <NexusPageLayout header={header} leftContent={leftContent} rightSidebar={rightSidebar} />
      <DocumentPdfModal
        open={!!printDoc}
        onClose={() => setPrintDoc(null)}
        source={printDoc ? { type: "petty_cash_voucher", id: printDoc.id } : undefined}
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
