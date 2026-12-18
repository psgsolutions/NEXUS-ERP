"use client";

import { EXPENSE_ACCOUNTS } from "@/lib/payables";
import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useSystemDialog } from "@/context/DialogContext";
import {
  FileText,
  ShieldCheck,
  Camera,
  Trash2,
  Receipt,
  ArrowLeft
} from "lucide-react";
import {
  DocumentPageHeader,
  FormCard,
  FormField,
  PillButton,
  PillCheckbox,
  PillInput,
  ReadonlyFieldValue,
} from "@/components/ui/Base";
import { formatCurrency } from "@/lib/erp-logic";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";
import { AttachmentPicker, uploadAttachments } from "@/components/shared/AttachmentPicker";
import type { PendingFile } from "@/lib/attachments";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { db } from "@/lib/firebase-client";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";
import { SmartSelect } from "@/components/ui/SmartComponents";
import { fromSatang, toSatang, vatOf } from "@/lib/money";
import { useCompanySettings } from "@/hooks/useCompanySettings";

export default function NewExpenseClaimPage() {
  const router = useRouter();
  const { showAlert, showConfirm } = useSystemDialog();

  const [formData, setFormData] = useState({
    claimId: "ออกเลขเมื่อบันทึก",
    employeeId: "",
    expenseAccountCode: EXPENSE_ACCOUNTS[0].code, // ค่าใช้จ่ายเบ็ดเตล็ดทั่วไป
    description: "",
    hasVat: false,
    subtotal: 0,
    projectId: "",
  });
  const { user, companyId } = useAuth();
  // โครงการที่ยังเปิดอยู่ สำหรับเบิกค่าใช้จ่ายเข้าโครงการ
  const { data: projects } = useRealtimeCollection<any>(companyId ? `companies/${companyId}/projects` : "");
  const openProjects = projects.filter((p: any) => p.isDeleted !== true && !["cancelled", "completed", "closed"].includes(String(p.status || "").toLowerCase()));
  // รายชื่อพนักงานแบบย่อจาก server (ไม่ดึงข้อมูลเงินเดือน/บัญชีธนาคาร)
  const [employees, setEmployees] = useState<any[]>([]);
  useEffect(() => {
    if (!companyId) return;
    apiFetch("/api/hr/directory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId }) })
      .then((r) => r.json())
      .then((d) => setEmployees(d.success ? d.employees : []))
      .catch(() => setEmployees([]));
  }, [companyId]);
  const [saving, setSaving] = useState(false);
  // แนะนำรหัสบัญชีจากประวัติค่าใช้จ่ายของบริษัท (ตามรายละเอียดที่พิมพ์) — ใช้เฉพาะเมื่อผู้ใช้ยังไม่เลือกบัญชีเอง
  const accountTouched = useRef(false);
  const [accountHint, setAccountHint] = useState("");
  useEffect(() => {
    const description = formData.description.trim();
    if (!companyId || description.length < 3) { setAccountHint(""); return; }
    const t = setTimeout(() => {
      apiFetch("/api/finance/expenses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "suggestAccount", description }) })
        .then((r) => r.json())
        .then((d) => {
          const s = d.success ? d.suggestion : null;
          if (!s) { setAccountHint(""); return; }
          setAccountHint(`แนะนำจากประวัติ: ${s.code} ${s.name} (รายการคล้ายกัน ${s.matches} รายการ)`);
          if (!accountTouched.current) setFormData((f) => ({ ...f, expenseAccountCode: s.code }));
        })
        .catch(() => setAccountHint(""));
    }, 600);
    return () => clearTimeout(t);
  }, [companyId, formData.description]);
  // รูปใบเสร็จ/บิลที่แนบ (อัปโหลดหลังสร้างใบเบิกแล้ว)
  const [files, setFiles] = useState<PendingFile[]>([]);
  const employeeName = (e: any) => e ? (e.name || [e.firstName, e.lastName].filter(Boolean).join(" ") || e.employeeCode || e.id) : "";

  const { vatRate } = useCompanySettings();
  const [vatAmount, setVatAmount] = useState(0);
  const [grandTotal, setGrandTotal] = useState(0);

  useEffect(() => {
    let vat = 0;
    if (formData.hasVat) {
      vat = vatOf(formData.subtotal, vatRate);
    }
    setVatAmount(vat);
    setGrandTotal(fromSatang(toSatang(formData.subtotal) + toSatang(vat)));
  }, [formData.subtotal, formData.hasVat, vatRate]);

  const handleBack = async () => {
    if (formData.description !== "" || formData.subtotal > 0) {
      if (await showConfirm("คุณมีการกรอกข้อมูลค้างไว้ ต้องการย้อนกลับโดยไม่บันทึกใช่หรือไม่?")) {
        router.back();
      }
    } else {
      router.back();
    }
  };

  // ใบเบิกบันทึกเป็นใบสำคัญจ่าย (expenses) ผู้รับเงินคือพนักงาน: แสดงในแท็บค่าใช้จ่ายของจัดซื้อและเจ้าหนี้ของการเงิน
  const handleSave = async () => {
    if (!formData.employeeId) return void showAlert("กรุณาเลือกพนักงานผู้เบิก", "แจ้งเตือน", "warning");
    if (formData.subtotal <= 0) return void showAlert("กรุณาระบุยอดเงินเบิก", "แจ้งเตือน", "warning");
    if (!formData.description) return void showAlert("กรุณาระบุรายละเอียดการเบิก", "แจ้งเตือน", "warning");
    if (!companyId || !user) return void showAlert("ไม่พบข้อมูลผู้ใช้หรือรหัสบริษัท", "แจ้งเตือน", "error");

    setSaving(true);
    try {
      const res = await apiFetch("/api/finance/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, action: "claim", employeeId: formData.employeeId, expenseAccountCode: formData.expenseAccountCode, description: formData.description, hasVat: formData.hasVat, subtotal: formData.subtotal, projectId: formData.projectId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "บันทึกไม่สำเร็จ");
      const expId = data.expenseId;
      if (files.length) {
        try { await uploadAttachments(companyId, "expense", expId, files); }
        catch (e: any) { showAlert(`สร้างใบเบิก ${expId} แล้ว แต่แนบไฟล์ไม่ครบ: ${e.message} — แนบเพิ่มได้ที่รายการเบิก`, "แนบไฟล์ไม่ครบ", "warning"); router.push("/finance"); return; }
      }
      showAlert(`ส่งคำขอเบิกเงินเรียบร้อยแล้ว (${expId})${files.length ? ` พร้อมไฟล์แนบ ${files.length} ไฟล์` : ""}`);
      router.push("/finance");
    } catch (err: any) {
      showAlert(`บันทึกไม่สำเร็จ: ${err.message}`, "แจ้งเตือน", "error");
    } finally {
      setSaving(false);
    }
  };

  const headerContent = (
    <DocumentPageHeader
      title="เบิกเงินสดย่อยและค่าใช้จ่าย"
      docNumber={formData.claimId || "ใบเบิกใหม่"}
      copyDocNumber={Boolean(formData.claimId)}
      subtitle="ยื่นคำขอเบิกเงินสดย่อย ค่าเดินทาง และค่าใช้จ่ายปฏิบัติงานภายในองค์กร"
      onBack={handleBack}
      actions={
        <>
          <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={handleBack}>
            ยกเลิก
          </PillButton>
          <PillButton variant="confirm" className="h-8 px-5 font-bold text-xs" onClick={handleSave} disabled={saving}>
            <ShieldCheck size={14} className="mr-1.5" /> ส่งคำขอเบิกเงิน
          </PillButton>
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4">
      <FormCard title="ข้อมูลการขอเบิก" icon={<FileText size={15} />}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FormField label="เลขที่เอกสาร">
            <ReadonlyFieldValue mono tone="muted">{formData.claimId}</ReadonlyFieldValue>
          </FormField>
          <FormField label="พนักงานผู้เบิก" required>
            <SmartSelect allowCustom={false} inputClassName="h-9" value={formData.employeeId} onChange={(v) => setFormData({ ...formData, employeeId: v })} placeholder={employees.length === 0 ? "ยังไม่มีข้อมูลพนักงาน" : "พิมพ์รหัสหรือชื่อพนักงาน"} options={employees.map((emp: any) => ({ value: emp.id, label: `${emp.employeeCode || emp.employeeId || emp.id} - ${employeeName(emp)}` }))} />
          </FormField>
        </div>

        <FormField
          label="รหัสบัญชีค่าใช้จ่าย"
          required
          hint={accountHint ? <span className="text-nexus-teal/80">{accountHint}{accountTouched.current ? " — คุณเลือกบัญชีเองแล้ว" : ""}</span> : undefined}
        >
          <SmartSelect allowCustom={false} inputClassName="h-9" value={formData.expenseAccountCode} onChange={(v) => { if (!v) return; accountTouched.current = true; setFormData({ ...formData, expenseAccountCode: v }); }} placeholder="พิมพ์รหัสหรือชื่อบัญชี" options={EXPENSE_ACCOUNTS.map((a) => ({ value: a.code, label: `${a.code} - ${a.name}` }))} />
        </FormField>

        <FormField label="โครงการ (ถ้าเป็นค่าใช้จ่ายของโครงการ)">
          <SmartSelect allowCustom={false} inputClassName="h-9" value={formData.projectId} onChange={(v) => setFormData({ ...formData, projectId: v })} placeholder="ไม่ระบุโครงการ" options={openProjects.map((p: any) => ({ value: p.id, label: `${p.projectId || p.id} - ${p.projectName || p.title || "-"}` }))} />
        </FormField>

        <FormField label="รายละเอียดการเบิก" required>
          <PillInput
            value={formData.description}
            onChange={e => setFormData({ ...formData, description: e.target.value })}
            placeholder="ระบุรายละเอียดค่าใช้จ่ายที่ต้องการเบิก..."
            className="w-full"
          />
        </FormField>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          <FormField label="ยอดเงินเบิกก่อนภาษี" required>
            <PillInput
              type="number"
              value={formData.subtotal || ''}
              onChange={e => setFormData({ ...formData, subtotal: Number(e.target.value) })}
              className="w-full font-mono text-right"
            />
          </FormField>

          <div className="pb-1.5">
            <PillCheckbox
              label={`มีภาษีมูลค่าเพิ่ม ${vatRate}% (คิดเพิ่มจากยอดก่อนภาษี)`}
              checked={formData.hasVat}
              onChange={e => setFormData({ ...formData, hasVat: e.target.checked })}
            />
          </div>
        </div>

        <div className="pt-3 border-t border-white/10">
          <FormField label="แนบรูปถ่ายใบเสร็จ">
            <AttachmentPicker pending={files} onPending={setFiles} disabled={saving} hint="เลือกได้หลายไฟล์พร้อมกัน (รูป/PDF) หรือกดถ่ายรูปจากมือถือ · ระบบย่อรูปให้เอง · เก็บใบเสร็จตัวจริงไว้ด้วย" />
          </FormField>
        </div>
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <FormCard title="สรุปยอดขอเบิก" icon={<Receipt size={15} />} cleanForm={false} className="flex flex-col min-h-[340px]">
      <div className="space-y-3 flex-1">
        <div className="flex justify-between items-center">
          <span className="text-[12px] font-semibold text-white/50">ยอดก่อนภาษี</span>
          <span className="text-[14px] font-mono text-white/85">{formatCurrency(formData.subtotal)}</span>
        </div>

        {formData.hasVat && (
          <div className="flex justify-between items-center">
            <span className="text-[12px] font-semibold text-white/50">ภาษีมูลค่าเพิ่ม ({vatRate}%)</span>
            <span className="text-[14px] font-mono text-cyan-400">{formatCurrency(vatAmount)}</span>
          </div>
        )}
      </div>

      <div className="mt-6 pt-4 border-t border-white/10 space-y-2">
        <div className="flex justify-between items-end">
          <div>
            <span className="block text-[11px] font-semibold text-white/45 mb-1">ยอดสุทธิที่ขอเบิก</span>
            <span className="block text-2xl font-mono text-cyan-400 font-bold">
              {formatCurrency(grandTotal)}
            </span>
          </div>
          <span className="text-[12px] font-semibold text-white/45 pb-1">บาท</span>
        </div>
      </div>
    </FormCard>
  );

  return (
    <NexusPageLayout
      header={headerContent}
      leftContent={leftContent}
      rightSidebar={rightSidebar}
    />
  );
}
