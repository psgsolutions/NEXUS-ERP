"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Building2, Save } from "lucide-react";
import { FormCard, FormField, PillButton, PillInput, PillSelect, cn } from "@/components/ui/Base";
import { InfoTip } from "@/components/guide/Guidance";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";
import { can } from "@/lib/permissions";
import { TaxUnitPanel } from "@/components/shared/TaxUnitPanel";
import { SpellHint } from "@/components/shared/SpellHint";
import { useSuppliers } from "@/hooks/useCustomers";
import { partyDocName, taxIdProblem } from "@/lib/party-identity";
import { emailProblem, phoneProblem } from "@/lib/contact-check";
import { useInlineValidation } from "@/hooks/useMicroInteractions";
import { FieldState } from "@/components/ui/MicroInteractions";
import { RecordDeleteButton } from "@/components/shared/RecordDeleteButton";
import { SupplierProductsCard } from "@/components/shared/SupplierProductsCard";
import { LaborRatesCard } from "@/components/shared/LaborRatesCard";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { THAI_BANKS } from "@/lib/choices";
import { ThaiAddressAutocomplete } from "@/components/ui/ThaiAddressAutocomplete";

/**
 * ข้อมูลผู้ขาย/ผู้รับเหมา: ดูและแก้ไข (ฝ่ายจัดซื้อ procurement:edit)
 * ผู้ขายที่สร้างจากฟอร์มหรือนำเข้า Excel ใช้หน้านี้เหมือนกัน · ผู้รับเหมารหัสเดียวกันถูกแก้ตามไปด้วย
 */

const FIELDS = ["name", "taxId", "branchCode", "unitName", "taxInvoiceName", "category", "addressNo", "subDistrict", "district", "province", "zipCode",
  "phone", "email", "contactPerson", "bankName", "bankAccount", "bankAccountName", "creditTermDays", "status"] as const;
type Form = Record<(typeof FIELDS)[number], string>;

const CATEGORY: Record<string, string> = { COMPANY: "บริษัท", STORE: "ห้าง/ร้าน", TEAM: "ทีมช่าง" };


