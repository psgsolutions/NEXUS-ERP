"use client";

import React, { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Save, Send, Building2, Calendar, Percent, Plus, MapPin, Paperclip, AlertTriangle, ShieldCheck } from "lucide-react";
import { DocumentPageHeader, FormCard, FormField, ReadonlyFieldValue, PillButton, PillSelect, PillInput, PillTextarea, cn, NexusDatePicker, GlassCard } from "@/components/ui/Base";
import { computeDocTotals } from "@/lib/doc-totals";
import { DocumentItemsTable } from "@/components/commerce/DocumentItemsTable";
import { formatCurrency } from "@/lib/erp-logic";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useCustomers } from "@/hooks/useCustomers";
import { apiFetch } from "@/lib/api-client";
import { db } from "@/lib/firebase-client";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { SmartSelect } from "@/components/ui/SmartComponents";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { splitVatInclusive, vatOf } from "@/lib/money";

type TaxType = "exclusive" | "inclusive" | "none";

const VAT_TYPE_LABEL: Record<TaxType, string> = {
  exclusive: "Exclude VAT",
  inclusive: "Include VAT",
  none: "Non-VAT",
};

const customerName = (c: any) => c?.name || c?.customerName || c?.companyName || "-";
const customerAddress = (c: any) => {
  if (!c) return "";
  if (typeof c.address === "string") return c.address;
  if (c.address?.billing) return c.address.billing;
  return [c.addressNo, c.soi, c.road, c.subDistrict, c.district, c.province, c.zipCode].filter(Boolean).join(" ");
};

