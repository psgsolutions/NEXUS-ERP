"use client";

import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useToday } from "@/hooks/useToday";
import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShoppingBag,
  ShoppingCart,
  Truck,
  FileCheck,
  Plus,
  Search,
  Building2,
  Clock,
  TrendingDown,
  BarChart2,
  AlertCircle,
  Activity,
  Box,
  ChevronRight,
  ShieldCheck,
  ClipboardList,
  UserPlus,
  Filter,
  FileSpreadsheet,
} from "lucide-react";
import {
  PillButton,
  PillLink,
  PillInput,
  MasterMetricCard,
  cn,
  Modal,
  Toast,
  NexusTable,
  NexusTableRow,
  NexusTableCell,
  StatusBadge,
  PillTabs,
  GlassCard,
  PillSelect,
  NexusDataField,
  NexusSearchInput,
  EmptyTableRow,
  ActiveFilterChips,
  RowActionMenu
} from "@/components/ui/Base";
import { DocumentFlowStepper } from "@/components/ui/DocumentFlowStepper";
import { SkeletonRows } from "@/components/ui/MicroInteractions";
import { useAuth } from "@/context/AuthContext";


import { useSharedDocs } from "@/hooks/useSharedDocs";
import { createExpenseFromPO, createWHTFromExpense } from "@/lib/procurement-service";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useSuppliers } from "@/hooks/useCustomers";
import { normalizePoStatus } from "@/lib/procurement-status";
import { sumBaht, topSums } from "@/lib/money";
import { SecureDeleteAction } from "@/components/ui/SecureDeleteAction";
import { DocumentPdfModal, DocumentPrintButton } from "@/components/documents/DocumentPdfViewer";
import { useSystemDialog } from "@/context/DialogContext";
import { apiFetch } from "@/lib/api-client";
import { can } from "@/lib/permissions";

import { SupplierModal } from "@/components/commerce/SupplierModal";
import { WHTModal } from "@/components/commerce/WHTModal";
import { useUrlTab } from "@/hooks/useUrlTab";
import { addDays, dateKeyIn, thisMonthIn } from "@/lib/datetime";

type ProcSubModule = "suppliers" | "pr" | "po" | "receipt" | "expense" | "wht";

