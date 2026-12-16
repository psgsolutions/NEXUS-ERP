"use client";
import { useToday } from "@/hooks/useToday";
import React, { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useSystemDialog } from "@/context/DialogContext";
import { 
  ShieldCheck, 
  AlertTriangle,
  ArrowLeft,
  FileText,
  CheckCircle2,
  UploadCloud,
  FileUp,
  Trash2
} from "lucide-react";
import { 
  DocumentPageHeader,
  FormCard,
  FormField,
  ReadonlyFieldValue,
  PillButton, 
  PillInput, 
  PillSelect, 
  PillTextarea,
  PillTabs, 
  NexusDataField, 
  GlassCard, 
  cn, 
  NexusDatePicker 
} from "@/components/ui/Base";
import { DocumentItemsTable } from "@/components/commerce/DocumentItemsTable";
import { SmartSelect } from "@/components/ui/SmartComponents";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useSuppliers } from "@/hooks/useCustomers";
import { useProducts } from "@/hooks/useProducts";
import { repricePurchaseLine, type PurchaseLineOptions } from "@/lib/line-units";
import { apiFetch } from "@/lib/api-client";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { DEPARTMENTS } from "@/lib/hr";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { takePrDraft } from "@/lib/pr-draft";
import { splitVatInclusive, vatOf } from "@/lib/money";
import { useCompanySettings } from "@/hooks/useCompanySettings";