export default function SalesOrderPage() {
  const router = useRouter();
  const { user, companyId } = useAuth();

  // ข้อมูลจริงของบริษัท
  const { data: customers, loading: customersLoading } = useCustomers<any>();
  const { data: projects } = useRealtimeCollection<any>(`companies/${companyId}/projects`);
  const { data: invoices } = useRealtimeCollection<any>(`companies/${companyId}/invoices`);

  const [docDate, setDocDate] = useState(new Date().toISOString().split('T')[0]);
  const [taxType, setTaxType] = useState<TaxType>("exclusive");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [items, setItems] = useState<any[]>([]);
  const [isSameAsBilling, setIsSameAsBilling] = useState(true);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [projectId, setProjectId] = useState("");
  const [paymentTerm, setPaymentTerm] = useState("30"); // days
  // อ้างอิงและผู้ติดต่อ — ส่งต่อไปใบกำกับภาษี/ใบแจ้งหนี้
  const [refs, setRefs] = useState({ customerPoNo: "", contactPerson: "", contactPhone: "", deliveryDate: "", remark: "" });
  const setRef = (k: keyof typeof refs, v: string) => setRefs((cur) => ({ ...cur, [k]: v }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const customer = customers.find((c: any) => c.id === selectedCustomerId);
  const billingAddress = customerAddress(customer);

  // คำนวณยอดจากรายการ (ฟิลด์ qty / price / discountType / discountValue ของ DocumentItemsTable)
  const { vatRate } = useCompanySettings();
  const summary = useMemo(() => {
    const lines = items.filter((it) => it.itemType !== "GROUP_HEADER");
    const subtotal = lines.reduce((acc, it) => acc + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
    const discount = lines.reduce((acc, it) => {
      const lineSub = (Number(it.qty) || 0) * (Number(it.price) || 0);
      const val = Number(it.discountValue) || 0;
      return acc + (it.discountType === "PERCENT" ? lineSub * (val / 100) : val);
    }, 0);
    const afterDiscount = Math.max(0, subtotal - discount);
    let vat = 0;
    let preVat = afterDiscount;
    let grandTotal = afterDiscount;
    if (taxType === "exclusive") {
      vat = vatOf(afterDiscount, vatRate);
      grandTotal = afterDiscount + vat;
    } else if (taxType === "inclusive") {
      ({ subTotal: preVat, vatAmount: vat } = splitVatInclusive(afterDiscount, vatRate));
    }
    const round = (n: number) => Math.round(n * 100) / 100;
    return { subtotal: round(subtotal), discount: round(discount), preVat: round(preVat), vat: round(vat), grandTotal: round(grandTotal) };
  }, [items, taxType, vatRate]);

  // วงเงินเครดิต: วงเงินจากข้อมูลลูกค้า, ยอดค้าง = ใบแจ้งหนี้ที่ยังไม่ชำระของลูกค้ารายนี้
  const creditLimit = Number(customer?.creditLimit ?? customer?.credit_limit ?? 0);
  const hasCreditLimit = creditLimit > 0;
  const currentBalance = useMemo(() => {
    if (!customer) return 0;
    return invoices
      .filter((inv: any) => (inv.customerId === customer.id || inv.customerId === customer.customerId) && inv.paymentStatus !== "paid" && inv.status !== "Paid")
      .reduce((sum: number, inv: any) => sum + Number(inv.grandTotal || inv.totalAmount || 0), 0);
  }, [invoices, customer]);
  const creditRemaining = creditLimit - currentBalance;
  // หัก ณ ที่จ่ายรายบรรทัด (สูตรเดียวกับ server)
  const wht = useMemo(() => computeDocTotals(items.filter((it) => it.itemType !== "GROUP_HEADER"), taxType, "lines", 0, vatRate), [items, taxType, vatRate]);
  const isCreditExceeded = hasCreditLimit && summary.grandTotal > creditRemaining;

  const saveOrder = async (status: "Draft" | "Confirmed") => {
    setError("");
    if (!companyId) return setError("ไม่พบรหัสบริษัทของผู้ใช้");
    if (!customer) return setError("กรุณาเลือกลูกค้า");
    const lines = items.filter((it) => it.itemType !== "GROUP_HEADER" && (Number(it.qty) || 0) > 0);
    if (lines.length === 0) return setError("กรุณาเพิ่มรายการสินค้าหรือบริการอย่างน้อย 1 รายการ");
    if (status === "Confirmed" && isCreditExceeded) return setError("ยอดเกินวงเงินเครดิตคงเหลือ ไม่สามารถอนุมัติได้ (บันทึกเป็นร่างได้)");

    setSaving(true);
    try {
      // บันทึกที่ server: เลข SO ไม่ข้าม คำนวณยอดซ้ำ และตรวจวงเงินเครดิตจากยอดค้างจริง
      const res = await apiFetch("/api/sales/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, status, items: lines, header: { customerId: customer.id, docDate, projectId: projectId || "", paymentTermDays: Number(paymentTerm), vatType: VAT_TYPE_LABEL[taxType], billingAddress, deliveryAddress: isSameAsBilling ? billingAddress : deliveryAddress, ...refs, contactPerson: refs.contactPerson || customer.contactPerson || customer.contactName || "", contactPhone: refs.contactPhone || customer.phone || customer.phoneNumber || "" } }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      const soId = data.soId;
      router.push(`/sales/orders/${soId}`);
    } catch (err: any) {
      console.error("[SO_SAVE_ERROR]", err);
      setError(err?.message || "บันทึกใบสั่งขายไม่สำเร็จ");
      setSaving(false);
    }
  };

  const headerContent = (
    <div className="space-y-3">
      <DocumentPageHeader
        title="สร้างใบสั่งขายใหม่"
        docNumber="ออกเลขเมื่อบันทึก"
        subtitle="สร้างใบสั่งขาย ระบุรายการสินค้า บริการ และเงื่อนไขการส่งมอบ"
        onBack={() => router.back()}
        stepper={<DocumentStepper steps={["ร่าง", "อนุมัติแล้ว"]} currentStep={0} />}
        actions={
          <>
            <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={() => router.back()} disabled={saving}>
              ยกเลิก
            </PillButton>
            <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/80" onClick={() => saveOrder("Draft")} disabled={saving}>
              <Save size={14} className="mr-1.5" /> {saving ? "กำลังบันทึก..." : "บันทึกร่าง"}
            </PillButton>
            <PillButton variant="confirm" className="h-8 px-5 font-bold text-xs" onClick={() => saveOrder("Confirmed")} disabled={saving || isCreditExceeded}>
              <Send size={14} className="mr-1.5" /> บันทึกและอนุมัติ
            </PillButton>
          </>
        }
      />
      {error && (
        <div className="w-full p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-[12px] text-red-400 font-bold flex items-center gap-2">
          <AlertTriangle size={14} /> {error}
        </div>
      )}
    </div>
  );

  const leftContent = (
    <div className="space-y-4 pr-2 pb-10">
      {/* แถว 1: ข้อมูลลูกค้า */}
      <FormCard
        title="ข้อมูลลูกค้า"
        icon={<Building2 size={16} className="text-nexus-teal" />}
        accent="teal"
        headerRight={
          customer ? (
            <span className="text-[11px] font-mono font-bold text-nexus-teal bg-nexus-teal/10 border border-nexus-teal/30 px-2.5 py-0.5 rounded-full whitespace-nowrap">
              สาขา {customer.branch || customer.branchCode || "00000"}
            </span>
          ) : undefined
        }
        className="relative z-[30]"
      >
        <div className="space-y-3 relative">
          <FormField label="ชื่อลูกค้า" required>
            <SmartSelect
              allowCustom={false}
              value={selectedCustomerId}
              onChange={setSelectedCustomerId}
              placeholder={customersLoading ? "กำลังโหลดรายชื่อลูกค้า..." : customers.length ? "พิมพ์ชื่อ รหัส หรือเลขผู้เสียภาษีเพื่อค้นหา" : "ยังไม่มีข้อมูลลูกค้าในบริษัทนี้"}
              options={customers.map((c: any) => ({ value: c.id, label: customerName(c), description: [c.customerCode || c.code, c.taxId, customerAddress(c)].filter(Boolean).join(" • ") }))}
              onAddNew={() => router.push("/customers/new")}
              addNewLabel="เพิ่มลูกค้าใหม่"
              inputClassName="text-[15px] font-semibold"
            />
          </FormField>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <FormField label="ที่อยู่สำหรับออกบิล">
              <div data-readonly-value="" className="px-2.5 py-1.5 min-h-[32px] h-auto text-[14px] font-medium text-white/85 leading-snug pointer-events-none select-none cursor-default">
                {customer ? (billingAddress || "ไม่มีข้อมูลที่อยู่ของลูกค้ารายนี้") : "-"}
              </div>
            </FormField>
            <FormField
              label="สถานที่ส่งมอบ / หน้างาน"
              action={
                <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-nexus-teal/85 hover:text-nexus-teal">
                  <input
                    type="checkbox"
                    checked={isSameAsBilling}
                    onChange={e => setIsSameAsBilling(e.target.checked)}
                    className="w-3.5 h-3.5 rounded-sm border-white/20 bg-white/5 text-cyan-500 focus:ring-cyan-500/50"
                  />
                  ใช้ที่อยู่เดียวกับที่อยู่ออกบิล
                </label>
              }
            >
              {!isSameAsBilling ? (
                <PillTextarea
                  value={deliveryAddress}
                  onChange={e => setDeliveryAddress(e.target.value)}
                  placeholder="ระบุสถานที่จัดส่งหรือไซต์งาน..."
                  className="h-24 resize-none"
                />
              ) : (
                <div data-readonly-value="" className="px-2.5 py-1.5 min-h-[32px] h-auto text-[14px] font-medium text-white/55 leading-snug pointer-events-none select-none cursor-default">
                  {billingAddress || "-"}
                </div>
              )}
            </FormField>
          </div>
        </div>
      </FormCard>

      {/* แถว 2: เงื่อนไขและโครงการ / ข้อมูลราคาและภาษี */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch relative z-[20]">
        <FormCard
          title="เงื่อนไขและโครงการ"
          icon={<Calendar size={16} className="text-nexus-blue" />}
          accent="blue"
        >
          <div className="grid grid-cols-12 gap-x-2.5 gap-y-3">
            <FormField label="วันที่ออก" required className="col-span-6">
              <NexusDatePicker value={docDate} onChange={(e) => setDocDate(e.target.value)} className="w-full h-8 px-2 font-mono text-center text-nexus-teal" />
            </FormField>
            <FormField label="เงื่อนไขการชำระเงิน" className="col-span-6">
              <PillSelect value={paymentTerm} onChange={(e) => setPaymentTerm(e.target.value)} className="w-full h-8">
                <option value="0">เงินสด</option>
                <option value="15">เครดิต 15 วัน</option>
                <option value="30">เครดิต 30 วัน</option>
                <option value="45">เครดิต 45 วัน</option>
                <option value="60">เครดิต 60 วัน</option>
              </PillSelect>
            </FormField>
            <FormField label="โครงการ / ศูนย์ต้นทุน" className="col-span-12">
              <SmartSelect allowCustom={false} value={projectId} onChange={setProjectId} placeholder="ไม่ระบุโครงการ" options={projects.map((p: any) => ({ value: p.id, label: `${p.projectId || p.id} - ${p.projectName || p.title || p.name || "-"}` }))} inputClassName="text-[15px] font-semibold" />
            </FormField>
          </div>
        </FormCard>

        <FormCard
          title="ข้อมูลราคาและภาษี"
          icon={<Percent size={16} className="text-purple-400" />}
          accent="purple"
        >
          <div className="space-y-3">
            <FormField label="ประเภทราคา" required>
              <PillSelect value={taxType} onChange={(e) => setTaxType(e.target.value as TaxType)} className="w-full h-8">
                <option value="none">ไม่มีภาษี</option>
                <option value="exclusive">แยกภาษี</option>
                <option value="inclusive">รวมภาษี</option>
              </PillSelect>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="สกุลเงินเอกสาร">
                <ReadonlyFieldValue>THB - บาทไทย</ReadonlyFieldValue>
              </FormField>
              <FormField label="อัตราแลกเปลี่ยน">
                <ReadonlyFieldValue align="right" mono>1.00000</ReadonlyFieldValue>
              </FormField>
            </div>
          </div>
        </FormCard>
      </div>

      {/* อ้างอิงและผู้ติดต่อ */}
      <FormCard
        title="อ้างอิงและผู้ติดต่อ"
        icon={<ShieldCheck size={16} className="text-nexus-teal" />}
        accent="teal"
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <FormField label="เลขที่ใบสั่งซื้อลูกค้า">
            <PillInput value={refs.customerPoNo} onChange={(e) => setRef("customerPoNo", e.target.value)} placeholder="พิมพ์บนใบกำกับภาษี" className="w-full h-8 font-mono" />
          </FormField>
          <FormField label="ผู้ติดต่อ">
            <PillInput value={refs.contactPerson} onChange={(e) => setRef("contactPerson", e.target.value)} placeholder={customer?.contactPerson || customer?.contactName || "ชื่อผู้ติดต่อ"} className="w-full h-8" />
          </FormField>
          <FormField label="เบอร์โทรผู้ติดต่อ">
            <PillInput value={refs.contactPhone} onChange={(e) => setRef("contactPhone", e.target.value)} placeholder={customer?.phone || customer?.phoneNumber || "เบอร์โทร"} className="w-full h-8 font-mono" />
          </FormField>
          <FormField label="กำหนดส่งของ">
            <NexusDatePicker value={refs.deliveryDate} onChange={(e) => setRef("deliveryDate", e.target.value)} className="w-full h-8 px-2 font-mono text-center" />
          </FormField>
        </div>
        <FormField label="หมายเหตุ">
          <FieldHistory k="so.remark" value={refs.remark} onPick={(v) => setRef("remark", v)}>
            <PillInput value={refs.remark} onChange={(e) => setRef("remark", e.target.value)} placeholder="พิมพ์ท้ายใบสั่งขายและใบกำกับภาษี" className="w-full h-8" />
          </FieldHistory>
        </FormField>
      </FormCard>

      {/* รายการสินค้า / บริการ */}
      <FormCard title="รายการสินค้า / บริการ" accent="emerald" cleanForm={false} className="space-y-4 relative z-[15]">
        <DocumentItemsTable
          items={items}
          onChange={setItems}
        />
      </FormCard>

      {/* Attachments: ยังไม่มี Firebase Storage จึงยังแนบไฟล์จริงไม่ได้ */}
      <FormCard
        title="เอกสารแนบ"
        icon={<Paperclip size={16} className="text-amber-400" />}
        accent="amber"
        cleanForm={false}
      >
        <div className="w-full py-6 rounded-2xl border border-dashed border-white/10 flex flex-col items-center justify-center text-white/30 bg-black/30">
          <Paperclip size={20} className="mb-2 opacity-30" />
          <p className="text-[12px] font-bold">ยังไม่รองรับการแนบไฟล์ (รอตั้งค่าพื้นที่เก็บไฟล์ Firebase Storage)</p>
        </div>
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <div className="space-y-4 h-fit pb-10">

      {/* Credit Limit Checking Card */}
      <GlassCard className={cn(
        "p-5 border-white/15 rounded-3xl shadow-2xl w-full flex flex-col gap-3 transition-colors border-t-4 border-t-nexus-teal",
        isCreditExceeded ? "bg-red-500/10 border-red-500/30" : "bg-neutral-900/90"
      )}>
        <div className="flex justify-between items-center pb-3 border-b border-white/5">
          <span className="text-[11px] font-black uppercase tracking-widest text-white/40">วงเงินเครดิต</span>
          {!customer ? null : isCreditExceeded ? (
            <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-widest text-red-400">
              <AlertTriangle size={12} /> เกินวงเงิน
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
              <ShieldCheck size={12} /> อนุมัติได้
            </span>
          )}
        </div>
        {!customer ? (
          <p className="text-[12px] text-white/40">เลือกลูกค้าเพื่อตรวจสอบวงเงิน</p>
        ) : (
          <div className="space-y-2">
            <div className="flex justify-between items-center text-[12px]">
              <span className="text-white/60 font-bold">วงเงินที่ได้รับ:</span>
              <span className="text-white font-mono font-bold">{hasCreditLimit ? formatCurrency(creditLimit) : "ไม่ได้กำหนด"}</span>
            </div>
            <div className="flex justify-between items-center text-[12px]">
              <span className="text-white/60 font-bold">ยอดใบแจ้งหนี้ค้างชำระ:</span>
              <span className="text-white font-mono font-bold">{formatCurrency(currentBalance)}</span>
            </div>
            {hasCreditLimit && (
              <div className="flex justify-between items-center text-[12px] pt-2 border-t border-white/5">
                <span className={cn("font-black uppercase tracking-widest", isCreditExceeded ? "text-red-400" : "text-emerald-400")}>วงเงินคงเหลือ:</span>
                <span className={cn("font-mono font-black", isCreditExceeded ? "text-red-400" : "text-emerald-400")}>
                  {formatCurrency(creditRemaining)}
                </span>
              </div>
            )}
          </div>
        )}
        {isCreditExceeded && (
          <div className="mt-2 p-2 rounded-lg bg-red-500/20 border border-red-500/30 text-[11px] text-red-400 font-bold leading-relaxed">
            ยอดเงินคงเหลือไม่เพียงพอสำหรับการเปิดใบสั่งขายนี้ กรุณาติดต่อฝ่ายสินเชื่อเพื่อขออนุมัติวงเงินชั่วคราว
          </div>
        )}
      </GlassCard>

      {/* Summary Card */}
      <GlassCard className="p-6 border-white/5 rounded-3xl bg-surface-1 shadow-2xl space-y-4 w-full">
        <div className="flex justify-between items-center text-[12px]">
          <span className="text-white/40 font-bold uppercase tracking-widest text-[11px]">มูลค่ารวม</span>
          <span className="text-white font-mono font-bold">{formatCurrency(summary.subtotal)} บาท</span>
        </div>
        {summary.discount > 0 && (
          <div className="flex justify-between items-center text-[12px]">
            <span className="text-cyan-400/70 font-bold uppercase tracking-widest text-[11px]">ส่วนลดรวม</span>
            <span className="text-cyan-400 font-mono font-bold">-{formatCurrency(summary.discount)} บาท</span>
          </div>
        )}
        {taxType !== "none" && (
          <div className="flex justify-between items-center text-[12px] border-t border-white/5 pt-4">
            <span className="text-white/40 font-bold uppercase tracking-widest text-[11px]">มูลค่าก่อนภาษี</span>
            <span className="text-white font-mono font-bold">{formatCurrency(summary.preVat)} บาท</span>
          </div>
        )}
        {taxType !== "none" && (
          <div className="flex justify-between items-center text-[12px] pb-4 border-b border-white/5">
            <span className="text-white/40 font-bold uppercase tracking-widest text-[11px]">ภาษีมูลค่าเพิ่ม 7% (VAT)</span>
            <span className="text-white font-mono font-bold">{formatCurrency(summary.vat)} บาท</span>
          </div>
        )}
        {wht.whtAmount > 0 && (
          <div className="space-y-1 text-[12px]">
            <div className="flex justify-between"><span className="text-white/60">หัก ณ ที่จ่าย (ตามรายการ)</span><span className="text-warning font-mono font-bold">-{formatCurrency(wht.whtAmount)} บาท</span></div>
            <div className="flex justify-between"><span className="text-white/60">ยอดชำระสุทธิ</span><span className="text-white font-mono font-bold">{formatCurrency(wht.netPayable)} บาท</span></div>
          </div>
        )}
        <div className="flex justify-between items-end pt-4">
          <span className="text-[12px] font-semibold text-white/70 uppercase tracking-widest">จำนวนเงินทั้งสิ้น</span>
          <span className={cn(
            "text-3xl font-black font-mono tracking-tighter",
            isCreditExceeded ? "text-red-400" : "text-cyan-400"
          )}>
            {formatCurrency(summary.grandTotal)} <span className="text-[14px]">THB</span>
          </span>
        </div>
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

