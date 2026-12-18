"use client";

import { useToday } from "@/hooks/useToday";
import { useSystemDialog } from "@/context/DialogContext";
import React, { useState, useMemo, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Save, Send, Building2, Calendar, Plus, Info, AlertTriangle, Search, Trash2, FileText, Mail, MessageSquare, Download, Edit3, ChevronDown, CheckCircle2, Lock, Share2 } from 'lucide-react';
import { DocumentPageHeader, FormCard, FormField, ReadonlyFieldValue, PillButton, PillCheckbox, PillSelect, PillTextarea, cn, NexusDatePicker, GlassCard, Modal, PillInput } from "@/components/ui/Base";
import { QUOTATION_DOC_DISCOUNT_DEFAULT, quotationSummary, type DiscountType } from "@/lib/quotation-calc";
import { DocumentItemsTable } from "@/components/commerce/DocumentItemsTable";
import { QuotationPaymentSchedulesCard, QuotationWarrantyTermsCard } from "@/components/commerce/QuotationTermsCards";
import { DocumentAttachmentsCard, uploadQuotationAttachments } from "@/components/commerce/DocumentAttachmentsCard";
import { SellingCostsCard } from "@/components/commerce/SellingCostsCard";
import { sellingCostCustomerOf, sellingCostErrors, type SellingCostLine } from "@/lib/selling-costs";
import type { PendingFile } from "@/lib/attachments";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { PAYMENT_TERMS, DELIVERY_TERMS } from "@/lib/choices";
import { DocumentPdfModal } from "@/components/documents/DocumentPdfViewer";
import { quotationLines, quotationModel } from "@/lib/documents/build";
import { documentProfileOf } from "@/lib/documents/profile";
import {
  VatTypeV3,
  formatCurrency,
  getProfitRainbowColor,
  validateQuotationDates,
  canWriteBackToProductMaster,
  calculateProfitAmount,
  QUOTATION_STATUS_LABELS,
  QUOTATION_STATUS_COLORS
} from "@/lib/erp-logic";
import { can, canViewCost } from "@/lib/permissions";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useCustomers } from "@/hooks/useCustomers";
import { useCompanyProjects } from "@/hooks/useCompanyProjects";
import { useRealtimeDocument } from "@/hooks/useRealtimeDocument";
import { useAuth } from "@/context/AuthContext";
import { convertAmountForTaxType, repriceForTaxType, vatIncludedRate } from "@/lib/vat-markup";
import { customerAddressParts, formatAddress } from "@/lib/address";
import { resolveCompanySettings } from "@/lib/company-settings";
import { SmartSelect, StepperInput, DiscountInput, SciFiDropdownPortal } from "@/components/ui/SmartComponents";
import { searchAddressByPostalCode } from "@/lib/thailand-address-helper";
import { db } from "@/lib/firebase-client";
import { apiFetch } from "@/lib/api-client";
import { docProfileSummary, effectiveDocProfile, quotationDefaults } from "@/lib/customer-doc-profile";
import { partyDocName } from "@/lib/party-identity";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { addDays } from "@/lib/datetime";