export default function ProcurementPage() {
  const { user, companyId, roles } = useAuth();
  const router = useRouter();
  const { showPrompt, showAlert } = useSystemDialog();
  const [printDoc, setPrintDoc] = useState<{ type: string; id: string; title: string } | null>(null);
  const print = (type: string, id: string, title: string) => setPrintDoc({ type, id, title });
  // 50 ทวิ มีเลขที่ต่อเนื่อง: ยกเลิก (เก็บเอกสารไว้) แทนการลบ
  const cancelWht = async (w: any) => {
    const reason = await showPrompt(`ระบุเหตุผลที่ยกเลิกหนังสือรับรอง ${w.id}`, "ยกเลิกหนังสือรับรองหัก ณ ที่จ่าย", "เช่น ออกผิดรายการ");
    if (!reason?.trim()) return;
    const res = await apiFetch("/api/documents/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, kind: "wht", id: w._docId || w.id, reason: reason.trim() }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.success) return void showAlert(d.error || "ยกเลิกไม่สำเร็จ", "แจ้งเตือน", "error");
    showToast(`ยกเลิก ${w.id} แล้ว`);
  };
  const [activeTab, setActiveTab] = useUrlTab<ProcSubModule>("pr");
  const [modalActiveTab, setModalActiveTab] = useState("header");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [toast, setToast] = useState({ message: "", isVisible: false });
  const [isSupplierOpen, setIsSupplierOpen] = useState(false);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isWHTOpen, setIsWHTOpen] = useState(false);

  const { data: initialSuppliers, loading: suppliersLoading } = useSuppliers<any>();
  // ใบขอซื้ออยู่ใต้บริษัท (บันทึกจาก /procurement/requests/new)
  const { data: rawPRs, loading: prsLoading } = useRealtimeCollection<any>(`companies/${companyId}/purchase_requests`);
  const initialPRs = rawPRs.map((pr: any) => {
    const st = String(pr.status || "").toUpperCase();
    return {
      ...pr,
      docId: pr.id,
      id: pr.prCode || pr.documentNo || pr.id,
      dept: pr.department || pr.dept || "-",
      project: pr.projectName || pr.projectId || "-",
      amount: Number(pr.totalAmount || 0).toLocaleString("th-TH", { minimumFractionDigits: 2 }),
      status: st === "APPROVED" || st === "CONVERTED" ? "active" : st === "REJECTED" || st === "CANCELLED" ? "danger" : "pending",
    };
  });
  // ใบรับสินค้า (บันทึกโดย /api/inventory/goods-receipt) และใบสั่งซื้ออยู่ใต้บริษัท
  const { data: rawGRs, loading: grsLoading } = useRealtimeCollection<any>(`companies/${companyId}/goods_receipts`);
  const { data: rawPOs, loading: posLoading } = useRealtimeCollection<any>(`companies/${companyId}/purchase_orders`);
  const { timezone } = useCompanySettings();
  const today = useToday();
  // วันที่ของเอกสารตามเขตเวลาบริษัท (timestamp จากฐานข้อมูล)
  const toDay = (v: any) => !v ? "-" : typeof v === "string" ? v.split("T")[0] : v.seconds ? dateKeyIn(v.seconds * 1000, timezone) : "-";
  const initialGRs = rawGRs.map((g: any) => ({
    ...g,
    docId: g.id,
    id: g.grNo || g.grId || g.id,
    po: g.poRef || "-",
    supplier: g.supplier || "-",
    date: toDay(g.receiptDate || g.createdAt),
    warehouse: g.warehouse || "-",
    status: "active",
  }));
  const PO_STATUS_LABEL: Record<string, string> = {
    PENDING_APPROVAL: "รออนุมัติ", APPROVED: "อนุมัติแล้ว", PARTIAL_RECEIVED: "รับบางส่วน", RECEIVED: "รับครบแล้ว", CANCELLED: "ยกเลิก",
  };
  const initialPOs = rawPOs.map((po: any) => {
    const st = normalizePoStatus(po.status);
    return {
      ...po,
      docId: po.id,
      id: po.poCode || po.documentNo || po.id,
      vendor: po.supplierName || po.vendor || po.supplierId || "-",
      totalAmount: Number(po.totalAmount ?? po.netTotal ?? 0),
      normalizedStatus: st,
      approval: PO_STATUS_LABEL[st],
    };
  });
  // ตัวเลขหัวหน้า (ข้อมูลจริง): ยอดสั่งซื้อเดือนนี้, ใบสั่งซื้อรอรับสินค้า, เอกสารรออนุมัติ
  const thisMonth = thisMonthIn();
  const poMonthTotal = sumBaht(initialPOs
    .filter((po: any) => po.normalizedStatus !== "CANCELLED" && !po.isSample && toDay(po.poDate || po.orderDate || po.createdAt).startsWith(thisMonth))
    .map((po: any) => po.totalAmount));
  const poAwaitingReceipt = initialPOs.filter((po: any) => ["APPROVED", "PARTIAL_RECEIVED"].includes(po.normalizedStatus)).length;
  const pendingApprovals = initialPOs.filter((po: any) => po.normalizedStatus === "PENDING_APPROVAL").length + initialPRs.filter((pr: any) => pr.status === "pending").length;
  const compactTHB = (n: number) => `฿${n >= 1_000_000 ? (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1_000 ? (n / 1_000).toFixed(0) + "K" : n.toFixed(0)}`;
  // รายการที่ถูกยกเลิก/ลบ (VOID) ไม่แสดง (hook กรองให้)
  const { docs: expenseDocs, loading: expensesLoading } = useSharedDocs(companyId ? `companies/${companyId}/expenses` : "");
  const expensesList: any[] = expenseDocs.map((x) => ({ id: x.docId, ...x.data, _docId: x.docId }));
  const { docs: whtDocs, loading: whtsLoading } = useSharedDocs(companyId ? `companies/${companyId}/withholding_taxes` : "");
  const whtList: any[] = whtDocs.map((x) => ({ id: x.docId, ...x.data, _docId: x.docId }));
  const yearAgo = addDays(today, -365);
  const topSuppliers = topSums(initialPOs
    .filter((po: any) => po.normalizedStatus !== "CANCELLED" && !po.isSample && toDay(po.poDate || po.orderDate || po.createdAt) >= yearAgo)
    .map((po: any) => [po.vendor, po.totalAmount]));
  const topPayables = topSums(expensesList
    .filter((e: any) => !e.isSample && e.isDeleted !== true && !String(e.status || "").startsWith("Paid"))
    .map((e: any) => [e.supplierName || e.vendor || e.employeeName || "-", e.balance ?? e.totalAmount]));

  const filteredSuppliers = (initialSuppliers || []).filter(s =>
    (s.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    (s.id || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredPRs = (initialPRs || []).filter(p =>
    (p.requester || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    (p.id || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    (p.dept || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredGRs = (initialGRs || []).filter(g =>
    (g.supplier || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    (g.id || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    (g.po || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredPOs = (initialPOs || []).filter(p =>
    (p.vendor || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    (p.id || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredExpenses = expensesList.filter(e =>
    (e.id || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    (e.poRef || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredWHTs = whtList.filter(w =>
    (w.id || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    (w.expenseId || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  const showToast = (message: string) => {
    setToast({ message, isVisible: true });
  };

  const tabs = [
    { id: "pr", label: "ใบขอซื้อ", icon: <ClipboardList size={14} /> },
    { id: "po", label: "ใบสั่งซื้อ", icon: <ShoppingCart size={14} /> },
    { id: "receipt", label: "รับสินค้า", icon: <Truck size={14} /> },
    { id: "expense", label: "บันทึกรายจ่าย", icon: <Activity size={14} /> },
    { id: "wht", label: "ภาษีหัก ณ ที่จ่าย", icon: <ShieldCheck size={14} /> },
    { id: "suppliers", label: "ข้อมูลคู่ค้า", icon: <Building2 size={14} /> },
  ];

  const procurementFlowSteps = [
    { id: "pr", label: "ใบขอซื้อ", icon: <ClipboardList size={14} /> },
    { id: "po", label: "ใบสั่งซื้อ", icon: <ShoppingCart size={14} /> },
    { id: "receipt", label: "รับสินค้า", icon: <Truck size={14} /> },
    { id: "expense", label: "บันทึกรายจ่าย", icon: <Activity size={14} /> },
  ];

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-transparent">

      {/* Compact Module Header — icon + title + inline metric chips on same plane */}
      <header className="px-6 py-2.5 min-h-[60px] border-b border-white/5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-black/20 shrink-0">
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-nexus-teal/10 flex items-center justify-center text-nexus-teal shadow-lg border border-nexus-teal/10">
            <ShoppingCart size={20} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white tracking-tight leading-none">ระบบบริหารงานจัดซื้อ</h1>
            <p className="text-xs font-semibold text-white/60 mt-1 leading-none">ใบขอซื้อ ใบสั่งซื้อ รับสินค้า ตั้งเบิก และข้อมูลคู่ค้า</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div role="button" tabIndex={0} title="คลิกเพื่อดูใบสั่งซื้อ" onClick={() => setActiveTab("po")} onKeyDown={(e) => { if (e.key === "Enter") (() => setActiveTab("po"))(); }} className="cursor-pointer px-4 py-1.5 bg-black/40 border border-white/5 rounded-xl flex items-center gap-2.5 min-w-[130px] transition-all hover:border-nexus-teal/30 hover:bg-white/[0.03]">
            <div className="w-8 h-8 rounded-lg bg-nexus-teal/10 flex items-center justify-center text-nexus-teal border border-nexus-teal/20 shrink-0">
              <ShoppingBag size={16} />
            </div>
            <div className="flex flex-col justify-center">
              <span className="text-sm font-medium text-white/60 tracking-widest leading-none">ยอดสั่งซื้อเดือนนี้</span>
              <span className="text-[17px] font-bold text-nexus-teal mt-0.5 mono-numbers leading-none" title={`฿${poMonthTotal.toLocaleString("th-TH", { minimumFractionDigits: 2 })}`}>{compactTHB(poMonthTotal)}</span>
            </div>
          </div>
          <div role="button" tabIndex={0} title="คลิกเพื่อไปรับสินค้า" onClick={() => setActiveTab("receipt")} onKeyDown={(e) => { if (e.key === "Enter") (() => setActiveTab("receipt"))(); }} className="cursor-pointer px-4 py-1.5 bg-black/40 border border-white/5 rounded-xl flex items-center gap-2.5 min-w-[130px] transition-all hover:border-nexus-blue/30 hover:bg-white/[0.03]">
            <div className="w-8 h-8 rounded-lg bg-nexus-blue/10 flex items-center justify-center text-nexus-blue border border-nexus-blue/20 shrink-0">
              <Clock size={16} />
            </div>
            <div className="flex flex-col justify-center">
              <span className="text-sm font-medium text-white/60 tracking-widest leading-none">รอรับสินค้า</span>
              <span className="text-[17px] font-bold text-nexus-blue mt-0.5 mono-numbers leading-none">{poAwaitingReceipt} ใบ</span>
            </div>
          </div>
          <div role="button" tabIndex={0} title="คลิกเพื่อดูใบขอซื้อที่รออนุมัติ" onClick={() => setActiveTab("pr")} onKeyDown={(e) => { if (e.key === "Enter") (() => setActiveTab("pr"))(); }} className="cursor-pointer px-4 py-1.5 bg-black/40 border border-white/5 rounded-xl flex items-center gap-2.5 min-w-[130px] transition-all hover:border-warning/30 hover:bg-white/[0.03]">
            <div className="w-8 h-8 rounded-lg bg-warning/10 flex items-center justify-center text-warning border border-warning/20 shrink-0">
              <AlertCircle size={16} />
            </div>
            <div className="flex flex-col justify-center">
              <span className="text-sm font-medium text-white/60 tracking-widest leading-none">รออนุมัติ</span>
              <span className="text-[17px] font-bold text-warning mt-0.5 mono-numbers leading-none">{pendingApprovals} ฉบับ</span>
            </div>
          </div>
        </div>
      </header>

      {/* Tab Navigation & Actions */}
      <section className="module-toolbar">
        <PillTabs className="module-tabs flex-1 min-w-[min(100%,520px)]"
          tabs={tabs}
          activeTab={activeTab}
          onTabChange={(id: any) => setActiveTab(id)}
        />
        <div className="module-toolbar-actions">
           {activeTab === "suppliers" && (
             <PillButton variant="glass" className="h-8 px-4" onClick={() => router.push("/procurement/supplier-prices")} title="นำเข้าตารางราคาซื้อแยกผู้ขายจาก Excel (ราคา List / ราคาที่ได้จริง)" data-sp-open>
               <FileSpreadsheet size={14} className="mr-1.5" /> นำเข้าราคาผู้ขาย
             </PillButton>
           )}
           <PillButton
              variant="primary"
              className="h-8 px-5 shadow-neon-teal"
              onClick={() => {
                 if (activeTab === "suppliers") router.push("/procurement/suppliers/new");
                 else if (activeTab === "pr") router.push("/procurement/requests/new");
                 else if (activeTab === "receipt") router.push("/inventory/in/new");
                 else if (activeTab === "expense") router.push("/finance/expense-claims/new");
                 else if (activeTab === "wht") router.push("/procurement/wht/new");
                 else router.push("/procurement/orders/new");
              }}
           >
              {activeTab === "suppliers" ? <UserPlus size={14} className="mr-1.5" /> :
               activeTab === "pr" ? <ClipboardList size={14} className="mr-1.5" /> :
               activeTab === "receipt" ? <Truck size={14} className="mr-1.5" /> :
               <ShoppingCart size={14} className="mr-1.5" />}
              {
                 activeTab === "suppliers" ? "ลงทะเบียนคู่ค้าใหม่" :
                 activeTab === "pr" ? "เปิดใบขอซื้อ" :
                 activeTab === "receipt" ? "บันทึกรับสินค้า" :
                 "ออกใบสั่งซื้อ"
              }
           </PillButton>
        </div>
      </section>

      {/* Main Content Scroll Area */}
      <div className="flex-1 min-h-0 overflow-y-auto xl:overflow-hidden custom-scrollbar">
      <div className="p-5 space-y-3 max-w-[1800px] mx-auto xl:h-full">

      <div className="flex flex-col xl:flex-row items-start xl:items-stretch gap-4 xl:h-full">
        <div className="flex-1 w-full min-w-0 space-y-3 xl:h-full xl:overflow-y-auto custom-scrollbar xl:pr-2 xl:-mt-1 xl:pt-1">

          <div className="space-y-3">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div className="flex items-center gap-4 shrink-0">
                 <Activity className="text-nexus-teal" size={24} />
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-white/20 uppercase tracking-widest">เอกสารจัดซื้อทั้งหมด</p>
                    <h2 className="text-xl font-bold text-white uppercase">ทะเบียนข้อมูลจัดซื้อ</h2>
                  </div>
              </div>
              {/* Document Sequence Visualizer */}
              {procurementFlowSteps.some(s => s.id === activeTab) && (
                <div className="hidden xl:block">
                   <DocumentFlowStepper activeTab={activeTab} onStepClick={(id) => setActiveTab(id as any)} steps={procurementFlowSteps} />
                </div>
              )}
            </div>

            {/* Tactical Command Bar */}
            <div className="flex flex-col md:flex-row items-center gap-4 bg-white/[0.01] p-1.5 rounded-full border border-white/5 backdrop-blur-md">
               <NexusSearchInput
                 placeholder={
                    activeTab === "suppliers" ? "ค้นหาชื่อคู่ค้า, เลขผู้เสียภาษี..." :
                    activeTab === "pr" ? "ค้นหาใบขอซื้อ, ผู้ขอ, แผนก..." :
                    activeTab === "receipt" ? "ค้นหาเลขใบรับสินค้า, ใบสั่งซื้อ..." :
                    "ค้นหาเลขที่เอกสาร หรือข้อมูลในตารางนี้..."
                 }
                 value={searchQuery}
                 onChange={(e) => setSearchQuery(e.target.value)}
                 className="flex-1"
                 kbd="F"
               />
               <div className="flex items-center gap-2 pr-1.5">
                  <PillButton variant="glass" className="h-9 w-9 p-0 rounded-full border-white/5 hover:border-nexus-teal/30 hover:bg-nexus-teal/5">
                    <Filter size={18} className="text-white/40" />
                  </PillButton>
               </div>
            </div>
            <ActiveFilterChips
              chips={searchQuery.trim() ? [{ key: "search", label: "คำค้น", value: searchQuery.trim(), onRemove: () => setSearchQuery("") }] : []}
            />

            <GlassCard accentColor="teal" className="p-0 overflow-hidden min-h-[640px] flex flex-col justify-between">
               <div className="overflow-x-auto custom-scrollbar flex-1 w-full">
                 {activeTab === "suppliers" ? (
                    <NexusTable pageSize={25} stickyMaxHeight="max-h-[68vh]" headers={["รหัสคู่ค้า", "ชื่อคู่ค้า / นิติบุคคล", "หมวดหมู่", "เบอร์โทรศัพท์", "สถานะ"]}>
                       {suppliersLoading && filteredSuppliers.length === 0 ? (
                         <SkeletonRows variant="table" rows={6} columns={5} />
                       ) : filteredSuppliers.length === 0 ? (
                         <EmptyTableRow
                           colSpan={5}
                           icon={<Building2 size={20} />}
                           title={searchQuery.trim() ? "ไม่พบคู่ค้าที่ค้นหา" : "ยังไม่มีข้อมูลคู่ค้า"}
                           description={searchQuery.trim() ? undefined : "ลงทะเบียนผู้จำหน่ายเพื่อเชื่อมราคาทุนและออกใบสั่งซื้อ"}
                           filtered={searchQuery.trim().length > 0}
                           searchQuery={searchQuery}
                           onClearFilter={() => setSearchQuery("")}
                           actionLabel="ลงทะเบียนคู่ค้าใหม่"
                           actionIcon={<UserPlus size={14} />}
                           onAction={() => router.push("/procurement/suppliers/new")}
                         />
                       ) : filteredSuppliers.map(s => (
                         <SupplierRow key={s.id} {...s} id={s.supplierCode || s.id} name={s.name || s.supplierName} status={s.isActive === false || s.status === "inactive" ? "inactive" : "active"} onClick={() => router.push(`/procurement/suppliers/${encodeURIComponent(s.id)}`)} />
                       ))}
                    </NexusTable>
                 ) : activeTab === "pr" ? (
                    <NexusTable pageSize={25} stickyMaxHeight="max-h-[68vh]" headers={["เลขที่ PR", "ผู้ขอซื้อ", "แผนก", "โครงการอ้างอิง", "ยอดโดยประมาณ", "สถานะ"]}>
                       {prsLoading && filteredPRs.length === 0 ? (
                         <SkeletonRows variant="table" rows={6} columns={6} />
                       ) : filteredPRs.length === 0 ? (
                         <EmptyTableRow
                           colSpan={6}
                           icon={<ClipboardList size={20} />}
                           title={searchQuery.trim() ? "ไม่พบใบขอซื้อที่ค้นหา" : "ยังไม่มีใบขอซื้อ"}
                           description={searchQuery.trim() ? undefined : "เริ่มสร้างใบขอซื้อเพื่อส่งอนุมัติและออกใบสั่งซื้อต่อ"}
                           filtered={searchQuery.trim().length > 0}
                           searchQuery={searchQuery}
                           onClearFilter={() => setSearchQuery("")}
                           actionLabel="เปิดใบขอซื้อ"
                           actionIcon={<ClipboardList size={14} />}
                           onAction={() => router.push("/procurement/requests/new")}
                         />
                       ) : filteredPRs.map(pr => (
                         <PRRow key={pr.docId} {...pr} onPrint={() => print("purchase_request", pr.docId, `ใบขอซื้อ ${pr.id}`)} onClick={() => router.push(`/procurement/requests/${encodeURIComponent(pr.docId)}`)} />
                       ))}
                    </NexusTable>
                 ) : activeTab === "receipt" ? (
                    <NexusTable pageSize={25} stickyMaxHeight="max-h-[68vh]" headers={["เลขที่ GR", "อ้างอิง PO", "ชื่อคู่ค้า", "วันที่รับ", "คลังสินค้า", "สถานะ"]}>
                       {grsLoading && filteredGRs.length === 0 ? (
                         <SkeletonRows variant="table" rows={6} columns={6} />
                       ) : filteredGRs.length === 0 ? (
                         <EmptyTableRow
                           colSpan={6}
                           icon={<Truck size={20} />}
                           title={searchQuery.trim() ? "ไม่พบใบรับสินค้าที่ค้นหา" : "ยังไม่มีรายการรับสินค้า"}
                           description={searchQuery.trim() ? undefined : "บันทึกรับสินค้าเข้าคลังจากใบสั่งซื้อหรือรับสินค้าเข้าโดยตรง"}
                           filtered={searchQuery.trim().length > 0}
                           searchQuery={searchQuery}
                           onClearFilter={() => setSearchQuery("")}
                           actionLabel="บันทึกรับสินค้า"
                           actionIcon={<Truck size={14} />}
                           onAction={() => router.push("/inventory/in/new")}
                         />
                       ) : filteredGRs.map(gr => (
                         <GRRow key={gr.docId} {...gr} onPrint={() => print("goods_receipt", gr.docId, `ใบรับสินค้า ${gr.id}`)} />
                       ))}
                    </NexusTable>
                 ) : activeTab === "po" ? (
                    <NexusTable pageSize={25} stickyMaxHeight="max-h-[68vh]" headers={["เลขที่ PO", "ชื่อคู่ค้า", "ยอดรวมสุทธิ", "การอนุมัติ", "สถานะ", "จัดการ"]}>
                       {posLoading && filteredPOs.length === 0 ? (
                         <SkeletonRows variant="table" rows={6} columns={6} />
                       ) : filteredPOs.length === 0 ? (
                         <EmptyTableRow
                           colSpan={6}
                           icon={<ShoppingCart size={20} />}
                           title={searchQuery.trim() ? "ไม่พบใบสั่งซื้อที่ค้นหา" : "ยังไม่มีใบสั่งซื้อ"}
                           description={searchQuery.trim() ? undefined : "ออกใบสั่งซื้อให้ผู้จำหน่ายหรือแปลงมาจากใบขอซื้อที่อนุมัติแล้ว"}
                           filtered={searchQuery.trim().length > 0}
                           searchQuery={searchQuery}
                           onClearFilter={() => setSearchQuery("")}
                           actionLabel="ออกใบสั่งซื้อ"
                           actionIcon={<ShoppingCart size={14} />}
                           onAction={() => router.push("/procurement/orders/new")}
                         />
                       ) : filteredPOs.map(po => (
                         <PORow key={po.docId} {...po} companyId={companyId || ""} onPrint={() => print("purchase_order", po.docId, `ใบสั่งซื้อ ${po.id}`)} onExpenseCreate={async () => {
                            try {
                              const expId = await createExpenseFromPO(po.docId, companyId || "");
                              showToast(`สร้างใบสำคัญจ่ายสำเร็จ (${expId})`);
                              setActiveTab("expense");
                            } catch (e: any) {
                              showToast(e.message || "เกิดข้อผิดพลาด");
                            }
                         }} onClick={() => router.push(`/procurement/po/${encodeURIComponent(po.docId)}`)} />
                       ))}
                    </NexusTable>
                 ) : activeTab === "expense" ? (
                    <NexusTable pageSize={25} stickyMaxHeight="max-h-[68vh]" headers={["เลขที่ EXP", "อ้างอิง PO", "ชื่อคู่ค้า", "ยอดสุทธิ", "สถานะ", "จัดการ"]}>
                       {expensesLoading && filteredExpenses.length === 0 ? (
                         <SkeletonRows variant="table" rows={6} columns={6} />
                       ) : filteredExpenses.length === 0 ? (
                         <EmptyTableRow
                           colSpan={6}
                           icon={<Activity size={20} />}
                           title={searchQuery.trim() ? "ไม่พบบันทึกรายจ่ายที่ค้นหา" : "ยังไม่มีบันทึกรายจ่าย"}
                           description={searchQuery.trim() ? undefined : "ตั้งหนี้จากใบสั่งซื้อที่อนุมัติแล้ว หรือบันทึกใบเบิกค่าใช้จ่ายใหม่"}
                           filtered={searchQuery.trim().length > 0}
                           searchQuery={searchQuery}
                           onClearFilter={() => setSearchQuery("")}
                           actionLabel="บันทึกรายจ่ายใหม่"
                           actionIcon={<Plus size={14} />}
                           onAction={() => router.push("/finance/expense-claims/new")}
                         />
                       ) : filteredExpenses.map(exp => {
                         const pvRefs: string[] = (Array.isArray(exp.paymentRefs) ? exp.paymentRefs : [])
                           .map((r: any) => String(r || "").trim())
                           .filter(Boolean);
                         const latestPv = pvRefs[pvRefs.length - 1];
                         return (
                           <ExpenseRow key={exp.id} {...exp} companyId={companyId || ""}
                             onClick={latestPv ? () => print("payment", latestPv, `ใบสำคัญจ่าย ${latestPv}`) : undefined}
                             onWhtCreate={async () => {
                              try {
                                const whtId = await createWHTFromExpense(exp.id, companyId || "");
                                showToast(`ออกภาษีหัก ณ ที่จ่ายสำเร็จ (${whtId})`);
                                setActiveTab("wht");
                              } catch (e: any) {
                                showToast(e.message || "เกิดข้อผิดพลาด");
                              }
                           }} />
                         );
                       })}
                    </NexusTable>
                 ) : (
                    <NexusTable pageSize={25} stickyMaxHeight="max-h-[68vh]" headers={["เลขที่ WHT", "อ้างอิง EXP", "ชื่อคู่ค้า", "ยอดฐานภาษี", "ยอดหักภาษี", "สถานะ", "จัดการ"]}>
                       {whtsLoading && filteredWHTs.length === 0 ? (
                         <SkeletonRows variant="table" rows={6} columns={7} />
                       ) : filteredWHTs.length === 0 ? (
                         <EmptyTableRow
                           colSpan={7}
                           icon={<ShieldCheck size={20} />}
                           title={searchQuery.trim() ? "ไม่พบหนังสือรับรองที่ค้นหา" : "ยังไม่มีหนังสือรับรองหัก ณ ที่จ่าย"}
                           description={searchQuery.trim() ? undefined : "ออกหนังสือรับรอง 50 ทวิจากบันทึกรายจ่ายหรือสร้างเอกสารใหม่"}
                           filtered={searchQuery.trim().length > 0}
                           searchQuery={searchQuery}
                           onClearFilter={() => setSearchQuery("")}
                           actionLabel="ออกหนังสือรับรอง 50 ทวิ"
                           actionIcon={<ShieldCheck size={14} />}
                           onAction={() => router.push("/procurement/wht/new")}
                         />
                       ) : filteredWHTs.map(wht => (
                         <WHTRow key={wht.id} {...wht} companyId={companyId || ""}
                           onPrint={() => print("wht", wht._docId || wht.id, `หนังสือรับรองหัก ณ ที่จ่าย ${wht.id}`)}
                           onCancel={can(roles, "finance:delete") && wht.status !== "Cancelled" && !wht.isSample ? () => cancelWht(wht) : undefined}
                           onClick={() => { setSelectedItem(wht); setIsWHTOpen(true); }}
                         />
                       ))}
                    </NexusTable>
                 )}
               </div>

             </GlassCard>
          </div>

        </div>

        {/* Right Sidebar Status */}
        <div className="w-full xl:w-[25%] shrink-0 space-y-7 xl:h-full xl:overflow-y-auto custom-scrollbar pb-10 xl:pr-1">
           <GlassCard accentColor="blue" className="p-5">
              <h4 className="text-xs font-bold text-nexus-teal tracking-widest mb-4">ผู้จำหน่ายที่สั่งซื้อมากที่สุด (12 เดือน)</h4>
              <div className="space-y-2.5">
                 {topSuppliers.length === 0 && <p className="text-[12px] text-white/40">ยังไม่มีใบสั่งซื้อ</p>}
                 {topSuppliers.map(([name, total]) => (
                   <div key={name} className="space-y-1">
                     <div className="flex justify-between gap-2 text-[12px]"><span className="text-white/80 truncate">{name}</span><span className="font-mono text-white shrink-0">{compactTHB(total)}</span></div>
                     <div className="h-1.5 bg-white/5 rounded-full overflow-hidden"><div className="h-full bg-nexus-teal" style={{ width: `${Math.round((total / topSuppliers[0][1]) * 100)}%` }} /></div>
                   </div>
                 ))}
              </div>
           </GlassCard>

           <GlassCard accentColor="purple" className="p-5">
              <h4 className="text-xs font-bold text-white/70 tracking-widest mb-4">ยอดค้างจ่ายผู้จำหน่าย</h4>
              <div className="space-y-2">
                 {topPayables.length === 0 && <p className="text-[12px] text-white/40">ไม่มียอดค้างจ่าย</p>}
                 {topPayables.map(([name, total]) => (
                   <div key={name} className="flex justify-between gap-2 text-[12px]"><span className="text-white/70 truncate">{name}</span><span className="font-mono text-warning shrink-0">{compactTHB(total)}</span></div>
                 ))}
              </div>
           </GlassCard>
        </div>
      </div>
      </div>
      </div>

      {/* Procurement Management Modal */}












      <DocumentPdfModal open={!!printDoc} onClose={() => setPrintDoc(null)} source={printDoc ? { type: printDoc.type, id: printDoc.id } : undefined} title={printDoc?.title || ""} />

      <Toast
        message={toast.message}
        isVisible={toast.isVisible}
        onClose={() => setToast(prev => ({ ...prev, isVisible: false }))}
      />
    </div>
  );
}

function SupplierRow({ id, name, category, phone, status, onClick }: { id: string, name: string, category: string, phone: string, status: "active" | "inactive", onClick?: () => void }) {
  return (
    <NexusTableRow onClick={onClick}>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
         <p className="font-mono text-sm text-nexus-blue font-medium tracking-tighter text-center w-full">{id}</p>
      </NexusTableCell>
      <NexusTableCell className="w-full font-bold text-white/80 group-hover:text-white transition-colors">{name}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center text-sm font-medium text-white/60 uppercase tracking-[0.1em]">{category}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center font-mono text-[12px] text-white/60">{phone}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <StatusBadge status={status} label={status === "active" ? "ใช้งาน" : "ระงับ"} />
      </NexusTableCell>
    </NexusTableRow>
  );
}

function GRRow({ id, po, supplier, date, warehouse, status, onClick, onPrint }: { id: string, po: string, supplier: string, date: string, warehouse: string, status: "active" | "pending" | "danger", onClick?: () => void, onPrint?: () => void }) {
  return (
    <NexusTableRow onClick={onClick}>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
         <p className="font-mono text-sm text-nexus-teal font-medium tracking-tighter text-center w-full">{id}</p>
      </NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center font-mono text-[11px] text-white/60 uppercase tracking-widest">{po}</NexusTableCell>
      <NexusTableCell className="w-full font-bold text-white/80 group-hover:text-white transition-colors">{supplier}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center text-white/60 font-bold">{date}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center text-sm font-medium text-white/40 uppercase">{warehouse}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <span className="inline-flex items-center gap-1.5"><StatusBadge status={status} label="รับเข้าแล้ว" /><DocumentPrintButton onPrint={onPrint} label={id} /></span>
      </NexusTableCell>
    </NexusTableRow>
  );
}

function PRRow({ id, requester, dept, project, amount, status, onClick, onPrint }: { id: string, requester: string, dept: string, project: string, amount: string, status: "active" | "pending" | "danger", onClick?: () => void, onPrint?: () => void }) {
  return (
    <NexusTableRow onClick={onClick}>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
         <p className="font-mono text-sm text-nexus-purple font-medium tracking-tighter text-center w-full">{id}</p>
      </NexusTableCell>
      <NexusTableCell className="w-full font-bold text-white/80 group-hover:text-white transition-colors">{requester}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center text-sm font-medium text-white/60 uppercase tracking-[0.1em]">{dept}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center text-white/60 font-bold">{project}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-bold text-white mono-numbers">{amount}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <span className="inline-flex items-center gap-1.5"><StatusBadge status={status} label={status === "active" ? "อนุมัติแล้ว" : status === "danger" ? "ยกเลิก" : "รออนุมัติ"} /><DocumentPrintButton onPrint={onPrint} label={id} /></span>
      </NexusTableCell>
    </NexusTableRow>
  );
}

function PORow({ id, docId, vendor, totalAmount, amount, approval, normalizedStatus, isSample, companyId, onExpenseCreate, onClick, onPrint }: any) {
  const displayAmount = totalAmount ? `฿${Number(totalAmount).toLocaleString("th-TH", { minimumFractionDigits: 2 })}` : (amount ? `฿${amount}` : "฿0.00");
  const isApproved = ["APPROVED", "PARTIAL_RECEIVED", "RECEIVED"].includes(normalizedStatus);

  return (
    <NexusTableRow onClick={onClick}>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
         <p className="font-mono text-[12px] text-purple-400 font-medium tracking-tighter text-center w-full">{id}</p>
      </NexusTableCell>
      <NexusTableCell className="w-full font-bold text-white/80">{vendor}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-bold text-white mono-numbers">{displayAmount}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <div className="flex items-center gap-2">
           <div className={cn("w-1.5 h-1.5 rounded-full", isApproved ? "bg-nexus-teal" : "bg-amber-400")} />
           <span className="text-[11px] font-medium text-white/60">{approval}</span>
        </div>
      </NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <StatusBadge
          status={normalizedStatus === "CANCELLED" ? "danger" : normalizedStatus === "RECEIVED" ? "active" : isApproved ? "warning" : "pending"}
          label={normalizedStatus === "CANCELLED" ? "ยกเลิก" : normalizedStatus === "RECEIVED" ? "รับครบแล้ว" : isApproved ? "รอรับสินค้า" : "รออนุมัติ"}
        />
      </NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-end gap-2">
          {onExpenseCreate && isApproved && !isSample && (
             <button onClick={onExpenseCreate} className="px-2 py-1 text-[11px] bg-emerald-500/20 text-emerald-400 rounded hover:bg-emerald-500 hover:text-white transition-colors">รับ+ตั้งหนี้</button>
          )}
          {normalizedStatus === "PENDING_APPROVAL" && (
            <SecureDeleteAction serverKind="purchase_order" documentId={docId} displayName={id} compact />
          )}
          <DocumentPrintButton onPrint={onPrint} label={id} />
        </div>
      </NexusTableCell>
    </NexusTableRow>
  );
}

function ExpenseRow({ id, _docId, poRef, vendor, supplier, totalAmount, amount, balance, paidAmount, vatAmount, apPosted, documentType, status, isSample, whtId, paymentRefs, companyId, onWhtCreate, onClick }: any) {
  const pvRefs: string[] = Array.isArray(paymentRefs) ? paymentRefs : [];
  const displayVendor = vendor || supplier || "-";
  const displayAmount = totalAmount ? `฿${totalAmount.toLocaleString()}` : (amount ? `฿${amount}` : "฿0.00");
  const st = String(status || "");
  const isPaid = st === "Paid" || st === "paid" || st.startsWith("Paid (");
  const isPartial = st === "Partially Paid";
  return (
    <NexusTableRow onClick={onClick}>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
         <p className="font-mono text-[12px] text-nexus-teal font-medium tracking-tighter text-center w-full">{id}</p>
      </NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center font-mono text-[11px] text-white/40">{poRef || "-"}</NexusTableCell>
      <NexusTableCell className="w-full font-bold text-white/80">{displayVendor}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-bold text-white mono-numbers">{displayAmount}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <StatusBadge
          status={isPaid ? "active" : isPartial ? "warning" : "pending"}
          label={isPaid ? "ชำระแล้ว" : isPartial ? `จ่ายบางส่วน (ค้าง ฿${Number(balance || 0).toLocaleString("th-TH")})` : "รอจ่ายเงิน"}
        />
      </NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-end gap-2">
          {!isPaid && !isSample && (
            <PillLink href={`/finance/payments/new?expense=${encodeURIComponent(id)}`} variant="primary" className="h-8 px-3">
              จ่ายชำระ
            </PillLink>
          )}
          <RowActionMenu
            label={`ตัวเลือกเพิ่มเติมสำหรับ ${id}`}
            items={[
              !isPaid && !isSample && !apPosted && !(Number(paidAmount) > 0) && (Number(vatAmount) > 0 || !(poRef && documentType !== "ExpenseClaim"))
                ? {
                    key: "tax-invoice",
                    label: "รับใบกำกับภาษีซื้อ",
                    icon: <FileCheck size={14} />,
                    href: `/finance/purchase-tax-invoice/new?expense=${encodeURIComponent(id)}`,
                    title: "บันทึกใบกำกับภาษีซื้อ ตั้งหนี้ตามวันที่ในใบกำกับ",
                  }
                : null,
              onWhtCreate && !isPaid && !isSample && !whtId
                ? {
                    key: "wht",
                    label: "ออกหนังสือรับรอง 50 ทวิ",
                    icon: <ShieldCheck size={14} />,
                    onClick: onWhtCreate,
                    tone: "teal",
                    title: "ออกหนังสือรับรองการหักภาษี ณ ที่จ่ายล่วงหน้า (หักจริงตอนจ่ายชำระ)",
                  }
                : null,
              pvRefs.length > 0
                ? {
                    key: "pv",
                    label: `ใบสำคัญจ่าย${pvRefs.length > 1 ? ` (${pvRefs.length})` : ""}`,
                    icon: <ClipboardList size={14} />,
                    href: `/finance/payments/${encodeURIComponent(pvRefs[pvRefs.length - 1])}`,
                    title: `ใบสำคัญจ่าย: ${pvRefs.join(", ")}`,
                  }
                : null,
            ]}
          />
          {/* จ่ายเงินแล้วลบไม่ได้ ต้องยกเลิกใบสำคัญจ่ายก่อน */}
          {!(Number(paidAmount) > 0) && <SecureDeleteAction serverKind="expense" documentId={_docId || id} displayName={id} compact />}
        </div>
      </NexusTableCell>
    </NexusTableRow>
  );
}

function WHTRow({ id, expenseId, expRef, vendor, baseAmount, taxAmount, status, onClick, onPrint, onCancel }: any) {
  return (
    <NexusTableRow onClick={onClick}>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
         <p className="font-mono text-[12px] text-amber-500 font-medium tracking-tighter text-center w-full">{id}</p>
      </NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center font-mono text-[11px] text-white/40">{expRef || expenseId || "-"}</NexusTableCell>
      <NexusTableCell className="w-full font-bold text-white/80">{vendor || "-"}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-bold text-white/60 mono-numbers">฿{baseAmount?.toLocaleString() || "0.00"}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-right font-bold text-warning mono-numbers">฿{taxAmount?.toLocaleString() || "0.00"}</NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <StatusBadge status={status === "Cancelled" ? "danger" : "active"} label={status === "Cancelled" ? "ยกเลิกแล้ว" : status === 'filed' ? "ยื่นแบบแล้ว" : "ออกเอกสารแล้ว"} />
      </NexusTableCell>
      <NexusTableCell className="w-[1%] whitespace-nowrap text-center">
        <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-end gap-2">
          {onCancel && <button type="button" onClick={onCancel} className="h-8 px-3 rounded-full border border-danger/30 text-danger text-[12px] font-bold hover:bg-danger/10">ยกเลิก</button>}
          <DocumentPrintButton onPrint={onPrint} label={id} />
        </div>
      </NexusTableCell>
    </NexusTableRow>
  );
}


