"use client";

import { addDays } from "@/lib/datetime";
import { useToday } from "@/hooks/useToday";
import React, { Suspense, useState, useMemo, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSystemDialog } from "@/context/DialogContext";
import { 
  Plus, 
  Trash2, 
  CheckCircle2, 
  ShoppingCart, 
  Truck, 
  Globe, 
  CreditCard, 
  FileText, 
  LayoutList,
  Package, 
  Briefcase, 
  Tag, 
  ArrowLeft,
  Lock,
  Calendar,
  AlertTriangle
} from "lucide-react";
import { 
  DocumentPageHeader,
  FormCard,
  FormField,
  PillButton, 
  PillInput, 
  PillSelect,
  CreatableCombobox, 
  PillTabs, 
  NexusDataField,
  NexusDatePicker,
  GlassCard,
  cn 
} from "@/components/ui/Base";
import { DocumentItemsTable } from "@/components/commerce/DocumentItemsTable";
import { calculateFinancials, formatCurrency, POType, VatType } from "@/lib/erp-logic";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useWarehouses } from "@/hooks/useWarehouses";
import { useSuppliers } from "@/hooks/useCustomers";
import { useProducts } from "@/hooks/useProducts";
import { repricePurchaseLine, type PurchaseLineOptions } from "@/lib/line-units";
import { apiFetch } from "@/lib/api-client";
import { db } from "@/lib/firebase-client";
import { doc, getDoc } from "firebase/firestore";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { PAYMENT_TERMS } from "@/lib/choices";
import { DEPARTMENTS } from "@/lib/hr";
import { SmartSelect } from "@/components/ui/SmartComponents";

const ORDER_TYPES: { id: POType, label: string, icon: any }[] = [
  { id: 'STOCK', label: 'สต็อกพัสดุ', icon: <Package size={14} /> },
  { id: 'PROJECT', label: 'โครงการ', icon: <Briefcase size={14} /> },
  { id: 'CONSUMABLE', label: 'ของใช้บริษัท', icon: <Tag size={14} /> }
];

const INITIAL_FORM = {
  id: "",
  order_type: 'STOCK' as POType,
  project_id: "",
  department: "",
  supplier: "",
  reference: "",
  date: "",
  delivery_date: "",
  vat_type: "Exclusive" as VatType,
  currency: "THB",
  exchange_rate: 1.0,
  incoterm: "EXW",
  incoterm_place: "",
  payment_term: "เครดิต 30 วัน",
  warehouse_code: "",
  delivery_address: "",
  contact_person: "",
  contact_phone: "",
  remark: "",
  shipping_method: "Road Freight",
  terms: "1. สินค้าต้องจัดส่งในสภาพสมบูรณ์และถูกต้องตามรุ่นที่สั่งซื้อ\n2. บรรจุภัณฑ์ต้องเหมาะสมกับการขนส่งเพื่อป้องกันการชำรุดเสียหาย\n3. กรุณาแนบใบกำกับภาษี/ใบส่งสินค้าและสำเนาใบสั่งซื้อมาพร้อมกับสินค้า"
};

function NewPurchaseOrderScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prId = searchParams.get("pr") || "";
  const { showAlert, showConfirm } = useSystemDialog();
  const { user, companyId } = useAuth();

  // ข้อมูลจริงของบริษัท
  const { data: suppliers } = useSuppliers<any>();
  const { data: products = [] } = useProducts<any>();
  const { data: projects } = useRealtimeCollection<any>(`companies/${companyId}/projects`);
  const { warehouses } = useWarehouses();
  const productById = useMemo(() => new Map<string, any>(products.map((p: any) => [p.id, p])), [products]);

  const [activeTab, setActiveTab] = useState("general");
  // วันที่เริ่มต้นตามเขตเวลาบริษัท · กำหนดส่ง = วันที่ + 14 วัน
  const today = useToday();
  const [form, setForm] = useState({ ...INITIAL_FORM, id: "ออกเลขเมื่อบันทึก", date: today, delivery_date: addDays(today, 14) });
  const [items, setItems] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);

  // สร้างจากใบขอซื้อที่อนุมัติแล้ว (?pr=PR-xxx): กรอกผู้จำหน่าย โครงการ และรายการให้
  useEffect(() => {
    if (!prId || !companyId) return;
    getDoc(doc(db, `companies/${companyId}/purchase_requests`, prId)).then((snap) => {
      const pr: any = snap.data();
      if (!pr) return;
      setForm((prev) => ({
        ...prev,
        order_type: pr.projectId ? "PROJECT" : prev.order_type,
        project_id: pr.projectId || "",
        department: pr.department || "",
        supplier: pr.suggestedSupplierId || "",
        reference: pr.prCode || prId,
        delivery_date: pr.requiredDate || prev.delivery_date,
      }));
      // บรรทัดที่มาจากใบขอซื้อ (?pr=) ห้ามใส่ autoPrice เพื่อไม่ให้ราคาถูกคิดใหม่
      setItems((pr.items || []).map((it: any) => {
        const { autoPrice: _autoPrice, ...rest } = it || {};
        void _autoPrice;
        return rest;
      }));
    });
  }, [prId, companyId]);

  const { vatRate } = useCompanySettings();
  const buildPurchaseOptions = (
    supplierId: string,
    currency: string,
    exchangeRate: number,
    vatType: VatType
  ): PurchaseLineOptions => ({
    supplierId: supplierId || undefined,
    exchangeRate: currency === "THB" ? 1 : (exchangeRate > 0 ? exchangeRate : 1),
    ...(vatType === "Inclusive" ? { vatInclusiveRate: vatRate } : {}),
  });

  const purchaseOptions = useMemo(
    () => buildPurchaseOptions(form.supplier, form.currency, form.exchange_rate, form.vat_type),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form.supplier, form.currency, form.exchange_rate, form.vat_type, vatRate]
  );

  const repriceAllLines = (nextOpts: PurchaseLineOptions) => {
    setItems((prev) =>
      prev.map((line) => {
        const raw = line.productId ? productById.get(line.productId) : null;
        return raw ? repricePurchaseLine(line, raw, nextOpts) : line;
      })
    );
  };
  const financials = useMemo(() => {
    return calculateFinancials(items, form.vat_type, 0, vatRate);
  }, [items, form.vat_type, vatRate]);

  const financialsTHB = useMemo(() => {
    if (form.currency === "THB") return financials;
    const rate = form.exchange_rate || 1.0;
    return {
      net: financials.net * rate,
      cost: financials.cost * rate,
      vat: financials.vat * rate,
      total: financials.total * rate,
      profit: financials.profit * rate,
      gpPercent: financials.gpPercent
    };
  }, [financials, form.currency, form.exchange_rate]);

  const handleBack = async () => {
    const isDirty = items.length > 0 || form.supplier !== "";
    if (isDirty) {
      if (await showConfirm("คุณมีการกรอกข้อมูลค้างไว้ ต้องการย้อนกลับโดยไม่บันทึกใช่หรือไม่?")) {
        router.back();
      }
    } else {
      router.back();
    }
  };

  const handleSave = async () => {
    const lines = items.filter((it) => it.itemType !== "GROUP_HEADER" && (Number(it.qty) || 0) > 0);
    if (!form.supplier || lines.length === 0) return void showAlert("กรุณาระบุคู่ค้าและรายการสั่งซื้อ");
    if (form.order_type === "PROJECT" && !form.project_id) return void showAlert("กรุณาเลือกโครงการ");
    if (!companyId || !user) return void showAlert("ไม่พบข้อมูลผู้ใช้หรือรหัสบริษัท กรุณาเข้าสู่ระบบใหม่");

    setSaving(true);
    try {
      const supplier = suppliers.find((s: any) => s.id === form.supplier);
      const project = projects.find((p: any) => p.id === form.project_id);
      // บันทึกที่ server: เลข PO ไม่ข้าม คำนวณยอดซ้ำ และแปลงใบขอซื้อในทรานแซกชันเดียวกัน
      const res = await apiFetch("/api/procurement/purchase-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId, action: "create", prId: prId || "", items: lines,
          header: {
            orderType: form.order_type, supplierId: form.supplier, supplierName: supplier?.name || supplier?.supplierName || "",
            reference: form.reference, projectId: form.project_id || "",
            projectName: project ? (project.title || project.name || project.projectId || "") : "",
            department: form.department || "", warehouseCode: form.order_type === "STOCK" ? (form.warehouse_code || warehouses[0]?.code || "") : "",
            deliveryAddress: form.delivery_address, contactPerson: form.contact_person, contactPhone: form.contact_phone, remark: form.remark,
            date: form.date, expectedDate: form.delivery_date, vatType: form.vat_type, currency: form.currency,
            exchangeRate: form.exchange_rate, incoterm: form.incoterm, incotermPlace: form.incoterm_place,
            paymentTerm: form.payment_term, shippingMethod: form.shipping_method, terms: form.terms,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      const poCode = data.poCode;
      showAlert(`สร้างใบสั่งซื้อสำเร็จ (${poCode}) รออนุมัติ`);
      router.push(`/procurement/po/${encodeURIComponent(poCode)}`);
    } catch (err: any) {
      console.error("[PO_SAVE_ERROR]", err);
      showAlert(`บันทึกใบสั่งซื้อไม่สำเร็จ: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const formatForeign = (val: number) => {
    if (form.currency === "THB") return formatCurrency(val);
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: form.currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(val).replace(form.currency, `${form.currency} `);
  };

  const headerContent = (
    <DocumentPageHeader
      title="บันทึกใบสั่งซื้อสินค้า"
      docNumber={form.id || "PO-NEW"}
      copyDocNumber={Boolean(form.id)}
      subtitle="ออกใบสั่งซื้อสินค้าและบริการ กำหนดเงื่อนไขการส่งมอบและการชำระเงิน"
      onBack={() => router.back()}
      actions={
        <>
          <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={handleBack}>
            ยกเลิก
          </PillButton>
          <PillButton variant="confirm" state={saving ? "pending" : "idle"} onClick={handleSave} disabled={saving} className="h-8 px-5 font-bold text-xs">
            <CheckCircle2 size={14} className="mr-1.5" /> อนุมัติและออกใบสั่งซื้อ
          </PillButton>
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4 pr-2 pb-10">
      {/* แถว 1: ผู้จัดจำหน่ายและประเภทการสั่งซื้อ */}
      <FormCard
        title="ข้อมูลผู้จัดจำหน่ายและประเภทการสั่งซื้อ"
        icon={<ShoppingCart size={16} className="text-nexus-teal" />}
        accent="teal"
        headerRight={
          <div data-compact-controls="" className="flex flex-wrap gap-1.5">
            {ORDER_TYPES.map(type => (
              <button
                key={type.id}
                onClick={() => setForm({...form, order_type: type.id})}
                className={cn(
                  "h-8 px-3 rounded-full flex items-center gap-1.5 text-[11px] font-bold transition-all border",
                  form.order_type === type.id
                    ? "bg-nexus-teal/20 text-nexus-teal border-nexus-teal/50"
                    : "bg-transparent text-white/45 border-white/10 hover:bg-white/5"
                )}
              >
                {type.icon}
                {type.label}
              </button>
            ))}
          </div>
        }
        className="relative z-[30]"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="ผู้จัดจำหน่าย" required>
            <SmartSelect
              allowCustom={false}
              value={form.supplier}
              onChange={(v) => {
                setForm({ ...form, supplier: v });
                repriceAllLines(buildPurchaseOptions(v, form.currency, form.exchange_rate, form.vat_type));
              }}
              placeholder={suppliers.length === 0 ? "ยังไม่มีข้อมูลผู้จัดจำหน่าย" : "พิมพ์ชื่อหรือรหัสคู่ค้า"}
              options={suppliers.map((s: any) => ({ value: s.id, label: s.name || s.supplierName || s.id, description: [s.code || s.supplierCode, s.taxId].filter(Boolean).join(" • ") }))}
              inputClassName="text-[15px] font-semibold"
            />
          </FormField>

          <FormField label="เลขอ้างอิง">
            <PillInput
              value={form.reference}
              onChange={(e) => setForm({...form, reference: e.target.value})}
              placeholder="เลขใบขอซื้อ / ใบเสนอราคาผู้ขาย"
              className="w-full h-8 font-mono"
            />
          </FormField>

          {form.order_type === 'PROJECT' && (
            <FormField label="โครงการที่อ้างอิง" required className="md:col-span-2">
              <SmartSelect allowCustom={false} value={form.project_id} onChange={(v) => setForm({...form, project_id: v})} placeholder={projects.length === 0 ? "ยังไม่มีโครงการ" : "พิมพ์รหัสหรือชื่อโครงการ"} options={projects.map((p: any) => ({ value: p.id, label: `${p.projectId || p.id} - ${p.projectName || p.title || p.name || "-"}` }))} inputClassName="text-[15px] font-semibold" />
            </FormField>
          )}
          {form.order_type === 'CONSUMABLE' && (
            <FormField label="แผนกที่ทำรายการเบิก" required className="md:col-span-2">
              <ChoiceInput historyKey="org.department" value={form.department} onChange={(v) => setForm({ ...form, department: v })} options={DEPARTMENTS} placeholder="เลือกหรือพิมพ์แผนก" className="w-full" />
            </FormField>
          )}
          {form.order_type === 'STOCK' && (
            <FormField label="คลังพัสดุปลายทาง" className="md:col-span-2">
              <PillSelect usageKey="warehouse" value={form.warehouse_code || warehouses[0]?.code || ""} onChange={(e) => setForm({ ...form, warehouse_code: e.target.value })} className="w-full h-8">
                {warehouses.length ? warehouses.map((w: any) => <option key={w.code || w.id} value={w.code || w.id}>{w.code || w.id} : {w.name || ""}</option>) : <option value="">ยังไม่ได้ตั้งค่าคลังสินค้า</option>}
              </PillSelect>
            </FormField>
          )}
        </div>
      </FormCard>

      {/* แถว 2: วันที่เอกสาร / การค้าสากลและการเงิน / เงื่อนไขและภาษี */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch relative z-[20]">
        <FormCard
          title="วันที่เอกสาร"
          icon={<Calendar size={16} className="text-nexus-teal" />}
          accent="teal"
        >
          <div className="space-y-3">
            <FormField label="วันที่สั่งซื้อ" required>
              <NexusDatePicker value={form.date} onChange={(e) => setForm({...form, date: e.target.value})} className="w-full h-8 px-2 font-mono text-center text-nexus-teal" />
            </FormField>
            <FormField label="กำหนดส่งมอบ" required>
              <NexusDatePicker value={form.delivery_date} onChange={(e) => setForm({...form, delivery_date: e.target.value})} className="w-full h-8 px-2 font-mono text-center" />
            </FormField>
          </div>
        </FormCard>

        <FormCard
          title="การค้าสากลและการเงิน"
          icon={<Globe size={16} className="text-nexus-blue" />}
          accent="blue"
        >
          <div className="space-y-3">
            <FormField label="สกุลเงินชำระเงิน" required>
              <PillSelect
                usageKey="currency"
                value={form.currency}
                onChange={(e) => {
                  const newCurrency = e.target.value;
                  let rate = 1.0;
                  if (newCurrency === "USD") rate = 36.50;
                  else if (newCurrency === "EUR") rate = 39.50;
                  else if (newCurrency === "JPY") rate = 0.235;
                  setForm({...form, currency: newCurrency, exchange_rate: rate});
                  repriceAllLines(buildPurchaseOptions(form.supplier, newCurrency, rate, form.vat_type));
                }}
                className="w-full h-8"
              >
                <option value="THB">THB - บาทไทย (฿)</option>
                <option value="USD">USD - ดอลลาร์สหรัฐ ($)</option>
                <option value="EUR">EUR - ยูโร (€)</option>
                <option value="JPY">JPY - เยนญี่ปุ่น (¥)</option>
              </PillSelect>
            </FormField>

            <FormField label="อัตราแลกเปลี่ยนต่อ 1 หน่วย">
              <div className="relative w-full">
                <PillInput
                  type="number"
                  step="0.0001"
                  disabled={form.currency === "THB"}
                  value={form.exchange_rate}
                  onChange={(e) => {
                    const nextRate = parseFloat(e.target.value) || 0;
                    setForm({ ...form, exchange_rate: nextRate });
                    repriceAllLines(buildPurchaseOptions(form.supplier, form.currency, nextRate, form.vat_type));
                  }}
                  className="w-full h-8 pr-12 font-mono [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-white/50 pointer-events-none">
                  THB
                </span>
              </div>
            </FormField>
          </div>
        </FormCard>

        <FormCard
          title="เงื่อนไขและภาษี"
          icon={<FileText size={16} className="text-purple-400" />}
          accent="purple"
        >
          <div className="space-y-3">
            <FormField label="ประเภทภาษีมูลค่าเพิ่ม" required>
              <PillSelect
                noUsageSort
                value={form.vat_type}
                onChange={(e) => {
                  const nextVat = e.target.value as VatType;
                  setForm({ ...form, vat_type: nextVat });
                  repriceAllLines(buildPurchaseOptions(form.supplier, form.currency, form.exchange_rate, nextVat));
                }}
                className="w-full h-8"
              >
                <option value="Non-VAT">ไม่มีภาษี</option>
                <option value="Exclusive">แยกภาษี</option>
                <option value="Inclusive">รวมภาษี</option>
              </PillSelect>
            </FormField>
            <FormField label="การชำระเงิน" required>
              <ChoiceInput historyKey="sales.paymentTerms" value={form.payment_term} onChange={(v) => setForm({ ...form, payment_term: v })} options={PAYMENT_TERMS} placeholder="เช่น เครดิต 30 วัน" className="w-full" />
            </FormField>
          </div>
        </FormCard>
      </div>

      {/* แถว 3: รายการสินค้า / บริการ */}
      <FormCard
        title="รายการสินค้า / บริการ"
        icon={<ShoppingCart size={16} className="text-emerald-400" />}
        accent="emerald"
        cleanForm={false}
        className="space-y-4 relative z-[15]"
      >
        <DocumentItemsTable
          items={items}
          onChange={setItems}
          unitMode="purchase"
          purchaseOptions={purchaseOptions}
        />
      </FormCard>

      {/* แถว 4: การส่งของและผู้ติดต่อ */}
      <FormCard title="การส่งของและผู้ติดต่อ" icon={<Truck size={16} className="text-nexus-blue" />} accent="blue">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <FormField label="สถานที่ส่งของ">
            <PillInput value={form.delivery_address} onChange={(e) => setForm({ ...form, delivery_address: e.target.value })} placeholder="ว่าง = ที่อยู่บริษัท / คลังสินค้า" className="w-full h-8" />
          </FormField>
          <FormField label="ผู้ติดต่อรับของ">
            <PillInput value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} placeholder="ชื่อผู้รับของ" className="w-full h-8" />
          </FormField>
          <FormField label="เบอร์โทรผู้ติดต่อ">
            <PillInput value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} placeholder="เบอร์โทร" className="w-full h-8 font-mono" />
          </FormField>
        </div>
        <FormField label="หมายเหตุถึงผู้ขาย">
          <PillInput value={form.remark} onChange={(e) => setForm({ ...form, remark: e.target.value })} placeholder="เช่น โทรแจ้งก่อนส่ง 1 วัน" className="w-full h-8" />
        </FormField>
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <div className="space-y-4 h-fit pb-10">
      <GlassCard className="p-6 border-white/5 rounded-3xl bg-surface-1 shadow-2xl space-y-4 w-full">
        <div className="flex justify-between items-center text-[12px]">
          <span className="text-white/40 font-bold uppercase tracking-widest text-[11px]">มูลค่าก่อนภาษี</span>
          <span className="text-white font-mono font-bold tracking-tight text-right">{formatForeign(financials.net)}</span>
        </div>
        <div className="flex justify-between items-center text-[12px] pb-4 border-b border-white/5">
          <span className="text-white/40 font-bold uppercase tracking-widest text-[11px]">ภาษีมูลค่าเพิ่ม {vatRate}%</span>
          <span className="text-white font-mono font-bold tracking-tight text-right">{formatForeign(financials.vat)}</span>
        </div>
        <div className="flex flex-col items-end pt-2 space-y-1">
          <span className="text-[12px] font-semibold text-white/70 uppercase tracking-widest">ยอดสุทธิ</span>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-cyan-400 font-mono tracking-tighter text-right drop-shadow-[0_0_10px_rgba(6,182,212,0.3)]">
              {formatForeign(financials.total)}
            </span>
          </div>
        </div>
        
        {form.currency !== "THB" && (
          <div className="flex justify-between items-center pt-4 border-t border-white/10 mt-4">
            <span className="text-[11px] text-cyan-400/60 font-semibold uppercase tracking-widest">Equivalent (THB)</span>
            <span className="text-[12px] font-mono font-bold text-cyan-400 text-right">{formatCurrency(financialsTHB.total)}</span>
          </div>
        )}
      </GlassCard>
    </div>
  );

  return (
    <NexusPageLayout 
      header={headerContent}
      leftContent={leftContent}
      rightSidebar={rightSidebar}
    />
  );
}


export default function NewPurchaseOrderPage() {
  return (
    <Suspense fallback={<div className="p-10 text-white/40 text-sm">กำลังโหลด...</div>}>
      <NewPurchaseOrderScreen />
    </Suspense>
  );
}