export default function QuotationCreationPage() {
  const { showAlert } = useSystemDialog();
  const router = useRouter();
  const { user, companyId, role, roles } = useAuth();

  // Data Fetching from both root collection and company subcollection
  const effectiveCompanyId = companyId || "";
  const { data: companyCustomers, loading: companyCustomersLoading } = useCustomers();
  const { data: users, loading: usersLoading } = useRealtimeCollection('users');

  const customersLoading = companyCustomersLoading;

  // Combine & deduplicate customer data from all Firestore stores
  const customers = useMemo(() => {
    const allItems = [...(companyCustomers || [])];
    const mapById = new Map<string, any>();
    const seenKeys = new Set<string>();
    const result: any[] = [];

    allItems.forEach((c: any) => {
      if (!c || !c.id || c.isDeleted === true) return;

      const nameKey = (c.customerName || c.name || c.companyName || "").trim().toLowerCase();
      const taxKey = (c.taxId || c.customerTaxId || "").trim().toLowerCase();
      const uniqueKey = taxKey ? `tax_${taxKey}` : nameKey ? `name_${nameKey}` : `id_${c.id}`;

      if (!mapById.has(c.id) && !seenKeys.has(uniqueKey)) {
        mapById.set(c.id, c);
        seenKeys.add(uniqueKey);
        result.push(c);
      }
    });

    return result;
  }, [companyCustomers]);

  // Auto-generated fields
  // เลขที่เอกสารออกโดยเซิร์ฟเวอร์ตอนบันทึกครั้งแรก (เลขจริงตามลำดับ ไม่ซ้ำ)
  const [quotationNumber, setQuotationNumber] = useState("");

  // Header State
  const [quotationType, setQuotationType] = useState("SALE");
  const [projectId, setProjectId] = useState("");
  const today = useToday();
  const [docDate, setDocDate] = useState(today);
  const [validDays, setValidDays] = useState<number>(30);
  const [validUntil, setValidUntil] = useState(() => addDays(today, 30));
  const [paymentTerms, setPaymentTerms] = useState("เงินสด");
  const [referenceNo, setReferenceNo] = useState("");
  // ใส่ลายเซ็น/ตราประทับอิเล็กทรอนิกส์ในใบเสนอราคาฉบับนี้หรือไม่ (ค่าเริ่มต้น = ใส่ตามที่ตั้งไว้)
  const [useStamp, setUseStamp] = useState(true);
  const createKey = useRef("");
  const [savingKind, setSavingKind] = useState<"" | "draft" | "submit">("");
  // ลูกค้าใหม่ที่ระบบสร้างให้ตอนบันทึกครั้งก่อนบนหน้านี้ — บันทึกซ้ำใช้รหัสเดิม ไม่สร้างลูกค้าซ้ำ (ถ้ายังพิมพ์ชื่อเดิม)
  const createdCustomer = useRef<{ id: string; name: string } | null>(null);
  const [useSignature, setUseSignature] = useState(true);

  useEffect(() => {
    if (docDate && validDays !== undefined) {
      setValidUntil(addDays(docDate, Number(validDays) || 0));
    }
  }, [docDate, validDays]);

  // Customer State
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const selectedCustomer = useMemo(() => customers.find(c => c.id === selectedCustomerId), [customers, selectedCustomerId]);
  // ชื่อบนเอกสารของหน่วยงาน (หน่วยงานย่อยภายใต้เลขผู้เสียภาษีเดียวกันแยกชื่อกันได้)
  const getCustomerName = (c: any) => partyDocName(c) || c?.customerName || "";

  const [isEditingAddress, setIsEditingAddress] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [startShare, setStartShare] = useState(false);
  const [isSendMenuOpen, setIsSendMenuOpen] = useState(false);
  const canSeeCost = canViewCost(roles);

  const [addrLine1, setAddrLine1] = useState("");
  const [addrLine2, setAddrLine2] = useState("");
  const [subDistrict, setSubDistrict] = useState("");
  const [district, setDistrict] = useState("");
  const [province, setProvince] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [customerTaxId, setCustomerTaxId] = useState("");
  const [customerBranch, setCustomerBranch] = useState("สำนักงานใหญ่");
  const [contactPerson, setContactPerson] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");

  useEffect(() => {
    if (selectedCustomer) {
      setIsEditingAddress(false);
      const a = customerAddressParts(selectedCustomer);
      setAddrLine1(a.line1);
      setAddrLine2(a.line2);
      setSubDistrict(a.subDistrict);
      setDistrict(a.district);
      setProvince(a.province);
      setPostalCode(a.postalCode);
      setCustomerTaxId(selectedCustomer.taxId || selectedCustomer.customerTaxId || "");
      if (selectedCustomer.customerBranch || selectedCustomer.branch || selectedCustomer.branchCode) {
        setCustomerBranch(selectedCustomer.customerBranch || selectedCustomer.branch || selectedCustomer.branchCode);
      }
      if (selectedCustomer.contactPerson || selectedCustomer.contact || selectedCustomer.primaryContact) {
        setContactPerson(selectedCustomer.contactPerson || selectedCustomer.contact || selectedCustomer.primaryContact);
      }
      if (selectedCustomer.contactPhone || selectedCustomer.phone || selectedCustomer.mobile) {
        setContactPhone(selectedCustomer.contactPhone || selectedCustomer.phone || selectedCustomer.mobile);
      }
      if (selectedCustomer.contactEmail || selectedCustomer.email) {
        setContactEmail(selectedCustomer.contactEmail || selectedCustomer.email);
      }
    } else {
      setAddrLine1("");
      setAddrLine2("");
      setSubDistrict("");
      setDistrict("");
      setProvince("");
      setPostalCode("");
      setCustomerTaxId("");
      setCustomerBranch("สำนักงานใหญ่");
      setContactPerson("");
      setContactPhone("");
      setContactEmail("");
    }
  }, [selectedCustomer]);

  // Customer Smart Search State
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");

  const customerOptions = useMemo(() => {
    return customers.map(c => {
      const name = getCustomerName(c);
      const code = c.customerCode || c.code || "";
      const taxId = c.taxId || c.customerTaxId || "";
      const contact = c.contactPerson || c.contact || c.primaryContact || "";
      const phone = c.contactPhone || c.phone || c.mobile || "";
      const addr = formatAddress(customerAddressParts(c));
      const descParts = [];
      if (code) descParts.push(`รหัส: ${code}`);
      if (taxId) descParts.push(`เลขผู้เสียภาษี: ${taxId}`);
      if (contact) descParts.push(`ผู้ติดต่อ: ${contact}`);
      if (phone) descParts.push(`โทร: ${phone}`);
      if (addr) descParts.push(addr);
      return {
        value: c.id,
        label: name,
        description: descParts.join(" • ")
      };
    });
  }, [customers]);

  const salespersonOptions = useMemo(() => {
    return users.map((u: any) => ({
      value: u.id,
      label: u?.displayName || u?.name || u?.email || "ไม่ระบุชื่อ",
      description: u?.email && u?.email !== (u?.displayName || u?.name) ? u.email : undefined,
    }));
  }, [users]);

  // Table State
  const [items, setItems] = useState<any[]>([]);

  // Summary State
  const [taxType, setTaxType] = useState<VatTypeV3>("EXCLUSIVE");
  const [termsAndConditions, setTermsAndConditions] = useState("1. กำหนดยืนราคา 30 วันนับจากวันที่เสนอราคา\n2. การรับประกันสินค้าเป็นไปตามเงื่อนไขของบริษัท");
  const [remark, setRemark] = useState("");
  const [whtRate, setWhtRate] = useState<number>(0);

  // เปลี่ยนรูปแบบภาษี: แปลงราคาและส่วนลดแบบจำนวนเงิน (ทั้งรายบรรทัดและท้ายบิล) ให้ยอดก่อน VAT คงเดิม
  const handleTaxTypeChange = (newType: VatTypeV3) => {
    if (newType === taxType) return;
    setItems(prev => repriceForTaxType(prev, taxType, newType, vatRate));
    if (docDiscountType === "AMOUNT") setDocDiscountValue(convertAmountForTaxType(docDiscountValue, taxType, newType, vatRate));
    setTaxType(newType);
  };

  // Extended CRM & Logistics Data (Batch B)
  const [probability, setProbability] = useState<number>(50);
  const [expectedCloseDate, setExpectedCloseDate] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [sellingCostLines, setSellingCostLines] = useState<SellingCostLine[]>([]);
  const [leadSource] = useState("");
  const [projectName, setProjectName] = useState("");
  const [incoTerms, setIncoTerms] = useState("");
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [savedQuotationId, setSavedQuotationId] = useState("");
  const [expectedDeliveryDays, setExpectedDeliveryDays] = useState<number>(30);

  // โปรไฟล์เอกสารของลูกค้า: เลือกลูกค้าแล้วตั้งค่าเอกสารให้ตามที่องค์กรนั้นต้องการ
  const [profileNotice, setProfileNotice] = useState("");
  // บันทึกใบนี้ด้วยประเภทราคาที่ต่างจากปกติของลูกค้า -> เสนอให้จำเป็นค่าของลูกค้า
  const [learnPrice, setLearnPrice] = useState<"" | "EXCLUSIVE" | "INCLUSIVE">("");
  const rememberPrice = async () => {
    if (!selectedCustomer || !learnPrice) return;
    try {
      const raw = selectedCustomer.docProfile || { orgType: "PRIVATE" };
      const res = await apiFetch("/api/master-data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "update", entity: "customers", id: selectedCustomer.id, scope: "company", changes: { docProfile: { ...raw, priceDisplay: learnPrice } } }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || "บันทึกไม่สำเร็จ");
      setProfileNotice("จำแล้ว — ใบเสนอราคาครั้งต่อไปของลูกค้ารายนี้ใช้ประเภทราคานี้อัตโนมัติ");
      setLearnPrice("");
    } catch (e: any) {
      setProfileNotice(e.message);
    }
  };
  useEffect(() => {
    setProfileNotice("");
    setLearnPrice("");
    if (!selectedCustomer) return;
    const d = quotationDefaults({ ...effectiveDocProfile(selectedCustomer), creditTermDays: selectedCustomer.creditTermDays ?? selectedCustomer.docProfile?.creditTermDays });
    // ยังไม่มีราคา -> ตั้งประเภทราคาให้เลย, มีราคาแล้ว -> แจ้งให้ตรวจ (ไม่แปลงราคาที่กรอกไว้)
    if (!items.some((it: any) => Number(it.price) > 0)) setTaxType(d.taxType);
    else if (d.taxType !== taxType && taxType !== "INCLUSIVE_AUTO") setProfileNotice(`ลูกค้ารายนี้ใช้${d.taxType === "INCLUSIVE" ? "ราคารวม VAT" : "ราคาก่อน VAT"} — ตรวจประเภทภาษีของใบนี้`);
    if (d.paymentTerms) setPaymentTerms(d.paymentTerms);
    if (d.note) setRemark((prev) => (prev.includes(d.note) ? prev : prev ? `${prev}\n${d.note}` : d.note));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCustomerId]);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [selectedSalespersonId, setSelectedSalespersonId] = useState("");

  // Auto set expectedCloseDate from docDate + expectedDeliveryDays
  useEffect(() => {
    if (docDate && expectedDeliveryDays !== undefined) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(docDate)) setExpectedCloseDate(addDays(docDate, Number(expectedDeliveryDays) || 0));
    }
  }, [docDate, expectedDeliveryDays]);

  const dateValidation = useMemo(() => {
    return validateQuotationDates(docDate, expectedCloseDate);
  }, [docDate, expectedCloseDate]);

  // Document Discount & Terms State (Patch 7 & 10)
  const [docDiscountType, setDocDiscountType] = useState<DiscountType>(QUOTATION_DOC_DISCOUNT_DEFAULT);
  const [docDiscountValue, setDocDiscountValue] = useState<number>(0);
  const [paymentSchedules, setPaymentSchedules] = useState<Array<{ id: string; name: string; percent: number; amount: number }>>([]);
  const [warrantyTerms, setWarrantyTerms] = useState("รับประกันสินค้า 1 ปี");
  const [scopeOfWork, setScopeOfWork] = useState("");
  const [exclusions, setExclusions] = useState("");

  // Projects list for SmartSelect (Patch 9)
  const { data: rawProjects = [] } = useCompanyProjects();
  const projectOptions = useMemo(() => {
    return rawProjects.map((p: any) => ({
      value: p.id,
      label: p.projectName || p.title || p.name || p.id,
      description: `รหัส: ${p.projectId || p.code || p.projectCode || p.id}`
    }));
  }, [rawProjects]);

  // Postal Code Auto-fill (Patch 9)
  useEffect(() => {
    if (postalCode && postalCode.trim().length === 5) {
      try {
        const results = searchAddressByPostalCode(postalCode.trim());
        if (results && results.length > 0) {
          const match = results[0];
          if (match.subdistrict || match.district) setSubDistrict(match.subdistrict || match.district || "");
          if (match.district) setDistrict(match.district || "");
          if (match.province) setProvince(match.province || "");
        }
      } catch (e) {
        // Ignore fallback
      }
    }
  }, [postalCode]);

  // Fetch Company Config for Settings (min GP threshold & price deviation warning)
  // อ่านเฉพาะเอกสารบริษัทตัวเอง (tenant rules ไม่อนุญาตให้ list companies ทั้งหมด)
  const { data: companyDoc } = useRealtimeDocument(effectiveCompanyId ? `companies/${effectiveCompanyId}` : null);
  const companyDocs = useMemo<any[]>(() => (companyDoc ? [companyDoc] : []), [companyDoc]);
  const vatRate = resolveCompanySettings(companyDoc).vatRate;
  const companyConfig = useMemo(() => {
    const matched = companyDocs.find((c: any) => c.id === effectiveCompanyId || c.companyId === effectiveCompanyId);
    return matched?.settings || {};
  }, [companyDocs, effectiveCompanyId]);

  const minGpPercentForAutoSend = companyConfig.minGpPercentForAutoSend ?? 15;
  const priceDeviationWarningPercent = companyConfig.priceDeviationWarningPercent ?? 10;

  useEffect(() => {
    if (user?.uid && !selectedSalespersonId) {
      setSelectedSalespersonId(user.uid);
    }
  }, [user, selectedSalespersonId]);

  // Guardrail State
  const [status, setStatus] = useState("DRAFT");
  const [showCreditWarning, setShowCreditWarning] = useState(false);

  // Calculation Engine (Patch 4, 7)
  // สูตรกลาง (src/lib/quotation-calc.ts) ตัวเดียวกับหน้าสร้าง/หน้าแก้และ server: ยอดบนจอตรงกับยอดที่บันทึกเสมอ
  const summary = useMemo(
    () => quotationSummary({ lines: items, taxType, vatRate, whtRate, docDiscountType, docDiscountValue }),
    [items, taxType, whtRate, vatRate, docDiscountType, docDiscountValue],
  );

  const sellingCostCustomer = useMemo(
    () =>
      sellingCostCustomerOf({
        customerId: selectedCustomerId,
        customerName: selectedCustomer ? getCustomerName(selectedCustomer) : customerSearchTerm.trim(),
        customerTaxId,
        contactPerson,
      }),
    [selectedCustomerId, selectedCustomer, customerSearchTerm, customerTaxId, contactPerson],
  );

  const sellingCostQuote = useMemo(
    () => ({ lines: items, taxType, vatRate, docDiscountType, docDiscountValue }),
    [items, taxType, vatRate, docDiscountType, docDiscountValue],
  );

  const rainbow = getProfitRainbowColor(summary.profitMargin);

  // Guardrail check
  useEffect(() => {
    if (selectedCustomer && selectedCustomer.creditLimit) {
      const currentBalance = Number(selectedCustomer.currentBalance) || 0;
      const limit = Number(selectedCustomer.creditLimit);
      if (currentBalance + summary.grandTotal > limit) {
        setShowCreditWarning(true);
        if (status === "DRAFT") setStatus("PENDING_APPROVAL");
      } else {
        setShowCreditWarning(false);
        if (status === "PENDING_APPROVAL") setStatus("DRAFT");
      }
    } else {
      setShowCreditWarning(false);
      if (status === "PENDING_APPROVAL") setStatus("DRAFT");
    }
  }, [summary.grandTotal, selectedCustomer, status]);

  // PDF Document Preview Data
  const previewDocumentData = useMemo(() => {
    // ตัวอย่างเอกสารจากข้อมูลที่กำลังแก้ไข (ใช้เทมเพลตมาตรฐานเดียวกับ PDF ที่บันทึกแล้ว) — ไม่เติมข้อมูลบริษัท/ลูกค้าปลอม
    const company = companyDocs.find((c: any) => c.id === effectiveCompanyId || c.companyId === effectiveCompanyId);
    const branchText = String(customerBranch || "");
    return quotationModel({
      number: quotationNumber || "", date: docDate, validUntil, status: "DRAFT",
      seller: documentProfileOf(company),
      customer: {
        name: selectedCustomer ? getCustomerName(selectedCustomer) : customerSearchTerm,
        taxId: customerTaxId, branchCode: (branchText.match(/\d{5}/) || [""])[0], branchName: branchText,
        address: formatAddress({ line1: addrLine1, line2: addrLine2, subDistrict, district, province, postalCode }),
        contact: contactPerson, phone: contactPhone, email: contactEmail,
      },
      lines: quotationLines(items.map((it: any) => ({ ...it, itemType: it.itemType, productName: it.name, unitPrice: it.price, uom: it.unit }))),
      lineTotal: summary.subTotal + summary.docDiscountAmount, billDiscount: summary.docDiscountAmount, net: summary.subTotal,
      vat: summary.vatAmount, grand: summary.grandTotal, taxType, wht: summary.whtAmount, payable: summary.netPayable,
      paymentTerms, deliveryDays: expectedDeliveryDays, terms: termsAndConditions, remark, projectName, scope: scopeOfWork, exclusions, warranty: warrantyTerms,
      noStamp: !useStamp, noSign: !useSignature,
    });
  }, [quotationNumber, docDate, validUntil, companyDocs, effectiveCompanyId, selectedCustomer, customerSearchTerm, customerBranch, customerTaxId, addrLine1, addrLine2, subDistrict, district, province, postalCode, contactPerson, contactPhone, contactEmail, items, summary, taxType, paymentTerms, expectedDeliveryDays, termsAndConditions, remark, projectName, scopeOfWork, exclusions, warrantyTerms, useStamp, useSignature]);

  // Handle Save with Multi-channel Audit Trail (Patch 11 & 12)
  const handleSave = async (isSubmit: boolean = false, sendChannel?: 'EMAIL' | 'LINE' | 'DOWNLOAD' | 'SYSTEM') => {
    if (savingKind) return;
    if (!selectedCustomerId && !customerSearchTerm.trim()) {
      showAlert("กรุณาระบุชื่อลูกค้า", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!contactPerson || !contactPerson.trim()) {
      showAlert("กรุณาระบุชื่อผู้ติดต่อ (บังคับกรอก)", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!customerTaxId || !/^\d{13}$/.test(customerTaxId.trim())) {
      showAlert("กรุณาระบุเลขประจำตัวผู้เสียภาษีให้ถูกต้องครบ 13 หลัก", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!addrLine1.trim() && !selectedCustomer?.address) {
      showAlert("กรุณาระบุที่อยู่สำหรับเปิดบิล", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!quotationType) {
      showAlert("กรุณาระบุประเภทงานเสนอราคา", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!docDate) {
      showAlert("กรุณาระบุวันที่ออกเอกสาร", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    const dateValidation = validateQuotationDates(docDate, expectedCloseDate);
    if (!dateValidation.isValid) {
      showAlert(dateValidation.error || "วันที่ไม่ถูกต้อง");
      return;
    }
    if (items.length === 0) {
      showAlert("กรุณาเพิ่มรายการสินค้าหรือบริการอย่างน้อย 1 รายการ", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.itemType === 'GROUP_HEADER') continue;
      if (!item.qty || Number(item.qty) <= 0) {
        showAlert(`กรุณาระบุจำนวนสินค้าในรายการที่ ${i + 1}`, "ข้อมูลไม่ครบ", "warning");
        return;
      }
      if (!item.price || Number(item.price) < 0) {
        showAlert(`กรุณาระบุราคาต่อหน่วยในรายการที่ ${i + 1}`, "ข้อมูลไม่ครบ", "warning");
        return;
      }
    }
    const totalPaymentPercent = paymentSchedules.reduce((sum, p) => sum + (Number(p.percent) || 0), 0);
    if (paymentSchedules.length > 0 && Math.abs(totalPaymentPercent - 100) > 0.01) {
      showAlert("ผลรวมสัดส่วนงวดชำระต้องเท่ากับ 100%", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!companyId) {
      showAlert("ไม่พบรหัสบริษัท กรุณาเข้าสู่ระบบใหม่", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (canSeeCost && sellingCostLines.length > 0) {
      const firstSellingErr = Object.values(sellingCostErrors(sellingCostLines, sellingCostCustomer))[0];
      if (firstSellingErr) {
        showAlert(`ค่าใช้จ่ายการขาย: ${firstSellingErr}`, "ข้อมูลไม่ครบ", "warning");
        return;
      }
    }

    setSavingKind(isSubmit ? "submit" : "draft");
    try {
      const isGpBelowThreshold = summary.profitMargin < minGpPercentForAutoSend;
      let finalCustomerId = selectedCustomerId;
      let finalCustomerName = getCustomerName(selectedCustomer);
      let newCustomer: { name: string; address: string; taxId: string } | null = null;

      if (!finalCustomerId && createdCustomer.current && createdCustomer.current.name === customerSearchTerm.trim()) {
        finalCustomerId = createdCustomer.current.id;
        finalCustomerName = createdCustomer.current.name;
      }
      if (!finalCustomerId && customerSearchTerm.trim()) {
        // ลูกค้าใหม่: เซิร์ฟเวอร์สร้างให้ในการบันทึกครั้งเดียวกัน
        newCustomer = {
          name: customerSearchTerm.trim(),
          address: formatAddress({ line1: addrLine1, line2: addrLine2, subDistrict, district, province, postalCode }),
          taxId: customerTaxId,
        };
        finalCustomerName = customerSearchTerm.trim();
      }

      const fullAddressStr = formatAddress({ line1: addrLine1, line2: addrLine2, subDistrict, district, province, postalCode });

      const headerPayload = {
        docDate,
        validUntil,
        paymentTerms,
        referenceNo,
        customerPoNo: referenceNo,
        useStamp,
        useSignature,
        customerId: finalCustomerId,
        customerName: finalCustomerName,
        customerTaxId: customerTaxId,
        customerAddress: fullAddressStr,
        addrLine1,
        addrLine2,
        subDistrict,
        district,
        province,
        postalCode,
        salesPersonId: selectedSalespersonId || user?.uid || "",
        salespersonName: users.find(u => u.id === selectedSalespersonId)?.displayName || users.find(u => u.id === selectedSalespersonId)?.name || "",
        currency: "THB",
        exchangeRate: 1,
        taxType,
        whtRate: whtRate,
        subTotal: summary.subTotal,
        docDiscountType,
        docDiscountValue,
        docDiscountAmount: summary.docDiscountAmount,
        discountTotal: summary.docDiscountAmount,
        netTotal: summary.subTotal,
        vatAmount: summary.vatAmount,
        whtAmount: summary.whtAmount,
        grandTotal: summary.grandTotal,
        netPayable: summary.netPayable,
        termsAndConditions,
        remark,
        // Terms & Conditions
        paymentSchedules,
        warrantyTerms,
        scopeOfWork,
        exclusions,
        // V3.0 New Fields
        quotationType,
        projectId,
        customerBranch,
        contactPerson,
        contactPhone,
        contactEmail,
        validDays,
        thaiBahtText: summary.thaiBahtText,
        deliveryAddress,

        // Batch B New Fields
        customerSnapshot: {
          customerId: finalCustomerId,
          name: finalCustomerName,
          taxId: customerTaxId,
          branch: customerBranch,
          address: fullAddressStr,
          addrLine1,
          addrLine2,
          subDistrict,
          district,
          province,
          postalCode,
          contactPerson,
          phone: contactPhone,
          email: contactEmail
        },

        // Extended CRM Fields
        probability,
        expectedCloseDate,
        leadSource,
        projectName,
        incoTerms,
        expectedDeliveryDays,
        internalNotes,
        date: docDate,
      };

      const linesPayload = items.map((item) => ({
        itemType: item.itemType || "PRODUCT",
        productId: item.productId || item.id || "",
        sku: item.sku || "",
        productName: item.name || "",
        description: item.details || item.description || "",
        details: item.details || "",
        discountString: item.discount || "",
        qty: Number(item.qty) || 0,
        uom: item.unit || "ชิ้น",
        costPrice: Number(item.cost ?? item.costPrice) || 0,
        unitPrice: Number(item.price) || 0,
        discountType: item.discountType || "PERCENT",
        discountValue: Number(item.discountValue) || 0,
        whtRate: Number(item.whtRate) || 0,
        glAccountId: item.incomeAccountId || "4111-00",
        isOptional: !!item.isOptional,
        recipe: item.recipe || null,
        priceBase: item.priceBase || "",
        // BOM: ราคาต่อจุดที่ปรับเอง (กรอกระยะใหม่ไม่ทับ) · บรรทัดส่วนต่างการปัดเศษทั้งงาน
        priceManual: !!item.priceManual,
        bomRounding: !!item.bomRounding,
      }));
      const productWritebacks = items
        .filter((item) => item.saveToProductMaster && item.productId)
        .map((item) => ({ productId: item.productId, technicalSpecs: item.details || "", datasheetUrl: item.datasheetUrl || "" }));

      // รหัสคำขอของการสร้างใบนี้ (คงเดิมจนสร้างสำเร็จ) — เน็ตหลุดแล้วกดบันทึกซ้ำ เซิร์ฟเวอร์คืนใบเดิม ไม่สร้างซ้ำ
      if (!createKey.current) createKey.current = crypto.randomUUID();
      // บันทึกผ่านเซิร์ฟเวอร์: ครั้งแรกสร้างใบใหม่ (ออกเลขที่จริง) ครั้งถัดไปบนหน้าเดิมเป็นการแก้ไขใบเดิม
      const send = async (quotationId: string, submit: boolean, preDraft = false) => {
        const endpoint = quotationId ? `/api/quotations/${encodeURIComponent(quotationId)}/save` : "/api/quotations/create";
        const res = await apiFetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            companyId,
            submit,
            requiresApproval: submit && (isGpBelowThreshold || showCreditWarning),
            sendChannel: preDraft ? undefined : sendChannel,
            header: headerPayload,
            lines: linesPayload,
            newCustomer: headerPayload.customerId ? null : newCustomer,
            productWritebacks,
            ...(canSeeCost ? { sellingCosts: sellingCostLines } : {}),
            ...(quotationId ? {} : { requestKey: createKey.current }),
          }),
        });
        const out = await res.json();
        if (!res.ok || !out.success) throw new Error(out.error || "บันทึกไม่สำเร็จ");
        return out;
      };
      // ไฟล์แนบที่เลือกไว้ก่อนบันทึก: อัปโหลดเมื่อมีเลขที่ใบแล้ว และต้องก่อนส่ง (ใบที่ส่งแล้วแนบไฟล์เพิ่มไม่ได้)
      // ไฟล์ที่อัปโหลดสำเร็จออกจากคิว ที่เหลือคงไว้ให้กดบันทึกซ้ำ
      let attachError = "";
      const flushFiles = async (quotationId: string) => {
        if (!pendingFiles.length || !companyId) return;
        let done = 0;
        try { await uploadQuotationAttachments(companyId, quotationId, pendingFiles.slice(), (n) => { done = n; }); }
        catch (e: any) { attachError = e.message; }
        setPendingFiles(pendingFiles.slice(done));
      };
      let quotationId = savedQuotationId;
      if (!quotationId && pendingFiles.length && isSubmit) {
        // ใบใหม่ที่จะส่งทันที: บันทึกเป็นร่างก่อน แนบไฟล์ แล้วจึงส่ง
        const draft = await send("", false, true);
        quotationId = draft.id;
        if (draft.docNo) setQuotationNumber(draft.docNo);
        // ลูกค้าใหม่ถูกสร้างตอนบันทึกร่างแล้ว: ส่งรอบถัดไปใช้รหัสนั้น ไม่สร้างซ้ำ
        if (draft.customerId && !headerPayload.customerId) {
          headerPayload.customerId = draft.customerId;
          headerPayload.customerSnapshot = { ...headerPayload.customerSnapshot, customerId: draft.customerId };
        }
        await flushFiles(quotationId);
        setSavedQuotationId(quotationId);
      } else if (quotationId) await flushFiles(quotationId);
      const saved = await send(quotationId, isSubmit);
      const newCustomerId = String(saved.customerId || headerPayload.customerId || "");
      if (newCustomer && newCustomerId) createdCustomer.current = { id: newCustomerId, name: newCustomer.name };
      if (!quotationId && saved.id) await flushFiles(saved.id);
      if (saved.id || quotationId) setSavedQuotationId(saved.id || quotationId);
      if (saved.docNo) setQuotationNumber(saved.docNo);
      if (saved.status) setStatus(saved.status);
      if (selectedCustomer && !selectedCustomer.docProfile?.locked && (taxType === "EXCLUSIVE" || taxType === "INCLUSIVE") && taxType !== effectiveDocProfile(selectedCustomer).priceDisplay) setLearnPrice(taxType);

      // ส่งอีเมล / LINE: เปิดเอกสารพร้อมแผงส่ง (ส่งจริงจากแผง ไม่แจ้งสำเร็จล่วงหน้า)
      if (sendChannel === 'DOWNLOAD' || sendChannel === 'EMAIL' || sendChannel === 'LINE') {
        setStartShare(sendChannel !== 'DOWNLOAD');
        setShowPreviewModal(true);
      }

      setShowSuccessModal(true);
      if (attachError) showAlert(`บันทึกใบเสนอราคาแล้ว แต่แนบไฟล์ไม่สำเร็จ: ${attachError}\nกดบันทึกอีกครั้งเพื่อแนบไฟล์ที่เหลือ`, "แนบไฟล์ไม่ครบ", "warning");
    } catch (error: any) {
      console.error("Save error:", error);
      showAlert("เกิดข้อผิดพลาดในการบันทึกข้อมูล: " + error.message, "เกิดข้อผิดพลาด", "error");
    } finally {
      setSavingKind("");
    }
  };

  const headerContent = (
    <DocumentPageHeader
      title="สร้างใบเสนอราคาใหม่"
      docNumber={quotationNumber || "รอออกเลข"}
      copyDocNumber={Boolean(quotationNumber)}
      subtitle="ระบุรายละเอียดลูกค้า รายการสินค้า และเงื่อนไขทางการค้าเพื่อออกใบเสนอราคา"
      onBack={() => router.back()}
      stepper={
        <DocumentStepper
          steps={["ร่าง", "รออนุมัติ", "ส่งแล้ว", "ยอมรับแล้ว"]}
          currentStep={status === "PENDING_APPROVAL" ? 1 : status === "SENT" ? 2 : status === "ACCEPTED" ? 3 : 0}
        />
      }
      actions={
        <>
          {/* PDF Preview Button */}
          <PillButton
            variant="glass"
            onClick={() => setShowPreviewModal(true)}
            className="h-8 px-4 text-xs font-bold text-nexus-blue border-nexus-blue/30 hover:bg-nexus-blue/10"
          >
            <FileText size={14} className="mr-1.5" /> ตัวอย่างเอกสาร
          </PillButton>

          {/* Save Draft Button */}
          <PillButton
            variant="glass"
            state={savingKind === "draft" ? "pending" : "idle"}
            disabled={!!savingKind}
            onClick={() => handleSave(false)}
            className="h-8 px-4 text-xs font-bold text-white border-white/20"
          >
            <Save size={14} className="mr-1.5" /> บันทึกร่าง
          </PillButton>

          {/* Send / Approval Button with Channel Options */}
          {summary.profitMargin < minGpPercentForAutoSend || showCreditWarning ? (
            <PillButton
              variant="confirm"
              state={savingKind === "submit" ? "pending" : "idle"}
              disabled={!!savingKind}
              onClick={() => handleSave(true)}
              className="h-8 px-5 text-xs font-bold text-warning border-warning/40 bg-warning/20 hover:bg-warning/30"
            >
              <AlertTriangle size={14} className="mr-1.5" /> {showCreditWarning ? "ส่งขออนุมัติวงเงิน" : `ส่งขออนุมัติ (GP ${summary.profitMargin}% < เกณฑ์ ${minGpPercentForAutoSend}%)`}
            </PillButton>
          ) : (
            <div className="relative">
              <SciFiDropdownPortal
                isOpen={isSendMenuOpen}
                onClose={() => setIsSendMenuOpen(false)}
                trigger={
                  <PillButton
                    variant="primary"
                    state={savingKind === "submit" ? "pending" : "idle"}
                    disabled={!!savingKind}
                    onClick={() => setIsSendMenuOpen(!isSendMenuOpen)}
                    className="h-8 px-5 text-xs font-bold text-nexus-teal border-nexus-teal/40 flex items-center gap-1.5"
                  >
                    <Send size={14} /> บันทึกและส่ง <ChevronDown size={14} />
                  </PillButton>
                }
              >
                <div className="bg-surface-1 border border-white/10 rounded-2xl shadow-2xl p-1.5 min-w-[200px] space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSendMenuOpen(false);
                      handleSave(true, 'EMAIL');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10 rounded-lg flex items-center gap-2"
                  >
                    <Send size={12} className="text-nexus-teal" /> บันทึกแล้วส่งอีเมล
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSendMenuOpen(false);
                      handleSave(true, 'LINE');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10 rounded-lg flex items-center gap-2"
                  >
                    <Share2 size={12} className="text-nexus-blue" /> บันทึกแล้วส่งผ่าน LINE
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSendMenuOpen(false);
                      handleSave(true, 'DOWNLOAD');
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10 rounded-lg flex items-center gap-2"
                  >
                    <FileText size={12} className="text-purple-400" /> พิมพ์ / ดาวน์โหลด PDF
                  </button>
                </div>
              </SciFiDropdownPortal>
            </div>
          )}
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4 w-full">
      {/* แถว 1: ข้อมูลลูกค้า / รายละเอียดการขาย */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Customer Information Card */}
        <FormCard
          title="ข้อมูลลูกค้า"
          icon={<Building2 size={16} className="text-nexus-teal drop-shadow-[0_0_8px_rgba(34,211,238,0.8)]" />}
          accent="teal"
          headerRight={
            selectedCustomer ? (
              <span className="text-[11px] font-mono font-bold text-nexus-teal bg-nexus-teal/10 border border-nexus-teal/30 px-2.5 py-0.5 rounded-full whitespace-nowrap">
                รหัส: {selectedCustomer.customerCode || selectedCustomer.code || selectedCustomer.id}
              </span>
            ) : undefined
          }
          className="relative z-[30]"
        >
          <div className="space-y-3">
            {/* Customer Smart Select (คงช่องค้นหาช่องเดียวตลอดเหมือนตารางสินค้า) */}
            <FormField
              label="ค้นหาและเลือกลูกค้า"
              required
              action={customersLoading ? <span className="text-[11px] text-white/40">กำลังโหลด...</span> : undefined}
              hint={
                selectedCustomer ? (
                  <>
                    รูปแบบเอกสารลูกค้า: {docProfileSummary(selectedCustomer).join(" · ")}{" "}
                    <a href={`/customers/${encodeURIComponent(selectedCustomer.id)}`} target="_blank" rel="noreferrer" className="text-nexus-teal hover:underline">แก้ไข</a>
                    {profileNotice && <span className="block text-warning">{profileNotice}</span>}
                    {learnPrice && (
                      <button type="button" onClick={rememberPrice} className="block text-nexus-teal font-semibold hover:underline">
                        จำ &quot;{learnPrice === "INCLUSIVE" ? "ราคารวม VAT" : "ราคาก่อน VAT"}&quot; เป็นค่าปกติของลูกค้ารายนี้
                      </button>
                    )}
                  </>
                ) : undefined
              }
            >
              <SmartSelect
                value={selectedCustomerId || customerSearchTerm}
                onChange={(val) => {
                  const found = customers.find(c => c.id === val);
                  setSelectedCustomerId(found ? found.id : "");
                  setCustomerSearchTerm(found ? getCustomerName(found) : val);
                }}
                options={customerOptions}
                placeholder="พิมพ์ชื่อลูกค้า เลขผู้เสียภาษี รหัส หรือเบอร์โทรเพื่อค้นหา..."
                allowCustom={true}
                className="w-full"
                inputClassName="text-[15px] font-semibold"
                dropdownClassName="min-w-[440px] max-w-[92vw]"
              />
            </FormField>

            {/* Address Lines & Details (Collapsible single-line with Edit Toggle) */}
            <div className="space-y-3 pt-0.5">
              {selectedCustomer && !isEditingAddress ? (
                <FormField label="ที่อยู่เปิดบิล" required>
                  <div
                    data-compact-controls=""
                    onClick={() => setIsEditingAddress(true)}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-none hover:rounded-2xl bg-transparent border border-transparent border-b-white/[0.08] hover:border-white/25 hover:bg-white/[0.02] cursor-pointer transition-all group/addr"
                    title="คลิกเพื่อแก้ไขที่อยู่เปิดบิล"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2 text-[14px] font-medium text-white/90">
                      <span className="text-nexus-teal shrink-0">📍</span>
                      <span className="min-w-0 break-words line-clamp-2 leading-snug" title={formatAddress({ line1: addrLine1, line2: addrLine2, subDistrict, district, province, postalCode })}>
                        {formatAddress({ line1: addrLine1, line2: addrLine2, subDistrict, district, province, postalCode }) || "ยังไม่ได้ระบุที่อยู่"}
                      </span>
                    </div>
                    <PillButton
                      type="button"
                      variant="ghost"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsEditingAddress(true);
                      }}
                      className="h-8 px-2.5 text-[11px] text-nexus-teal normal-case tracking-normal ml-2 shrink-0 opacity-70 group-hover/addr:opacity-100"
                    >
                      <Edit3 size={12} /> แก้ไขที่อยู่
                    </PillButton>
                  </div>
                </FormField>
              ) : (
                <div data-compact-controls="" className="space-y-2 p-2.5 rounded-2xl bg-black/20 border border-white/10">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-medium text-white/45 pl-2.5 leading-tight">ที่อยู่เปิดบิล <span className="text-danger">*</span></label>
                    {selectedCustomer && (
                      <PillButton
                        type="button"
                        variant="ghost"
                        onClick={() => setIsEditingAddress(false)}
                        className="h-8 px-2.5 text-[11px] text-white/70 normal-case tracking-normal"
                      >
                        ย่อที่อยู่
                      </PillButton>
                    )}
                  </div>
                  <div className="grid grid-cols-12 gap-1.5">
                    <PillInput
                      type="text"
                      value={addrLine1}
                      onChange={(e) => setAddrLine1(e.target.value)}
                      placeholder="บ้านเลขที่ / อาคาร / ชั้น / หมู่บ้าน"
                      className="col-span-12 h-8 text-white"
                    />
                    <PillInput
                      type="text"
                      value={addrLine2}
                      onChange={(e) => setAddrLine2(e.target.value)}
                      placeholder="ซอย / ถนน"
                      className="col-span-6 h-8 text-white"
                    />
                    <PillInput
                      type="text"
                      value={subDistrict}
                      onChange={(e) => setSubDistrict(e.target.value)}
                      placeholder="แขวง / ตำบล"
                      className="col-span-6 h-8 text-white"
                    />
                    <PillInput
                      type="text"
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      placeholder="เขต / อำเภอ"
                      className="col-span-5 h-8 text-white"
                    />
                    <PillInput
                      type="text"
                      value={province}
                      onChange={(e) => setProvince(e.target.value)}
                      placeholder="จังหวัด"
                      className="col-span-4 h-8 text-white"
                    />
                    <PillInput
                      type="text"
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value.replace(/\D/g, '').slice(0, 5))}
                      placeholder="รหัสไปรษณีย์"
                      className="col-span-3 h-8 px-2 font-mono text-center text-white"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-12 gap-2">
                <FormField label="เลขผู้เสียภาษี (13 หลัก)" required className="col-span-7">
                  <PillInput
                    type="text"
                    value={customerTaxId}
                    onChange={(e) => setCustomerTaxId(e.target.value.replace(/\D/g, '').slice(0, 13))}
                    placeholder="เลขประจำตัวผู้เสียภาษี 13 หลัก"
                    data-invalid={customerTaxId.length > 0 && customerTaxId.length < 13 ? "true" : undefined}
                    className="w-full h-8 font-mono text-white"
                  />
                </FormField>
                <FormField label="สาขา" className="col-span-5">
                  <PillInput
                    type="text"
                    value={customerBranch}
                    onChange={(e) => setCustomerBranch(e.target.value)}
                    placeholder="สำนักงานใหญ่ หรือ เลขสาขา"
                    className="w-full h-8 text-white"
                  />
                </FormField>
              </div>

              <FormField label="ข้อมูลผู้ติดต่อ" required>
                <div className="grid grid-cols-12 gap-2">
                  <PillInput
                    type="text"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="ชื่อผู้ติดต่อ"
                    className="col-span-5 h-8 text-white"
                  />
                  <PillInput
                    type="text"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="เบอร์โทรศัพท์"
                    className="col-span-3 h-8 px-2 font-mono text-white"
                  />
                  <PillInput
                    type="text"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="อีเมล"
                    className="col-span-4 h-8 text-white"
                  />
                </div>
              </FormField>
            </div>
          </div>
        </FormCard>

        {/* 2. Extended CRM & Logistics Data */}
        <FormCard title="รายละเอียดการขาย" accent="blue" className="relative z-[25]">
          <div className="grid grid-cols-12 gap-x-2.5 gap-y-3">
            <FormField label="ประเภทงานเสนอราคา" className="col-span-6">
              <PillSelect
                value={quotationType}
                onChange={(e) => setQuotationType(e.target.value)}
                className="h-8 text-white"
                aria-label="ประเภทงานเสนอราคา"
              >
                <option value="SALE">ขายทั่วไป</option>
                <option value="INSTALLATION">ขายพร้อมติดตั้ง</option>
                <option value="MAINTENANCE">สัญญาบำรุงรักษา</option>
                <option value="PROJECT_GOV">งานประมูลราชการ</option>
              </PillSelect>
            </FormField>
            <FormField label="พนักงานขาย" className="col-span-6">
              <SmartSelect
                value={selectedSalespersonId}
                onChange={(val) => setSelectedSalespersonId(val)}
                options={salespersonOptions}
                placeholder={usersLoading ? "กำลังโหลดข้อมูล..." : "เลือกพนักงานขาย..."}
                allowCustom={false}
                className="w-full"
                inputClassName="text-[15px] font-semibold"
              />
            </FormField>
            <FormField label="โอกาสปิด" className="col-span-3">
              <StepperInput
                value={probability}
                onChange={(val) => setProbability(val)}
                min={0}
                max={100}
                suffix="%"
                className="text-white font-semibold"
              />
            </FormField>
            <FormField label="เวลาจัดส่ง" className="col-span-4">
              <StepperInput
                value={expectedDeliveryDays}
                onChange={(val) => setExpectedDeliveryDays(val)}
                min={0}
                suffix="วัน"
                className="text-white font-semibold"
              />
            </FormField>
            <FormField
              label="คาดว่าปิดจบ"
              error={!dateValidation.isValid ? dateValidation.error : undefined}
              className="col-span-5"
            >
              <NexusDatePicker
                value={expectedCloseDate}
                onChange={(e) => setExpectedCloseDate(e.target.value)}
                data-invalid={!dateValidation.isValid ? "true" : undefined}
                className={cn(
                  "w-full h-8 px-2 font-mono text-center",
                  !dateValidation.isValid ? "text-danger" : "text-white"
                )}
              />
            </FormField>
            <FormField label="ชื่อโครงการ" className="col-span-12">
              <ChoiceInput
                historyKey="quotation.projectName"
                value={projectName}
                onChange={(val) => {
                  setProjectName(val);
                  // ชื่อตรงกับโครงการในระบบ = ผูกโครงการนั้น · พิมพ์ชื่อใหม่เอง = ไม่ผูก (ระบบจำชื่อไว้ให้ผู้ใช้นี้เลือกครั้งหน้าเมื่อบันทึกสำเร็จ)
                  const matched = rawProjects.find((p: any) => (p.projectName || p.title || p.name || p.id) === val);
                  setProjectId(matched ? matched.id : "");
                }}
                options={projectOptions.map((o: any) => o.label)}
                placeholder="เลือกโครงการจากระบบ หรือพิมพ์ชื่อใหม่"
                className="w-full"
                inputClassName="text-[15px] font-semibold"
              />
            </FormField>
            <FormField label="เงื่อนไขการส่ง" className="col-span-12 relative">
              <ChoiceInput historyKey="sales.deliveryTerms" value={incoTerms} onChange={setIncoTerms} options={["จัดส่งฟรี", "คิดค่าจัดส่งตามระยะทาง", "จัดส่งผ่านขนส่งเอกชน", "ลูกค้ารับสินค้าเอง", ...DELIVERY_TERMS]} placeholder="เช่น ส่งถึงหน้างานลูกค้า" className="w-full" />
            </FormField>
            <FormField
              label="สถานที่จัดส่ง"
              className="col-span-12"
              action={
                <PillButton
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    const billingAdd = formatAddress({ line1: addrLine1, line2: addrLine2, subDistrict, district, province, postalCode });
                    setDeliveryAddress(billingAdd);
                  }}
                  className="h-8 px-2.5 text-[11px] text-nexus-teal normal-case tracking-normal"
                >
                  📍 ใช้ที่อยู่เปิดบิล
                </PillButton>
              }
            >
              <PillInput
                type="text"
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="ระบุสถานที่จัดส่ง หรือคลิกปุ่มด้านบน"
                className="w-full h-8 text-white"
              />
            </FormField>
          </div>
        </FormCard>

      </div>

      {/* แถว 2: ข้อมูลเอกสาร / ข้อกำหนดและการรับประกัน / เงื่อนไขการชำระเงิน */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch relative z-[20]">
        {/* 3. Document Info */}
        <FormCard
          title="ข้อมูลเอกสาร"
          icon={<Calendar size={16} className="text-nexus-teal drop-shadow-[0_0_8px_rgba(34,211,238,0.8)]" />}
          accent="teal"
        >
          <div className="space-y-3">
            <div className="grid grid-cols-12 gap-2">
              <FormField label="วันที่ออก" required className="col-span-6">
                <NexusDatePicker value={docDate} onChange={(e) => setDocDate(e.target.value)} className="w-full h-8 px-2 text-nexus-teal font-mono text-center" />
              </FormField>
              <FormField label="ใช้งานได้ถึง" className="col-span-6">
                <ReadonlyFieldValue align="center" tone="teal" title={`อีก ${validDays} วัน`}>
                  {validUntil ? new Date(`${validUntil}T00:00:00`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" }) : "-"}
                </ReadonlyFieldValue>
              </FormField>
            </div>

            <div className="grid grid-cols-12 gap-2">
              <FormField label="ยืนราคา" required className="col-span-5">
                <StepperInput
                  value={validDays}
                  onChange={(val) => setValidDays(val || 0)}
                  min={0}
                  suffix="วัน"
                  className="font-semibold text-white"
                />
              </FormField>
              <FormField label="เลขอ้างอิง" className="col-span-7">
                <PillInput
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="เช่น PR-2026-001"
                  className="w-full h-8 text-nexus-teal font-mono"
                />
              </FormField>
            </div>

            <FormField label="เงื่อนไขชำระ">
              <ChoiceInput historyKey="sales.paymentTerms" value={paymentTerms} onChange={setPaymentTerms} options={PAYMENT_TERMS} placeholder="เลือกหรือพิมพ์เงื่อนไขชำระ" className="w-full" />
            </FormField>
            <FormField label="ลายเซ็น · ตราประทับในเอกสาร" className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 min-h-8 pl-2.5" title="ใส่ลายเซ็น/ตราประทับอิเล็กทรอนิกส์ตามที่ตั้งไว้ที่ ตั้งค่า › ลายเซ็น · ตราประทับ — ไม่ติ๊ก = เว้นช่องไว้เซ็น/ประทับด้วยมือ">
                <PillCheckbox label="ใส่ตราประทับ" checked={useStamp} onChange={(e) => setUseStamp(e.target.checked)} className="text-[12px] text-white/80" />
                <PillCheckbox label="ใส่ลายเซ็น" checked={useSignature} onChange={(e) => setUseSignature(e.target.checked)} className="text-[12px] text-white/80" />
              </div>
            </FormField>
          </div>
        </FormCard>
        {/* ข้อกำหนดและการรับประกัน */}
        <QuotationWarrantyTermsCard
          warrantyTerms={warrantyTerms}
          onWarranty={setWarrantyTerms}
          scopeOfWork={scopeOfWork}
          onScope={setScopeOfWork}
          exclusions={exclusions}
          onExclusions={setExclusions}
          items={items}
        />

        {/* เงื่อนไขการชำระเงิน (งวดชำระ) */}
        <QuotationPaymentSchedulesCard
          grandTotal={summary.grandTotal}
          schedules={paymentSchedules}
          onSchedules={setPaymentSchedules}
        />
      </div>

      {/* แถว 3: รายการสินค้า / บริการ */}
      <FormCard
        title="รายการสินค้า / บริการ"
        accent="emerald"
        cleanForm={false}
        headerRight={
          items.length > 0 ? (
            <div className={cn("px-2.5 py-0.5 rounded-full border text-[11px] font-bold uppercase tracking-widest flex items-center gap-1", rainbow.bg, rainbow.border, rainbow.text)}>
              <Info size={12} />
              <span>{rainbow.label} ({summary.profitMargin}%)</span>
            </div>
          ) : undefined
        }
        className="space-y-4 relative z-[15]"
      >
        <DocumentItemsTable
          items={items}
          onChange={setItems}
          taxType={taxType}
          markupVatRate={taxType === "INCLUSIVE_AUTO" ? vatRate : undefined}
          priceVat={taxType === "NON_VAT" ? undefined : { rate: vatRate, included: vatIncludedRate(taxType, vatRate) > 0 }}
          customerId={selectedCustomerId}
          priceDeviationWarningPercent={priceDeviationWarningPercent}
          unitMode="sale"
        />
      </FormCard>

      {/* แถว 4: เงื่อนไขการค้า / หมายเหตุ / หมายเหตุภายใน */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        <FormCard title="เงื่อนไขการค้า" accent="teal">
          <FieldHistory k="quotation.terms" value={termsAndConditions} onPick={setTermsAndConditions}>
            <PillTextarea
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              placeholder="ระบุเงื่อนไขการค้า..."
              className="h-32 text-white resize-none"
            />
          </FieldHistory>
        </FormCard>
        <FormCard
          title="หมายเหตุ"
          accent="blue"
          headerRight={
            <>
              <PillButton type="button" variant="ghost" onClick={() => setRemark(prev => prev + (prev ? "\n" : "") + "- เงื่อนไขการรับประกันสินค้า 1 ปี")} className="h-8 px-2.5 text-[11px] text-white/70 normal-case tracking-normal">รับประกัน</PillButton>
              <PillButton type="button" variant="ghost" onClick={() => setRemark(prev => prev + (prev ? "\n" : "") + "- บัญชีโอนเงิน: ธ.กสิกรไทย สาขาxxx เลขที่ 123-4-56789-0 บจก. เน็กซัส")} className="h-8 px-2.5 text-[11px] text-white/70 normal-case tracking-normal">บัญชีโอนเงิน</PillButton>
            </>
          }
        >
          <FieldHistory k="quotation.remark" value={remark} onPick={setRemark}>
            <PillTextarea
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="หมายเหตุเพิ่มเติมที่ต้องการแสดงบนเอกสาร..."
              className="h-24 text-white resize-none"
            />
          </FieldHistory>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {['#รับประกัน 1 ปี', '#ชำระมัดจำ 50%', '#ส่งมอบภายใน 30 วัน', '#ราคานี้ยืนระยะเวลา 15 วัน'].map(tag => (
              <button
                key={tag}
                type="button"
                onClick={() => setRemark(prev => prev ? `${prev}\n${tag}` : tag)}
                className="px-2.5 py-0.5 rounded-full bg-nexus-teal/10 text-nexus-teal border border-nexus-teal/20 text-[11px] font-bold hover:bg-nexus-teal/20 transition-colors cursor-pointer"
              >
                + {tag}
              </button>
            ))}
          </div>
        </FormCard>
        <FormCard title="หมายเหตุภายใน (ไม่พิมพ์)" accent="warning">
          <FieldHistory k="quotation.internal" value={internalNotes} onPick={setInternalNotes}>
            <PillTextarea
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
              placeholder="ระบุเหตุผลการให้ส่วนลด หรือข้อความสำหรับผู้อนุมัติ (ลูกค้าจะไม่เห็นข้อความนี้)..."
              className="h-32 text-warning/90 resize-none"
            />
          </FieldHistory>
        </FormCard>
      </div>

      {/* ค่าใช้จ่ายการขาย (ภายใน) เฉพาะผู้มีสิทธิ์ดูต้นทุน */}
      {canSeeCost && (
        <SellingCostsCard
          lines={sellingCostLines}
          onChange={setSellingCostLines}
          quote={sellingCostQuote}
          customer={sellingCostCustomer}
          readOnly={!can(roles, "sales:edit")}
        />
      )}

      {/* แถว 5: เอกสารแนบ */}
      <DocumentAttachmentsCard
        ownerId={savedQuotationId || undefined}
        pending={pendingFiles}
        onPending={setPendingFiles}
        readOnly={!!savedQuotationId && !["DRAFT", "PENDING_APPROVAL", "REJECTED"].includes(status)}
      />
    </div>
  );

  const rightSidebar = (
    <div className="space-y-4 h-fit pb-10">
      {/* Credit Limit Guardrail Warning */}
      {showCreditWarning && (
        <GlassCard className="p-4 border-danger/30 rounded-3xl bg-danger/10 shadow-[0_0_30px_rgba(239,68,68,0.15)] space-y-3 w-full">
          <div className="flex items-center gap-2 text-danger">
            <AlertTriangle size={18} />
            <span className="text-[12px] font-semibold uppercase tracking-widest">แจ้งเตือนวงเงินเครดิตเต็ม</span>
          </div>
          <p className="text-[12px] text-white/70 leading-relaxed">
            มูลค่าเอกสารรวมกับยอดค้างชำระปัจจุบัน เกินวงเงินเครดิตที่ตั้งไว้สำหรับลูกค้ารายนี้ (<span className="text-danger font-mono font-bold">{formatCurrency(selectedCustomer?.creditLimit || 0)}</span>) เอกสารฉบับนี้จะถูกส่งไปขออนุมัติพิเศษ (PENDING_APPROVAL) ทันที
          </p>
        </GlassCard>
      )}

      <GlassCard className="nexus-clean-form p-4 border-white/15 rounded-3xl bg-neutral-900/90 shadow-2xl space-y-4 w-full border-t-4 border-t-nexus-teal">
        {/* Live Profit Margin Inspector with Target Line & Role Protection (Patch 11 & 13) */}
        {canSeeCost ? (
          <div className="flex flex-col gap-2 border-b border-white/5 pb-4">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-white/60 uppercase tracking-widest">อัตรากำไร (GP)</span>
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-mono font-bold text-white/70">
                  กำไร ฿{formatCurrency(calculateProfitAmount(summary.subTotal, summary.totalCost))}
                </span>
                <span className={cn("text-[14px] font-mono font-black", rainbow.text)}>
                  {summary.profitMargin}%
                </span>
              </div>
            </div>

            {/* Progress bar with Target marker */}
            <div className="relative w-full h-3 bg-white/10 rounded-full overflow-hidden">
              <div
                className={cn("h-full transition-all duration-500 rounded-full", summary.profitMargin < minGpPercentForAutoSend ? "bg-danger/80" : rainbow.bg)}
                style={{ width: `${Math.min(Math.max(summary.profitMargin, 0), 100)}%` }}
              />
              {/* Target Marker at minGpPercentForAutoSend (default 15%) */}
              <div
                className="absolute top-0 bottom-0 w-[2px] bg-white border-r border-black shadow-[0_0_6px_rgba(255,255,255,0.8)] z-10"
                style={{ left: `${Math.min(Math.max(minGpPercentForAutoSend, 0), 100)}%` }}
                title={`เกณฑ์ขั้นต่ำ ${minGpPercentForAutoSend}%`}
              />
            </div>

            <div className="flex justify-between text-[12px] font-semibold text-white/40 mt-0.5">
              <span>0%</span>
              <span className="text-nexus-teal font-mono text-[12px] font-bold">เป้าหมาย {minGpPercentForAutoSend}%</span>
              <span>100%</span>
            </div>

            {summary.profitMargin < minGpPercentForAutoSend && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-[12px] font-bold mt-1">
                <AlertTriangle size={14} className="shrink-0" />
                <span>GP ต่ำกว่าเกณฑ์ {minGpPercentForAutoSend}% (ต้องส่งขออนุมัติ)</span>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between border-b border-white/5 pb-3">
            <span className="text-[12px] font-semibold text-white/40 uppercase tracking-widest flex items-center gap-1.5">
              <Lock size={12} /> ข้อมูลต้นทุนและกำไร
            </span>
            <span className="text-[12px] text-white/40 font-mono">สงวนสิทธิ์เฉพาะผู้จัดการ</span>
          </div>
        )}

        {/* Tax Selector with Tooltips (Patch 13) */}
        <div className="flex flex-col gap-2 border-b border-white/5 pb-3.5">
          <span className="text-[12px] font-semibold text-white/60">รูปแบบภาษี</span>
          <div className="flex bg-black/40 p-1 rounded-full border border-white/5 w-full gap-0.5">
            <button
              type="button"
              title="ไม่มี VAT: เอกสารไม่คิดภาษีมูลค่าเพิ่ม (0%)"
              onClick={() => handleTaxTypeChange("NON_VAT")}
              className={cn(
                "flex-1 min-h-[34px] px-1.5 py-1 rounded-full flex flex-col items-center justify-center text-[12px] font-bold transition-all leading-tight",
                taxType === "NON_VAT" ? "bg-white/10 text-white shadow-sm" : "text-white/45 hover:text-white/80 hover:bg-white/[0.03]"
              )}
            >
              ไม่มี VAT
            </button>
            <button
              type="button"
              title="แยก VAT: ราคาสินค้ายังไม่รวมภาษี ระบบจะคำนวณ VAT ตามอัตราของบริษัท เพิ่มจากยอดรวม"
              onClick={() => handleTaxTypeChange("EXCLUSIVE")}
              className={cn(
                "flex-1 min-h-[34px] px-1.5 py-1 rounded-full flex flex-col items-center justify-center text-[12px] font-bold transition-all leading-tight",
                taxType === "EXCLUSIVE" ? "bg-nexus-teal/20 text-nexus-teal shadow-sm border border-nexus-teal/30" : "text-white/45 hover:text-white/80 hover:bg-white/[0.03]"
              )}
            >
              แยก VAT
            </button>
            <button
              type="button"
              title="รวม VAT (ปกติ): ราคาสินค้ารวม VAT ตามอัตราของบริษัท แล้ว ระบบจะถอด VAT ออกมาคำนวณแยก"
              onClick={() => handleTaxTypeChange("INCLUSIVE")}
              className={cn(
                "flex-1 min-h-[34px] px-1.5 py-1 rounded-full flex flex-col items-center justify-center text-[12px] font-bold transition-all leading-tight",
                taxType === "INCLUSIVE" ? "bg-nexus-teal/20 text-nexus-teal shadow-sm border border-nexus-teal/30" : "text-white/45 hover:text-white/80 hover:bg-white/[0.03]"
              )}
            >
              <span>รวม VAT</span>
              <span className="text-[11px] font-normal text-white/65 leading-none">(ปกติ)</span>
            </button>
            <button
              type="button"
              title="รวม VAT (บวกเพิ่ม): ราคาสินค้ารวม VAT ตามอัตราของบริษัท โดยคำนวณบวก VAT เพิ่มจากฐานราคาทุน/ขาย"
              onClick={() => handleTaxTypeChange("INCLUSIVE_AUTO")}
              className={cn(
                "flex-1 min-h-[34px] px-1.5 py-1 rounded-full flex flex-col items-center justify-center text-[12px] font-bold transition-all leading-tight",
                taxType === "INCLUSIVE_AUTO" ? "bg-nexus-teal/20 text-nexus-teal shadow-sm border border-nexus-teal/30" : "text-white/45 hover:text-white/80 hover:bg-white/[0.03]"
              )}
            >
              <span>รวม VAT</span>
              <span className="text-[11px] font-normal text-white/65 leading-none">(บวกเพิ่ม)</span>
            </button>
          </div>
        </div>

        {/* WHT Selector */}
        <div className="flex flex-col gap-2 border-b border-white/5 pb-3.5">
          <div data-compact-controls="" className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-white/60">หัก ณ ที่จ่าย</span>
            <PillButton
              type="button"
              variant="ghost"
              onClick={() => {
                setItems(prev => prev.map(item => ({ ...item, whtRate })));
              }}
              className="h-8 px-2.5 text-[11px] text-nexus-teal normal-case tracking-normal"
            >
              ใช้กับทุกบรรทัด
            </PillButton>
          </div>
          <div className="flex bg-black/40 p-1 rounded-full border border-white/5 w-full gap-0.5">
            {[0, 1, 3, 5].map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setWhtRate(rate)}
                className={cn(
                  "flex-1 h-[max(var(--control-h-sm),30px)] rounded-full flex items-center justify-center text-[12px] font-bold transition-all",
                  whtRate === rate ? (rate === 0 ? "bg-white/10 text-white shadow-sm" : "bg-warning/20 text-warning shadow-sm border border-warning/30") : "text-white/45 hover:text-white/80 hover:bg-white/[0.03]"
                )}
              >
                {rate === 0 ? "ไม่มี" : `${rate}%`}
              </button>
            ))}
          </div>
        </div>

        {/* Document Discount Selector (แคปซูลรวม % / ฿ เหมือนตารางสินค้า) */}
        <div className="flex flex-col gap-1 border-b border-white/5 pb-3.5">
          <span className="text-[11px] font-medium text-white/45 pl-2.5 leading-tight">ส่วนลดท้ายบิล/เอกสาร</span>
          <DiscountInput
            type={docDiscountType}
            value={docDiscountValue}
            onTypeChange={setDocDiscountType}
            onValueChange={setDocDiscountValue}
          />
        </div>

        <div className="flex justify-between items-center pt-1">
          <span className="text-sm font-semibold text-white/60">มูลค่ารวมก่อนส่วนลด</span>
          <span className="text-sm text-white font-mono font-bold not-italic text-right">{formatCurrency(summary.subTotal)} บาท</span>
        </div>

        {summary.docDiscountAmount > 0 && (
          <div className="flex justify-between items-center pb-2">
            <span className="text-sm font-semibold text-warning">ส่วนลดเอกสาร</span>
            <span className="text-sm text-warning font-mono font-bold not-italic text-right">-{formatCurrency(summary.docDiscountAmount)} บาท</span>
          </div>
        )}

        {taxType !== 'NON_VAT' && (
          <div className="flex justify-between items-center pb-2">
            <span className="text-sm font-semibold text-white/60">ภาษีมูลค่าเพิ่ม {vatRate}%</span>
            <span className="text-sm text-white font-mono font-bold not-italic text-right">{formatCurrency(summary.vatAmount)} บาท</span>
          </div>
        )}

        <div className="flex justify-between items-center pb-4 border-b border-white/5">
          <span className="text-sm font-semibold text-white/70 uppercase tracking-widest">จำนวนเงินรวมทั้งสิ้น</span>
          <span className="text-lg text-white font-mono font-bold not-italic text-right">{formatCurrency(summary.grandTotal)} บาท</span>
        </div>

        {summary.whtAmount > 0 && (
          <div className="flex justify-between items-center pt-2 pb-4 border-b border-white/5">
            <span className="text-sm font-black text-warning uppercase tracking-widest">หัก ณ ที่จ่าย</span>
            <span className="text-sm text-warning font-mono font-bold not-italic text-right">-{formatCurrency(summary.whtAmount)} บาท</span>
          </div>
        )}

        {/* Net Payable: Reduced Weight when equal to Grand Total (Patch 13) */}
        <div className="flex justify-between items-end pt-4">
          <span className="text-sm font-semibold text-white/70 uppercase tracking-widest">ยอดชำระสุทธิ</span>
          <span className={cn(
            "font-mono tracking-tighter not-italic text-right transition-all",
            summary.whtAmount > 0
              ? "text-3xl font-black text-nexus-teal drop-shadow-[0_0_15px_rgba(34,211,238,0.2)]"
              : "text-2xl font-bold text-white/90"
          )}>
            {formatCurrency(summary.netPayable)} <span className="text-sm font-normal text-white/60">บาท</span>
          </span>
        </div>

        <div className="bg-white/5 rounded-xl p-3 flex justify-center border border-white/5">
          <span className="text-[12px] font-black text-white/60 tracking-widest text-center">{summary.thaiBahtText}</span>
        </div>
      </GlassCard>
    </div>
  );

  return (
    <>
      <NexusPageLayout
        header={headerContent}
        leftContent={leftContent}
        rightSidebar={rightSidebar}
      />
      {/* Live Document PDF Preview Modal (Patch 12) */}
      <DocumentPdfModal
        open={showPreviewModal}
        onClose={() => { setShowPreviewModal(false); setStartShare(false); }}
        model={previewDocumentData}
        shareSource={savedQuotationId ? { type: "quotation", id: savedQuotationId } : undefined}
        startShare={startShare}
        shareEmail={contactEmail}
        title={`ตัวอย่างใบเสนอราคา${quotationNumber ? ` ${quotationNumber}` : ""}`}
      />
      {showSuccessModal && (
        <Modal isOpen={true} onClose={() => { }} title="บันทึกสำเร็จ">
          <div className="p-6 space-y-6 text-center">
            <div className="w-16 h-16 bg-nexus-teal/20 rounded-full flex items-center justify-center mx-auto mb-4">
              <Building2 className="text-nexus-teal" size={32} />
            </div>
            <h3 className="text-xl font-bold text-white">บันทึกใบเสนอราคาสำเร็จ!</h3>
            <p className="text-white/60">คุณต้องการทำสิ่งใดต่อไป?</p>
            <div className="flex flex-col gap-3">
              {can(roles, "projects:edit") && (
                <PillButton onClick={() => router.push(`/projects/new?fromQuotationId=${savedQuotationId}`)} className="w-full h-12 bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 font-bold justify-center">
                  <Building2 size={18} className="mr-2" /> แปลงเป็นโครงการทันที
                </PillButton>
              )}
              <PillButton onClick={() => router.push("/sales/quotations")} className="w-full h-12 bg-white/5 text-white/80 hover:bg-white/10 font-bold justify-center">
                กลับสู่หน้ารายการใบเสนอราคา
              </PillButton>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