export default function NewPurchaseRequestPage() {
  const router = useRouter();
  const { showAlert, showConfirm } = useSystemDialog();
  const { user, companyId } = useAuth();
  const { vatRate } = useCompanySettings();

  // ข้อมูลจริงของบริษัท
  const { data: suppliers } = useSuppliers<any>();
  const { data: products = [] } = useProducts<any>();
  const { data: projects } = useRealtimeCollection<any>(`companies/${companyId}/projects`);
  const productById = useMemo(() => new Map<string, any>(products.map((p: any) => [p.id, p])), [products]);
  const vendorOptions = suppliers.map((sp: any) => ({
    value: sp.id,
    label: sp.name || sp.supplierName || sp.id,
    description: sp.taxId ? `Tax: ${sp.taxId}` : "",
  }));
  const [saving, setSaving] = useState(false);

  const [activeTab, setActiveTab] = useState("header");
  const [docState, setDocState] = useState("draft");
  const [items, setItems] = useState<any[]>([]);
  
  const today = useToday();
  const [header, setHeader] = useState({
    requester: "",
    department: "",
    requestDate: today,
    requiredDate: "",
    priority: "medium",
    projectRef: "",
    reason: ""
  });

  // Tax & WHT Settings
  const [vatMode, setVatMode] = useState<"exclude" | "include" | "none">("exclude");
  const [whtRate, setWhtRate] = useState<number>(0);

  // Vendor Auto-Inference
  const [vendorId, setVendorId] = useState("");
  const [vendorData, setVendorData] = useState<any>(null);

  const buildPurchaseOptions = (supplierId: string, nextVatMode: "exclude" | "include" | "none"): PurchaseLineOptions => ({
    supplierId: supplierId || undefined,
    exchangeRate: 1,
    ...(nextVatMode === "include" ? { vatInclusiveRate: vatRate } : {}),
  });

  const purchaseOptions = useMemo(
    () => buildPurchaseOptions(vendorId, vatMode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vendorId, vatMode, vatRate]
  );

  const repriceAllLines = (nextOpts: PurchaseLineOptions) => {
    setItems((prev) =>
      prev.map((line) => {
        const raw = line.productId ? productById.get(line.productId) : null;
        return raw ? repricePurchaseLine(line, raw, nextOpts) : line;
      })
    );
  };

  const handleVendorChange = (nextVendor: string) => {
    setVendorId(nextVendor);
    repriceAllLines(buildPurchaseOptions(nextVendor, vatMode));
  };

  const handleVatModeChange = (nextVatMode: "exclude" | "include" | "none") => {
    setVatMode(nextVatMode);
    repriceAllLines(buildPurchaseOptions(vendorId, nextVatMode));
  };

  // รายการที่ส่งต่อมาจาก BOM ทั้งใบในใบเสนอราคา (?from=bom) — เติมครั้งเดียว ให้ตรวจ/แก้ก่อนส่ง
  const [draftNote, setDraftNote] = useState("");
  const draftTaken = useRef(false);
  useEffect(() => {
    // ร่างใช้ได้ครั้งเดียว: กัน effect รันซ้ำ (React StrictMode) อ่านรอบสองแล้วขึ้น "ไม่พบรายการ" ทับ
    if (draftTaken.current || !new URLSearchParams(window.location.search).has("from")) return;
    draftTaken.current = true;
    const d = takePrDraft();
    if (!d) { setDraftNote("ไม่พบรายการที่ส่งต่อมา (หมดอายุหรือใช้ไปแล้ว) — กดสร้างใบขอซื้อจากใบเสนอราคาอีกครั้ง"); return; }
    setItems((d.items || []).map((it: any) => { const { autoPrice: _autoPrice, ...rest } = it || {}; void _autoPrice; return rest; }));
    if (d.reason) setHeader((prev) => ({ ...prev, reason: prev.reason || d.reason || "" }));
    setDraftNote(`เติมรายการจาก BOM${d.source ? ` ใบเสนอราคา ${d.source}` : ""} แล้ว ${d.items.length} รายการ — ราคาเป็นต้นทุนประมาณการ ตรวจ/แก้จำนวนและราคาก่อนส่ง`);
  }, []);

  // File Attachments Vault

  // ผู้ยื่นคำขอ = ผู้ใช้ที่ล็อกอิน
  useEffect(() => {
    if (user) setHeader((prev) => ({ ...prev, requester: prev.requester || user.displayName || user.email || "" }));
  }, [user]);

  // ข้อมูลผู้จำหน่ายจากฐานข้อมูลจริง
  useEffect(() => {
    const sp = suppliers.find((x: any) => x.id === vendorId);
    setVendorData(sp ? {
      address: typeof sp.address === "string" ? sp.address : [sp.address?.line1, sp.address?.province].filter(Boolean).join(" "),
      taxId: sp.taxId || "-",
      creditTerms: sp.creditTerms || sp.paymentTerms || "-",
      contact: sp.contactName || sp.contactPerson || "-",
    } : null);
  }, [vendorId, suppliers]);

  const tabs = [
    { id: "header", label: "ข้อมูลพื้นฐานการขอซื้อ" },
    { id: "items", label: "รายการพัสดุและบริการ" }
  ];

  const handleBack = async () => {
    const isDirty = items.length > 0 || header.requiredDate !== "" || header.reason !== "";
    if (isDirty) {
      if (await showConfirm("คุณมีการกรอกข้อมูลค้างไว้ ต้องการย้อนกลับโดยไม่บันทึกใช่หรือไม่?")) {
        router.back();
      }
    } else {
      router.back();
    }
  };

  const handleSave = async () => {
    const lines = items.filter((it: any) => it.itemType !== "GROUP_HEADER" && (Number(it.qty) || 0) > 0);
    if (lines.length === 0) return void showAlert("กรุณาเพิ่มรายการที่ต้องการขอซื้อ");
    if (!header.requiredDate) return void showAlert("กรุณาระบุวันที่ต้องการใช้งาน");
    if (!header.reason.trim()) return void showAlert("กรุณาระบุวัตถุประสงค์ / ความจำเป็น");
    if (!companyId || !user) return void showAlert("ไม่พบข้อมูลผู้ใช้หรือรหัสบริษัท กรุณาเข้าสู่ระบบใหม่");

    setSaving(true);
    try {
      const vendor = suppliers.find((x: any) => x.id === vendorId);
      const project = projects.find((x: any) => x.id === header.projectRef);
      // บันทึกที่ server: เลข PR ไม่ข้าม และคำนวณยอดซ้ำจากรายการ
      const res = await apiFetch("/api/procurement/purchase-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId, action: "create", items: lines,
          header: {
            requester: header.requester, department: header.department, requestDate: header.requestDate, requiredDate: header.requiredDate,
            priority: header.priority, projectId: header.projectRef || "",
            projectName: project ? (project.title || project.name || project.projectId || "") : "",
            reason: header.reason, suggestedSupplierId: vendorId || "",
            suggestedSupplierName: vendor ? (vendor.name || vendor.supplierName || "") : "", vatMode, whtRate,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      const prCode = data.prCode;
      showAlert(`ส่งขออนุมัติซื้อเรียบร้อยแล้ว (${prCode})`);
      router.push("/procurement");
    } catch (err: any) {
      console.error("[PR_SAVE_ERROR]", err);
      showAlert(`บันทึกใบขอซื้อไม่สำเร็จ: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  // Calculation Engine
  const totalAmount = items.reduce((acc, i) => acc + ((i.qty || 0) * (i.price || 0)), 0);
  const discountTotal = items.reduce((acc, i) => {
    const rawDisc = typeof i.discount === "string" ? i.discount : (i.discount || 0).toString();
    let d = 0;
    if (rawDisc.endsWith("%")) {
      d = ((i.qty || 0) * (i.price || 0)) * (parseFloat(rawDisc) / 100);
    } else {
      d = parseFloat(rawDisc);
    }
    return acc + (isNaN(d) ? 0 : d);
  }, 0);
  
  const subtotal = totalAmount - discountTotal;
  let vatAmount = 0;
  let preVat = subtotal;

  if (vatMode === "exclude") {
    vatAmount = vatOf(subtotal, vatRate);
  } else if (vatMode === "include") {
    ({ subTotal: preVat, vatAmount } = splitVatInclusive(subtotal, vatRate));
  }
  
  const whtAmount = preVat * (whtRate / 100);
  const grandTotal = (vatMode === "include" ? subtotal : subtotal + vatAmount) - whtAmount;

  const headerContent = (
    <DocumentPageHeader
      title="บันทึกใบขอซื้อสินค้า"
      docNumber="PR-NEW"
      subtitle="สร้างคำขอซื้อพัสดุ อุปกรณ์ และบริการเพื่อเสนอขออนุมัติจัดซื้อ"
      onBack={handleBack}
      actions={
        <>
          <PillTabs
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={setActiveTab}
          />
          <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={handleBack}>
            ยกเลิก
          </PillButton>
          <PillButton variant="confirm" className="h-8 px-5 font-bold text-xs" onClick={handleSave} disabled={saving}>
            <ShieldCheck size={14} className="mr-1.5" /> ส่งขออนุมัติซื้อ
          </PillButton>
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4 pb-10">
      {draftNote && (
        <div data-pr-draft-note className="p-3 rounded-xl text-[12px] font-bold flex items-center gap-2 bg-nexus-teal/10 border border-nexus-teal/30 text-nexus-teal">
          <CheckCircle2 size={14} className="shrink-0" /> <span>{draftNote}{items.length > 0 ? " · ระบุวันที่ต้องการใช้งานแล้วกดส่งขออนุมัติซื้อ" : ""}</span>
        </div>
      )}
      {activeTab === "header" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch relative z-[30]">
            <FormCard title="ข้อมูลผู้ขอซื้อและกำหนดการ" accent="teal">
              <div className="grid grid-cols-12 gap-x-2.5 gap-y-3">
                <FormField label="ผู้ยื่นคำขอซื้อ" className="col-span-6">
                  <ReadonlyFieldValue tone="muted">{header.requester || "-"}</ReadonlyFieldValue>
                </FormField>
                <FormField label="หน่วยงาน / แผนก" className="col-span-6">
                  <ChoiceInput historyKey="org.department" value={header.department} onChange={(v) => setHeader({ ...header, department: v })} options={DEPARTMENTS} placeholder="เลือกหรือพิมพ์แผนก" className="w-full" />
                </FormField>
                <FormField label="วันที่ยื่นคำขอ" className="col-span-4">
                  <ReadonlyFieldValue align="center" mono tone="muted">{header.requestDate || "-"}</ReadonlyFieldValue>
                </FormField>
                <FormField label="วันที่ต้องการใช้งาน" required className="col-span-4">
                  <NexusDatePicker value={header.requiredDate} onChange={(e) => setHeader({...header, requiredDate: e.target.value})} className="w-full h-8 px-2 font-mono text-center text-nexus-teal" />
                </FormField>
                <FormField label="ลำดับความสำคัญ" className="col-span-4">
                  <PillSelect
                    noUsageSort
                    value={header.priority}
                    onChange={(e) => setHeader({...header, priority: e.target.value})}
                    className={cn("w-full h-8", header.priority === "urgent" ? "text-danger" : "text-nexus-teal")}
                  >
                    <option value="low">ทั่วไป</option>
                    <option value="medium">ปกติ</option>
                    <option value="high">ด่วน</option>
                    <option value="urgent">ด่วนที่สุด</option>
                  </PillSelect>
                </FormField>
                <FormField label="โครงการที่อ้างอิง" className="col-span-12">
                  <SmartSelect allowCustom={false} value={header.projectRef} onChange={(v) => setHeader({...header, projectRef: v})} placeholder={projects.length === 0 ? "ยังไม่มีโครงการ" : "ไม่ระบุโครงการ"} options={projects.map((p: any) => ({ value: p.id, label: `${p.projectId || p.id} - ${p.projectName || p.title || p.name || "-"}` }))} inputClassName="text-[15px] font-semibold" />
                </FormField>
              </div>
            </FormCard>

            <FormCard title="แนะนำผู้จำหน่าย" icon={<UploadCloud size={16} className="text-nexus-blue" />} accent="blue">
              <div className="space-y-3">
                <FormField label="ชื่อผู้จำหน่าย / คู่ค้า">
                  <SmartSelect
                    options={vendorOptions}
                    value={vendorId}
                    onChange={handleVendorChange}
                    placeholder="ค้นหาผู้จำหน่าย..."
                    inputClassName="text-[15px] font-semibold"
                  />
                </FormField>
                {vendorData && (
                  <div className="grid grid-cols-2 gap-3 animate-in fade-in duration-300">
                    <FormField label="เลขประจำตัวผู้เสียภาษี">
                      <ReadonlyFieldValue mono tone="muted">{vendorData.taxId || "-"}</ReadonlyFieldValue>
                    </FormField>
                    <FormField label="เครดิตเทอม">
                      <ReadonlyFieldValue tone="teal">{vendorData.creditTerms || "-"}</ReadonlyFieldValue>
                    </FormField>
                    <FormField label="ที่อยู่ / ข้อมูลติดต่อ" className="col-span-2">
                      <ReadonlyFieldValue tone="muted">{`${vendorData.address} (ติดต่อ: ${vendorData.contact})`}</ReadonlyFieldValue>
                    </FormField>
                  </div>
                )}
              </div>
            </FormCard>
          </div>

          <FormCard title="วัตถุประสงค์และเอกสารแนบ" accent="purple">
            <FormField label="วัตถุประสงค์ / ความจำเป็น" required>
              <FieldHistory k="pr.reason" value={header.reason} onPick={(v) => setHeader({ ...header, reason: v })}>
                <PillTextarea
                  className="h-28 resize-none"
                  value={header.reason}
                  onChange={(e) => setHeader({...header, reason: e.target.value})}
                  placeholder="ระบุเหตุผลความจำเป็นในการจัดซื้อครั้งนี้..."
                />
              </FieldHistory>
            </FormField>
            <div className="space-y-2 pt-2">
              <h4 className="text-[11px] font-medium text-white/45 pl-2.5 flex items-center gap-1.5">
                <FileUp size={13} /> คลังเอกสารแนบอ้างอิง
              </h4>
              <div className="border border-dashed border-white/10 bg-white/[0.01] rounded-2xl h-16 flex items-center justify-center text-[12px] text-white/40 font-bold">
                ยังไม่รองรับการแนบไฟล์ (รอตั้งค่าพื้นที่เก็บไฟล์ Firebase Storage)
              </div>
            </div>
          </FormCard>
        </div>
      )}

      {activeTab === "items" && (
        <FormCard title="รายการสินค้า / บริการที่ขอซื้อ" accent="emerald" cleanForm={false} className="space-y-4">
          <DocumentItemsTable
            items={items}
            onChange={setItems}
            unitMode="purchase"
            purchaseOptions={purchaseOptions}
          />
        </FormCard>
      )}
    </div>
  );

  const rightSidebar = (
    <GlassCard accentColor="purple" className="p-5 space-y-8 sticky top-0">
      <div className="space-y-1 border-b border-white/5 pb-4">
        <h5 className="text-[12px] font-semibold text-white/80 uppercase tracking-widest flex items-center gap-2">
          สรุปรายการคำขอซื้อ
        </h5>
      </div>

      <div className="p-6 rounded-3xl bg-white/[0.02] border border-white/5 space-y-6">
        <div className="space-y-5">
          <NexusDataField label="เลขที่ PR" value="PR-WAIT-GEN" />
          <NexusDataField label="ผู้อนุมัติลำดับที่ 1" value="Department Manager" />
        </div>
      </div>

      {/* 4. Tax & WHT Engine Toggle */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <label className="text-[12px] font-bold text-white/60">รูปแบบภาษีมูลค่าเพิ่ม</label>
          <PillSelect 
            noUsageSort
            value={vatMode} 
            onChange={(e) => handleVatModeChange(e.target.value as "exclude" | "include" | "none")}
            className="w-32 h-8 text-[12px] bg-white/[0.02] border-white/10"
          >
            <option value="exclude">แยก VAT</option>
            <option value="include">รวม VAT</option>
            <option value="none">ไม่มี VAT</option>
          </PillSelect>
        </div>
        <div className="flex items-center justify-between">
          <label className="text-[12px] font-bold text-white/60">หัก ณ ที่จ่าย (WHT)</label>
          <PillSelect 
            noUsageSort
            value={whtRate.toString()} 
            onChange={(e) => setWhtRate(Number(e.target.value))}
            className="w-32 h-8 text-[12px] bg-white/[0.02] border-white/10"
          >
            <option value="0">ไม่หัก WHT</option>
            <option value="1">หัก 1%</option>
            <option value="3">หัก 3%</option>
            <option value="5">หัก 5%</option>
          </PillSelect>
        </div>
      </div>

      <div className="bg-black/40 p-6 rounded-2xl border border-white/5 space-y-3">
        <div className="flex justify-between items-center">
          <span className="text-white/60 text-[12px]">รวมเป็นเงิน</span>
          <span className="text-white font-mono text-[14px]">฿{subtotal.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
        </div>
        
        {discountTotal > 0 && (
          <div className="flex justify-between items-center text-cyan-400">
            <span className="text-cyan-400/80 text-[12px]">หักส่วนลด</span>
            <span className="font-mono text-[14px]">-฿{discountTotal.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
          </div>
        )}

        {vatMode !== "none" && (
          <div className="flex justify-between items-center">
            <span className="text-white/60 text-[12px]">ภาษีมูลค่าเพิ่ม {vatRate}%</span>
            <span className="text-white font-mono text-[14px]">฿{vatAmount.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
          </div>
        )}

        {whtRate > 0 && (
          <div className="flex justify-between items-center text-orange-400">
            <span className="text-orange-400/80 text-[12px]">ยอดหัก ณ ที่จ่าย</span>
            <span className="font-mono text-[14px]">-฿{whtAmount.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
          </div>
        )}

        <div className="pt-4 mt-4 border-t border-white/10 flex justify-between items-end">
          <span className="text-white/80 text-[14px]">ยอดรวมสุทธิ</span>
          <span className="text-cyan-400 font-mono text-2xl font-black">฿{grandTotal.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</span>
        </div>
      </div>
    </GlassCard>
  );

  return (
    <NexusPageLayout 
      header={headerContent}
      leftContent={leftContent}
      rightSidebar={rightSidebar}
    />
  );
}