export default function SupplierDetailPage() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(String(params.id || ""));
  const router = useRouter();
  const { companyId, roles } = useAuth();
  const canEdit = can(roles, "procurement:edit");
  const { data: allSuppliers } = useSuppliers<any>({ includeGroupOnly: true });
  const [record, setRecord] = useState<any>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const taxIdVal = useInlineValidation(form?.taxId || "", taxIdProblem);
  const phoneVal = useInlineValidation(form?.phone || "", phoneProblem);
  const emailVal = useInlineValidation(form?.email || "", emailProblem);

  const post = useCallback(async (body: Record<string, any>) => {
    const res = await apiFetch("/api/master-data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, ...body }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.success) throw new Error(d.error || "ไม่สำเร็จ");
    return d;
  }, [companyId]);

  const load = useCallback(async () => {
    if (!companyId || !id) return;
    try {
      const r = (await post({ action: "get", entity: "suppliers", id })).record;
      setRecord(r);
      const cat = String(r.entity_category || r.contractor_type || "COMPANY").toUpperCase();
      setForm({
        name: r.name || r.supplierName || "", taxId: r.taxId || r.tax_id || "", branchCode: r.branchCode || r.branch_code || "00000",
        unitName: r.unitName || "", taxInvoiceName: r.taxInvoiceName || "", category: CATEGORY[cat] ? cat : "COMPANY",
        addressNo: r.address_detail || r.addressNo || r.address || "", subDistrict: r.subDistrict || "", district: r.district || "", province: r.province || "", zipCode: r.zipCode || "",
        phone: r.phone || "", email: r.email || "", contactPerson: r.contact_person || r.contactName || r.contactPerson || "",
        bankName: r.bankName || r.bank_name || "", bankAccount: r.bankAccount || r.account_number || "", bankAccountName: r.bankAccountName || r.account_name || "",
        creditTermDays: String(r.creditTermDays ?? (parseInt(String(r.payment_term || ""), 10) || "")), status: r.isActive === false || r.status === "inactive" ? "inactive" : "active",
      });
    } catch (err: any) {
      setMsg({ text: err.message, error: true });
    }
  }, [companyId, id, post]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!form) return;
    if (!form.name.trim()) return setMsg({ text: "กรุณาระบุชื่อผู้ขาย", error: true });
    if (form.taxId && taxIdProblem(form.taxId)) return setMsg({ text: taxIdProblem(form.taxId), error: true });
    setSaving(true);
    setMsg(null);
    try {
      const days = Number(form.creditTermDays) || 0;
      const address = [form.addressNo, form.subDistrict, form.district, form.province, form.zipCode].filter(Boolean).join(" ");
      const changes = {
        name: form.name.trim(), supplierName: form.name.trim(), taxId: form.taxId, tax_id: form.taxId, branchCode: form.branchCode, unitName: form.unitName, taxInvoiceName: form.taxInvoiceName,
        entity_category: form.category, contractor_type: form.category, category: CATEGORY[form.category],
        address_detail: form.addressNo, addressNo: form.addressNo, subDistrict: form.subDistrict, district: form.district, province: form.province, zipCode: form.zipCode, address,
        phone: form.phone, email: form.email, contact_person: form.contactPerson, contactName: form.contactPerson,
        bankName: form.bankName, bank_name: form.bankName, bankAccount: form.bankAccount, account_number: form.bankAccount, bankAccountName: form.bankAccountName, account_name: form.bankAccountName,
        creditTermDays: days, payment_term: `${days} Days`, status: form.status, isActive: form.status === "active",
      };
      await post({ action: "update", entity: "suppliers", id, scope: "group", changes });
      // ผู้รับเหมารหัสเดียวกัน (สร้างคู่กันตอนลงทะเบียน) — ไม่มีก็ข้าม
      await post({ action: "update", entity: "contractors", id, scope: "group", changes }).catch(() => undefined);
      setMsg({ text: "บันทึกข้อมูลผู้ขายแล้ว" });
      await load();
    } catch (err: any) {
      setMsg({ text: err.message, error: true });
    } finally {
      setSaving(false);
    }
  };

  if (!record || !form) return <div className="p-10 text-white/60">{msg?.error ? msg.text : "กำลังโหลด..."}</div>;
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const input = (k: keyof Form, extra = "") => <PillInput value={form[k]} disabled={!canEdit} onChange={(e) => set({ [k]: e.target.value } as Partial<Form>)} className={cn("w-full h-8", extra)} />;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-transparent">
      <header className="px-6 py-2.5 min-h-[60px] border-b border-white/5 flex items-center justify-between gap-3 bg-black/20 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <PillButton variant="glass" onClick={() => router.push("/procurement")} className="w-9 h-9 p-0 flex items-center justify-center" aria-label="กลับ"><ArrowLeft size={18} /></PillButton>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-white tracking-tight leading-none truncate">{partyDocName({ name: form.name, unitName: form.unitName, taxInvoiceName: form.taxInvoiceName }) || "ผู้ขาย"}</h1>
            <p className="text-xs font-semibold text-white/60 mt-1 leading-none truncate font-mono">{record.supplierCode || id} · {CATEGORY[form.category]}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <RecordDeleteButton kind="suppliers" id={id} name={form.name} record={record} onDeleted={() => router.push("/procurement")} />
          {canEdit && <PillButton variant="save" onClick={save} disabled={saving} className="h-9 px-5 text-xs"><Save size={14} className="mr-1.5" /> {saving ? "กำลังบันทึก..." : "บันทึกข้อมูล"}</PillButton>}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        <div className="p-5 max-w-[1400px] mx-auto space-y-4">
          {msg && <div className={cn("p-3 rounded-xl text-xs font-bold border", msg.error ? "bg-danger/10 border-danger/20 text-danger" : "bg-nexus-teal/10 border-nexus-teal/20 text-nexus-teal")}>{msg.text}</div>}

          <FormCard title="ข้อมูลผู้ขาย" icon={<Building2 size={16} className="text-nexus-teal" />} accent="teal">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              <FormField label="ชื่อผู้ขาย / นิติบุคคล" className="md:col-span-2">
                {input("name")}
                <SpellHint value={form.name} onFix={(v) => set({ name: v })} />
              </FormField>
              <FormField label="เลขประจำตัวผู้เสียภาษี" error={taxIdVal.message || undefined}>
                <FieldState state={canEdit ? taxIdVal.state : "idle"} showMessage={false}>
                  <PillInput value={form.taxId} disabled={!canEdit} onChange={(e) => set({ taxId: e.target.value })} onBlur={taxIdVal.onBlur} className="w-full h-8 font-mono" />
                </FieldState>
              </FormField>
              <FormField label="รหัสสาขา" tip={<InfoTip text="สำนักงานใหญ่ = 00000 · ใช้บนหนังสือรับรองหัก ณ ที่จ่าย" />}>{input("branchCode", "font-mono")}</FormField>
              <div className="md:col-span-2 xl:col-span-4">
                <TaxUnitPanel records={allSuppliers || []} taxId={form.taxId} branchCode={form.branchCode} unitName={form.unitName} taxInvoiceName={form.taxInvoiceName} baseName={form.name} exceptId={id} hrefOf={(sid) => `/procurement/suppliers/${sid}`} disabled={!canEdit} onChange={(v) => set(v)} />
              </div>
              <FormField label="ประเภท">
                <PillSelect value={form.category} disabled={!canEdit} onChange={(e) => set({ category: e.target.value })} className="w-full h-8">
                  {Object.entries(CATEGORY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </PillSelect>
              </FormField>
              <FormField label="สถานะ">
                <PillSelect noUsageSort value={form.status} disabled={!canEdit} onChange={(e) => set({ status: e.target.value })} className="w-full h-8">
                  <option value="active">ใช้งาน</option>
                  <option value="inactive">ระงับ</option>
                </PillSelect>
              </FormField>
              <FormField label="เครดิต (วัน)">{input("creditTermDays", "text-right font-mono")}</FormField>
              <FormField label="ผู้ติดต่อ">{input("contactPerson")}</FormField>
              <FormField label="ที่อยู่ (เลขที่ อาคาร ถนน)" className="md:col-span-2">{input("addressNo")}</FormField>
              <FormField label="ตำบล/แขวง">{canEdit
                ? <ThaiAddressAutocomplete value={form.subDistrict} onChange={(e) => set({ subDistrict: e.target.value })} onSelect={(a) => set(a)} placeholder="พิมพ์ชื่อตำบล/แขวง" className="w-full h-8" />
                : input("subDistrict")}</FormField>
              <FormField label="อำเภอ/เขต">{input("district")}</FormField>
              <FormField label="จังหวัด">{input("province")}</FormField>
              <FormField label="รหัสไปรษณีย์">{input("zipCode", "font-mono")}</FormField>
              <FormField label="โทรศัพท์" error={canEdit ? phoneVal.message || undefined : undefined}>
                <FieldState state={canEdit ? phoneVal.state : "idle"} showMessage={false}>
                  <PillInput value={form.phone} disabled={!canEdit} onChange={(e) => set({ phone: e.target.value })} onBlur={phoneVal.onBlur} className="w-full h-8 font-mono" />
                </FieldState>
              </FormField>
              <FormField label="อีเมล" error={canEdit ? emailVal.message || undefined : undefined}>
                <FieldState state={canEdit ? emailVal.state : "idle"} showMessage={false}>
                  <PillInput type="email" value={form.email} disabled={!canEdit} onChange={(e) => set({ email: e.target.value })} onBlur={emailVal.onBlur} className="w-full h-8" />
                </FieldState>
              </FormField>
              <FormField label="ธนาคาร"><ChoiceInput historyKey="finance.bankName" value={form.bankName} onChange={(v) => set({ bankName: v })} options={THAI_BANKS} disabled={!canEdit} placeholder="เลือกหรือพิมพ์ชื่อธนาคาร" className="w-full" /></FormField>
              <FormField label="เลขที่บัญชี">{input("bankAccount", "font-mono")}</FormField>
              <FormField label="ชื่อบัญชี" className="md:col-span-2">{input("bankAccountName")}</FormField>
            </div>
          </FormCard>

          {/* อัตราค่าแรง: ผู้ขายและผู้รับเหมาใช้รหัสเดียวกัน — เพิ่ม/แก้อัตราให้ช่างที่มีอยู่แล้วได้ */}
          <LaborRatesCard contractorId={id} contractorName={form.name} />

          {/* สินค้าที่ผู้ขายรายนี้ขาย (สินค้าหนึ่งตัวมีผู้ขายได้หลายราย) */}
          <SupplierProductsCard supplierId={id} />
        </div>
      </div>
    </div>
  );
}
