"use client";

import { useToday } from "@/hooks/useToday";
import { useSystemDialog } from "@/context/DialogContext";
import React, { useState, useRef, useMemo, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { ArrowLeft, Save, Send, Building2, Calendar, Plus, Info, AlertTriangle, Search, Trash2, FileText, Mail, MessageSquare, Download, Edit3, ChevronDown, CheckCircle2, Lock, GitBranch, Copy, History, XCircle, FileSpreadsheet, ClipboardCheck } from "lucide-react";
import { DocumentPageHeader, FormCard, FormField, PillButton, PillCheckbox, PillSelect, PillTextarea, cn, NexusDatePicker, GlassCard, Modal, PillInput } from "@/components/ui/Base";
import Link from "next/link";
import { QUOTATION_DOC_DISCOUNT_DEFAULT, docDiscountTypeOf, quotationSummary, type DiscountType } from "@/lib/quotation-calc";
import { DocumentItemsTable } from "@/components/commerce/DocumentItemsTable";
import { DocumentAttachmentsCard } from "@/components/commerce/DocumentAttachmentsCard";
import { SellingCostsCard, type SellingCostHistoryEntry } from "@/components/commerce/SellingCostsCard";
import {
  normalizeSellingCosts,
  sellingCostCustomerOf,
  sellingCostErrors,
  type SellingCostLine,
  type SellingCostStatus,
} from "@/lib/selling-costs";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { useCompanyProjects } from "@/hooks/useCompanyProjects";
import { PAYMENT_TERMS, LEAD_SOURCES, DELIVERY_TERMS } from "@/lib/choices";
import { QuotationPaymentSchedulesCard, QuotationWarrantyTermsCard, type PaymentSchedule } from "@/components/commerce/QuotationTermsCards";
import { PriceAlertBanner } from "@/components/shared/PriceAlertBanner";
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
import { can, canApproveQuotation, canViewCost, quotationApprovalLimit } from "@/lib/permissions";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { DocumentStepper } from "@/components/ui/DocumentStepper";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useCustomers } from "@/hooks/useCustomers";
import { useRealtimeDocument } from "@/hooks/useRealtimeDocument";
import { versionOf } from "@/lib/doc-version";
import { useAuth } from "@/context/AuthContext";
import { convertAmountForTaxType, repriceForTaxType, vatIncludedRate } from "@/lib/vat-markup";
import { customerAddressParts, formatAddress } from "@/lib/address";
import { resolveCompanySettings } from "@/lib/company-settings";
import { SmartSelect, StepperInput } from "@/components/ui/SmartComponents";
import { db } from "@/lib/firebase-client";
import { doc, collection, getDoc, getDocs } from "firebase/firestore";
import { apiFetch } from "@/lib/api-client";
import { partyDocName } from "@/lib/party-identity";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { addDays } from "@/lib/datetime";

export default function QuotationEditPage() {
  const { showAlert, showConfirm, showPrompt } = useSystemDialog();
  const router = useRouter();
  // Next 16: params ของ page เป็น Promise จึงอ่านผ่าน useParams แทน
  const routeParams = useParams();
  const params = { id: decodeURIComponent(String(routeParams.id || "")) };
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

  const [isLoading, setIsLoading] = useState(true);

  // Auto-generated fields
  const [quotationNumber, setQuotationNumber] = useState("");

  // Header State
  const [quotationType, setQuotationType] = useState("SALE");
  const today = useToday();
  // ใช้ตอนโหลดใบเดิม (ไม่ใส่ใน dependency ของตัวโหลด จะได้ไม่โหลดทับเมื่อข้ามวัน)
  const todayRef = useRef(today);
  todayRef.current = today;
  const [docDate, setDocDate] = useState(today);
  const [validUntil, setValidUntil] = useState(() => addDays(today, 30));
  const [paymentTerms, setPaymentTerms] = useState("เครดิต 30 วัน");
  const [referenceNo, setReferenceNo] = useState("");
  // ใส่ลายเซ็น/ตราประทับอิเล็กทรอนิกส์ในใบเสนอราคาฉบับนี้หรือไม่ (ค่าเริ่มต้น = ใส่ตามที่ตั้งไว้)
  const [useStamp, setUseStamp] = useState(true);
  const [useSignature, setUseSignature] = useState(true);

  // Customer State
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const selectedCustomer = useMemo(() => customers.find(c => c.id === selectedCustomerId), [customers, selectedCustomerId]);
  // ชื่อบนเอกสารของหน่วยงาน (หน่วยงานย่อยภายใต้เลขผู้เสียภาษีเดียวกันแยกชื่อกันได้)
  const getCustomerName = (c: any) => partyDocName(c) || c?.customerName || "";

  const [isEditingAddress, setIsEditingAddress] = useState(false);
  // ลูกค้าที่เอกสารมีที่อยู่แบบแยกช่องบันทึกไว้แล้ว
  const savedAddressCustomerRef = useRef("");
  const [showPreviewModal, setShowPreviewModal] = useState(false);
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
      // ที่อยู่ที่บันทึกไว้ในเอกสารมาก่อนทะเบียนลูกค้า จนกว่าจะเปลี่ยนไปเลือกลูกค้ารายอื่น
      if (savedAddressCustomerRef.current !== selectedCustomer.id) {
        savedAddressCustomerRef.current = "";
        const a = customerAddressParts(selectedCustomer);
        if (formatAddress(a)) {
          setAddrLine1(a.line1);
          setAddrLine2(a.line2);
          setSubDistrict(a.subDistrict);
          setDistrict(a.district);
          setProvince(a.province);
          setPostalCode(a.postalCode);
        }
      }
      setCustomerTaxId(selectedCustomer.taxId || selectedCustomer.customerTaxId || "");
      if (selectedCustomer.contactPerson || selectedCustomer.contact) {
        setContactPerson(selectedCustomer.contactPerson || selectedCustomer.contact || "");
      }
      if (selectedCustomer.phone || selectedCustomer.contactPhone) {
        setContactPhone(selectedCustomer.phone || selectedCustomer.contactPhone || "");
      }
      if (selectedCustomer.email || selectedCustomer.contactEmail) {
        setContactEmail(selectedCustomer.email || selectedCustomer.contactEmail || "");
      }
      if (selectedCustomer.branch) {
        setCustomerBranch(selectedCustomer.branch);
      }
    }
  }, [selectedCustomer]);

  // Customer Smart Search State
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [debouncedCustomerSearch, setDebouncedCustomerSearch] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCustomerSearch(customerSearchTerm), 300);
    return () => clearTimeout(timer);
  }, [customerSearchTerm]);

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
      subLabel: u?.role || u?.position || u?.email || undefined,
    }));
  }, [users]);

  // Table State
  const [items, setItems] = useState<any[]>([]);
  // งวดชำระ + ข้อกำหนด (แก้ได้เหมือนหน้าสร้าง)
  const [paymentSchedules, setPaymentSchedules] = useState<PaymentSchedule[]>([]);
  const [warrantyTerms, setWarrantyTerms] = useState("");
  const [scopeOfWork, setScopeOfWork] = useState("");
  const [exclusions, setExclusions] = useState("");

  // Summary State
  const [taxType, setTaxType] = useState<VatTypeV3>("EXCLUSIVE");
  const [termsAndConditions, setTermsAndConditions] = useState("1. กำหนดยืนราคา 30 วันนับจากวันที่เสนอราคา\n2. การรับประกันสินค้าเป็นไปตามเงื่อนไขของบริษัท");
  const [remark, setRemark] = useState("");
  const [whtRate, setWhtRate] = useState<number>(0);
  const [docDiscountType, setDocDiscountType] = useState<DiscountType>(QUOTATION_DOC_DISCOUNT_DEFAULT);
  const [docDiscountValue, setDocDiscountValue] = useState<number>(0);

  // เปลี่ยนรูปแบบภาษี: แปลงราคาและส่วนลดแบบจำนวนเงิน (ทั้งรายบรรทัดและท้ายบิล) ให้ยอดก่อน VAT คงเดิม
  const handleTaxTypeChange = (newType: VatTypeV3) => {
    if (newType === taxType) return;
    setItems(prev => repriceForTaxType(prev, taxType, newType, vatRate));
    if (docDiscountType === "AMOUNT") setDocDiscountValue(convertAmountForTaxType(docDiscountValue, taxType, newType, vatRate));
    setTaxType(newType);
  };

  // Extended CRM & Logistics Data
  const [probability, setProbability] = useState<number>(50);
  const [expectedCloseDate, setExpectedCloseDate] = useState("");
  const [nextFollowUpDate, setNextFollowUpDate] = useState("");
  const [revisionNumber, setRevisionNumber] = useState<number>(1);
  const [parentQuotationId, setParentQuotationId] = useState<string | null>(null);
  const [revisionHistory, setRevisionHistory] = useState<any[]>([]);
  const [customerSnapshot, setCustomerSnapshot] = useState<any>(null);
  const [leadSource, setLeadSource] = useState("");
  const [projectName, setProjectName] = useState("");
  const { data: rawProjects = [] } = useCompanyProjects();
  const projectNameChoices = useMemo(() => rawProjects.map((p: any) => String(p.projectName || p.title || p.name || p.id)), [rawProjects]);
  const [incoTerms, setIncoTerms] = useState("");
  const [expectedDeliveryDays, setExpectedDeliveryDays] = useState<number>(30);
  const [shippingAddress, setShippingAddress] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [selectedSalespersonId, setSelectedSalespersonId] = useState("");

  // Modals & Actions
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [linkedSo, setLinkedSo] = useState<string>("");
  const [notesDirty, setNotesDirty] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [supersededBy, setSupersededBy] = useState<{ id: string; no: string } | null>(null);
  const [revisionChangeSummary, setRevisionChangeSummary] = useState("");
  const [isCreatingRevision, setIsCreatingRevision] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [isApproving, setIsApproving] = useState(false);

  // ค่าใช้จ่ายการขาย (ภายใน): โหลดครั้งเดียวเมื่อเปิดใบเฉพาะผู้มีสิทธิ์ดูต้นทุน
  const [sellingCostLines, setSellingCostLines] = useState<SellingCostLine[]>([]);
  const [sellingCostSavedLines, setSellingCostSavedLines] = useState<SellingCostLine[]>([]);
  const [sellingCostSavedTotal, setSellingCostSavedTotal] = useState<number | null>(null);
  const [sellingCostStatus, setSellingCostStatus] = useState<SellingCostStatus>("NONE");
  const [sellingCostHistory, setSellingCostHistory] = useState<SellingCostHistoryEntry[]>([]);
  const [sellingCostCanApprove, setSellingCostCanApprove] = useState(false);
  const [sellingCostsLoadState, setSellingCostsLoadState] = useState<"loading" | "loaded" | "error">("loading");
  const [sellingCostsLoadError, setSellingCostsLoadError] = useState("");
  const [savingSellingCosts, setSavingSellingCosts] = useState(false);
  const [approvingSellingCosts, setApprovingSellingCosts] = useState(false);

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

  // Handlers for Revision, Duplicate, and Approval Gate
  const handleCreateRevisionSubmit = async () => {
    if (!params.id) return;
    setIsCreatingRevision(true);
    try {
      const res = await apiFetch(`/api/quotations/${params.id}/create-revision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          changeSummary: revisionChangeSummary,
          companyId: companyId || "",
          userUid: user?.uid || ""
        })
      });
      const result = await res.json();
      if (result.success && result.newQuotationId) {
        showAlert(`สร้างฉบับแก้ไข ${result.newDocumentNo} สำเร็จ`);
        setShowRevisionModal(false);
        router.push(`/sales/quotations/${result.newQuotationId}`);
      } else {
        showAlert(`เกิดข้อผิดพลาด: ${result.error || "ไม่สามารถสร้างฉบับแก้ไขได้"}`, "เกิดข้อผิดพลาด", "error");
      }
    } catch (err: any) {
      showAlert(`เกิดข้อผิดพลาดในการเชื่อมต่อ: ${err.message}`, "เกิดข้อผิดพลาด", "error");
    } finally {
      setIsCreatingRevision(false);
    }
  };

  const handleDuplicateSubmit = async () => {
    if (!params.id) return;
    if (!await showConfirm("คุณต้องการคัดลอกใบเสนอราคานี้เป็นใบใหม่หรือไม่?")) return;
    setIsDuplicating(true);
    try {
      const res = await apiFetch(`/api/quotations/${params.id}/duplicate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: companyId || "",
          userUid: user?.uid || ""
        })
      });
      const result = await res.json();
      if (result.success && result.newQuotationId) {
        showAlert(`คัดลอกเอกสารสำเร็จ (${result.newDocumentNo})`);
        router.push(`/sales/quotations/${result.newQuotationId}`);
      } else {
        showAlert(`เกิดข้อผิดพลาด: ${result.error || "ไม่สามารถคัดลอกได้"}`, "เกิดข้อผิดพลาด", "error");
      }
    } catch (err: any) {
      showAlert(`เกิดข้อผิดพลาดในการเชื่อมต่อ: ${err.message}`, "เกิดข้อผิดพลาด", "error");
    } finally {
      setIsDuplicating(false);
    }
  };

  const handleApprovalAction = async (targetStatus: "SENT" | "REJECTED") => {
    if (!companyId || !params.id) return;
    const isApprove = targetStatus === "SENT";
    const actionLabel = isApprove ? "อนุมัติ" : "ไม่อนุมัติ";
    if (!await showConfirm(`คุณต้องการ${actionLabel}ใบเสนอราคา ${quotationNumber} หรือไม่?`)) return;
    const comment = isApprove ? "" : (await showPrompt("เหตุผลที่ตีกลับให้แก้ไข (แสดงให้ผู้ขายเห็น)") || "");

    setIsApproving(true);
    try {
      const res = await apiFetch(`/api/quotations/${encodeURIComponent(params.id)}/approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, decision: isApprove ? "approve" : "reject", comment }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "ทำรายการไม่สำเร็จ");
      setStatus(json.status);
      showAlert(`ทำรายการ${actionLabel}ใบเสนอราคาเรียบร้อยแล้ว`);
    } catch (err: any) {
      console.error("Error approving/rejecting quotation:", err);
      showAlert(`เกิดข้อผิดพลาดในการทำรายการ: ${err.message}`, "เกิดข้อผิดพลาด", "error");
    } finally {
      setIsApproving(false);
    }
  };

  // ใบรูปแบบเก่ามีแต่ชื่อลูกค้า: จับคู่กับลูกค้าในฐานข้อมูลตามชื่อ (ไม่สร้างลูกค้าซ้ำตอนบันทึก)
  useEffect(() => {
    if (selectedCustomerId || !customerSearchTerm || customers.length === 0) return;
    const name = customerSearchTerm.trim();
    const match = customers.find(c => getCustomerName(c).trim() === name);
    if (match) setSelectedCustomerId(match.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customers, customerSearchTerm, selectedCustomerId]);

  // เวอร์ชันตอนเปิด (updatedAt) — เซิร์ฟเวอร์ปฏิเสธถ้ามีคนอื่นบันทึกไปก่อน (C-13)
  const [version, setVersion] = useState(0);

  // Load existing data
  useEffect(() => {
    async function loadQuotation() {
      if (!companyId || !params.id) return;
      try {
        const docRef = doc(db, `companies/${companyId}/quotations`, params.id);
        const docSnap = await getDoc(docRef);

        if (docSnap.exists()) {
          const data = docSnap.data();
          setVersion(versionOf(data.updatedAt));
          // ใบเสนอราคารูปแบบเก่า: เลขที่อยู่ใน quoteId, วันที่ใน date, สถานะตัวพิมพ์เล็ก ("Draft"),
          // ชื่อลูกค้าเก็บใน customerId และรายการอยู่ใน items (ไม่มี subcollection lines)
          const normalizedStatus = String(data.status || "DRAFT").toUpperCase();
          const legacyCustomerName = !data.customerName && data.customerId && /[\s\u0E00-\u0E7F]/.test(String(data.customerId)) ? String(data.customerId) : "";
          setQuotationNumber(data.documentNo || data.quotationNumber || data.quoteId || docSnap.id);
          setQuotationType(data.quotationType || "SALE");
          setDocDate(data.docDate || data.date || todayRef.current);
          setValidUntil(data.validUntil || addDays(todayRef.current, 30));
          setPaymentTerms(data.paymentTerms || "เครดิต 30 วัน");
          setReferenceNo(data.referenceNo || data.customerPoNo || "");
          setUseStamp(data.useStamp !== false);
          setUseSignature(data.useSignature !== false);

          setRevisionNumber(data.revisionNumber || 1);
          setParentQuotationId(data.parentQuotationId || null);
          setRevisionHistory(data.revisionHistory || []);
          setLinkedSo(data.linkedSo || "");
          setSupersededBy(data.supersededBy ? { id: data.supersededBy, no: data.supersededByNo || "" } : null);
          setCustomerSnapshot(data.customerSnapshot || null);
          setNextFollowUpDate(data.nextFollowUpDate || "");

          if (legacyCustomerName) {
            // ผูกกับลูกค้าจริงอัตโนมัติเมื่อโหลดรายชื่อลูกค้าเสร็จ (ดู effect ด้านล่าง)
            setSelectedCustomerId("");
            setCustomerSearchTerm(legacyCustomerName);
          } else if (normalizedStatus !== "DRAFT" && data.customerSnapshot) {
            const snap = data.customerSnapshot;
            // ภาพลูกค้า ณ วันส่ง: หน้าสร้างใหม่เก็บเป็น name/taxId/branch/phone/email · หน้าแก้ไขเก็บเป็น customerName/customerTaxId/...
            setSelectedCustomerId(snap.customerId || data.customerId || "");
            setCustomerSearchTerm(snap.customerName || snap.name || data.customerName || "");
            setCustomerTaxId(snap.customerTaxId || snap.taxId || data.customerTaxId || "");
            setCustomerBranch(snap.customerBranch || snap.branch || data.customerBranch || "สำนักงานใหญ่");
            setContactPerson(snap.contactPerson || data.contactPerson || "");
            setContactPhone(snap.contactPhone || snap.phone || data.contactPhone || "");
            setContactEmail(snap.contactEmail || snap.email || data.contactEmail || "");
            if (snap.subDistrict || snap.district) savedAddressCustomerRef.current = snap.customerId || data.customerId || "";
            setAddrLine1(snap.addrLine1 || "");
            setAddrLine2(snap.addrLine2 || "");
            setSubDistrict(snap.subDistrict || "");
            setDistrict(snap.district || "");
            setProvince(snap.province || "");
            setPostalCode(snap.postalCode || "");
          } else {
            setSelectedCustomerId(data.customerId || "");
            setCustomerSearchTerm(data.customerName || "");
            setCustomerTaxId(data.customerTaxId || data.taxId || "");
            setCustomerBranch(data.customerBranch || "สำนักงานใหญ่");
            setContactPerson(data.contactPerson || "");
            setContactPhone(data.contactPhone || "");
            setContactEmail(data.contactEmail || "");
            // เอกสารเก่าที่ไม่มีตำบล/อำเภอ (แยกช่องผิด) ให้ใช้ที่อยู่จากทะเบียนลูกค้าแทน
            if (data.subDistrict || data.district) savedAddressCustomerRef.current = data.customerId || "";
            if (data.addrLine1) {
              setAddrLine1(data.addrLine1 || "");
              setAddrLine2(data.addrLine2 || "");
              setSubDistrict(data.subDistrict || "");
              setDistrict(data.district || "");
              setProvince(data.province || "");
              setPostalCode(data.postalCode || "");
            } else if (data.customerAddress) {
              setAddrLine1(data.customerAddress);
            }
          }

          const legacyTax = String(data.taxMode || "").toUpperCase();
          setTaxType(data.taxType || (legacyTax === "INCLUSIVE" ? "INCLUSIVE" : legacyTax === "NON_VAT" || legacyTax === "NONE" ? "NON_VAT" : "EXCLUSIVE"));
          setWhtRate(data.whtRate || 0);
          setDocDiscountType(docDiscountTypeOf(data.docDiscountType));
          setDocDiscountValue(data.docDiscountValue || 0);
          setTermsAndConditions(data.termsAndConditions || "");
          setRemark(data.remark || "");
          setProbability(data.probability || 50);
          setExpectedCloseDate(data.expectedCloseDate || "");
          setLeadSource(data.leadSource || "");
          setProjectName(data.projectName || data.subject || "");
          setIncoTerms(data.incoTerms || "");
          setExpectedDeliveryDays(data.expectedDeliveryDays || 30);
          setShippingAddress(data.shippingAddress || data.deliveryAddress || "");
          setInternalNotes(data.internalNotes || "");
          setPaymentSchedules(Array.isArray(data.paymentSchedules) ? data.paymentSchedules.map((p: any, i: number) => ({ id: String(p.id || i + 1), name: String(p.name || ""), percent: Number(p.percent) || 0, amount: Number(p.amount) || 0 })) : []);
          setWarrantyTerms(data.warrantyTerms || "");
          setScopeOfWork(data.scopeOfWork || "");
          setExclusions(data.exclusions || "");
          setStatus(normalizedStatus);
          if (data.salesPersonId) {
             setSelectedSalespersonId(data.salesPersonId);
          }

          // Fetch lines
          const linesRef = collection(db, `companies/${companyId}/quotations/${params.id}/lines`);
          const linesSnap = await getDocs(linesRef);
          const loadedItems = linesSnap.docs.map(d => {
            const lData = d.data();
            return {
              id: d.id,
              sequence: Number(lData.sequence) || 0,
              itemType: lData.itemType || "PRODUCT",
              productId: lData.productId || null,
              sku: lData.sku || "",
              name: lData.productName || "",
              description: lData.description || "",
              // ใบที่สร้างจากหน้าสร้างใหม่รุ่นก่อนเก็บรายละเอียดไว้ใน description
              details: lData.details || lData.technicalSpecs || lData.description || "",
              qty: lData.qty || 1,
              unit: lData.uom || "ชิ้น",
              price: lData.unitPrice || 0,
              cost: lData.costPrice || 0,
              recipe: lData.recipe || null,
              priceBase: lData.priceBase || "",
              priceManual: !!lData.priceManual,
              bomRounding: !!lData.bomRounding,
              discount: lData.discountString || "",
              discountType: lData.discountType || 'PERCENT',
              discountValue: lData.discountValue || 0,
              isOptional: !!lData.isOptional,
              incomeAccountId: lData.glAccountId || "4111-00",
              whtRate: lData.whtRate
            };
          });
          loadedItems.sort((a: any, b: any) => (a.sequence || 0) - (b.sequence || 0));
          if (loadedItems.length === 0 && Array.isArray(data.items)) {
            // รูปแบบเก่า: รายการเก็บในเอกสารหลัก
            loadedItems.push(...data.items.map((it: any, idx: number) => ({
              id: it.id || `legacy-${idx}`,
              sequence: idx + 1,
              itemType: it.itemType || "PRODUCT",
              productId: it.productId || null,
              sku: it.sku || "",
              name: it.name || it.productName || "",
              description: it.description || "",
              details: it.details || "",
              qty: Number(it.qty ?? it.quantity) || 1,
              unit: it.unit || it.uom || "ชิ้น",
              price: Number(it.price ?? it.unitPrice) || 0,
              cost: Number(it.cost ?? it.costPrice) || 0,
              recipe: it.recipe || null,
              priceBase: "",
              priceManual: false,
              bomRounding: false,
              discount: "",
              discountType: 'PERCENT',
              discountValue: 0,
              isOptional: false,
              incomeAccountId: "4111-00",
              whtRate: undefined
            })));
          }
          setItems(loadedItems);
        }
      } catch (err) {
        console.error("Failed to load quotation:", err);
      } finally {
        setIsLoading(false);
      }
    }
    loadQuotation();
  }, [params.id, companyId]);

  const applySellingCostsResponse = (json: any) => {
    const loaded = normalizeSellingCosts(json.lines);
    setSellingCostLines(loaded);
    setSellingCostSavedLines(loaded);
    setSellingCostStatus((json.status || "NONE") as SellingCostStatus);
    setSellingCostSavedTotal(json.summary?.total ?? 0);
    setSellingCostHistory(Array.isArray(json.history) ? json.history : []);
    setSellingCostCanApprove(Boolean(json.canApprove));
    setSellingCostsLoadState("loaded");
    setSellingCostsLoadError("");
  };

  const loadSellingCosts = async () => {
    if (!canSeeCost || !companyId || !params.id) return;
    setSellingCostsLoadState("loading");
    setSellingCostsLoadError("");
    try {
      const res = await apiFetch(
        `/api/quotations/${encodeURIComponent(params.id)}/selling-costs?companyId=${encodeURIComponent(companyId)}`,
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || "โหลดข้อมูลค่าใช้จ่ายการขายไม่สำเร็จ");
      applySellingCostsResponse(json);
    } catch (err: any) {
      setSellingCostsLoadState("error");
      setSellingCostsLoadError(err?.message || "โหลดข้อมูลค่าใช้จ่ายการขายไม่สำเร็จ");
    }
  };

  useEffect(() => {
    if (!canSeeCost || !companyId || !params.id) return;
    let cancelled = false;
    setSellingCostsLoadState("loading");
    setSellingCostsLoadError("");
    (async () => {
      try {
        const res = await apiFetch(
          `/api/quotations/${encodeURIComponent(params.id)}/selling-costs?companyId=${encodeURIComponent(companyId)}`,
        );
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !json.success) throw new Error(json.error || "โหลดข้อมูลค่าใช้จ่ายการขายไม่สำเร็จ");
        applySellingCostsResponse(json);
      } catch (err: any) {
        if (cancelled) return;
        setSellingCostsLoadState("error");
        setSellingCostsLoadError(err?.message || "โหลดข้อมูลค่าใช้จ่ายการขายไม่สำเร็จ");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id, companyId, canSeeCost]);

  // Calculation Engine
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
        customerSnapshot,
      }),
    [selectedCustomerId, selectedCustomer, customerSearchTerm, customerTaxId, contactPerson, customerSnapshot],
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

  // PDF Document Preview Data (Patch 12)
  const previewDocumentData = useMemo(() => {
    // ตัวอย่างเอกสารจากข้อมูลที่กำลังแก้ไข (ใช้เทมเพลตมาตรฐานเดียวกับ PDF ที่บันทึกแล้ว) — ไม่เติมข้อมูลบริษัท/ลูกค้าปลอม
    const company = companyDocs.find((c: any) => c.id === effectiveCompanyId || c.companyId === effectiveCompanyId);
    const branchText = String(customerBranch || "");
    return quotationModel({
      number: quotationNumber || "", date: docDate, validUntil, status: status,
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
  }, [quotationNumber, docDate, validUntil, companyDocs, effectiveCompanyId, selectedCustomer, customerSearchTerm, customerBranch, customerTaxId, addrLine1, addrLine2, subDistrict, district, province, postalCode, contactPerson, contactPhone, contactEmail, items, summary, taxType, paymentTerms, expectedDeliveryDays, termsAndConditions, remark, projectName, scopeOfWork, exclusions, warrantyTerms, status, useStamp, useSignature]);

  // แก้ไขบนใบเดิมได้เฉพาะก่อนส่งลูกค้า (ร่าง / รออนุมัติ / ตีกลับ)
  // ส่งลูกค้าแล้ว = ล็อก ต้องออกฉบับแก้ไข (Revision), ได้งาน/ถูกแทนที่ = อ่านอย่างเดียว
  const isLocked = !["DRAFT", "PENDING_APPROVAL", "REJECTED"].includes(status);
  const isSellingCostReadOnly = ["SUPERSEDED", "VOID", "CANCELLED"].includes(status) || !can(roles, "sales:edit");
  const canRevise = ["SENT", "ACCEPTED"].includes(status) && !linkedSo;
  // ได้งาน: แปลงใบที่ส่งลูกค้าแล้วเป็นใบสั่งขาย (รายการ ส่วนลด หัก ณ ที่จ่าย เลข PO ผู้ติดต่อ ส่งต่อทั้งหมด)
  const canConvert = status === "SENT" && !linkedSo && can(roles, "sales:edit");
  const [converting, setConverting] = useState(false);
  const convertToSo = async () => {
    if (!(await showConfirm("ลูกค้าตอบรับใบเสนอราคานี้แล้ว? — ระบบจะสร้างใบสั่งขายจากรายการในใบนี้ จองสต็อกสินค้า และเปลี่ยนสถานะเป็น \"ได้งาน\" (แก้ใบเสนอราคาไม่ได้อีก)"))) return;
    setConverting(true);
    try {
      const res = await apiFetch("/api/sales/convert-so", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, quoteId: params.id }) });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "แปลงเป็นใบสั่งขายไม่สำเร็จ");
      if (d.shortages?.length) await showAlert(`สร้างใบสั่งขาย ${d.soId} แล้ว แต่ยังไม่จองสต็อก เพราะสินค้าไม่พอ: ${d.shortages.join(", ")}`, "สต็อกไม่พอ", "warning");
      router.push(`/sales/orders/${encodeURIComponent(d.soId)}`);
    } catch (err: any) {
      await showAlert(err.message, "แปลงไม่สำเร็จ", "error");
    } finally {
      setConverting(false);
    }
  };

  const saveInternalNotes = async () => {
    if (!companyId || !params.id) return;
    setSavingNotes(true);
    try {
      const res = await apiFetch(`/api/quotations/${encodeURIComponent(params.id)}/internal-notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, internalNotes }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "บันทึกไม่สำเร็จ");
      setNotesDirty(false);
    } catch (err: any) {
      showAlert(err.message);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSaveSellingCosts = async () => {
    if (!canSeeCost || !companyId || !params.id || sellingCostsLoadState !== "loaded") return;
    const firstErr = Object.values(sellingCostErrors(sellingCostLines, sellingCostCustomer))[0];
    if (firstErr) {
      showAlert(`ค่าใช้จ่ายการขาย: ${firstErr}`, "ข้อมูลไม่ครบ", "warning");
      return;
    }
    setSavingSellingCosts(true);
    try {
      const res = await apiFetch(`/api/quotations/${encodeURIComponent(params.id)}/selling-costs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, action: "save", lines: sellingCostLines }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || "บันทึกค่าใช้จ่ายการขายไม่สำเร็จ");
      applySellingCostsResponse(json);
      showAlert("บันทึกค่าใช้จ่ายการขายสำเร็จ");
    } catch (err: any) {
      showAlert(err?.message || "บันทึกค่าใช้จ่ายการขายไม่สำเร็จ", "เกิดข้อผิดพลาด", "error");
    } finally {
      setSavingSellingCosts(false);
    }
  };

  const handleApproveSellingCosts = async (expectedTotal: number) => {
    if (!canSeeCost || !companyId || !params.id || sellingCostsLoadState !== "loaded") return;
    setApprovingSellingCosts(true);
    try {
      const res = await apiFetch(`/api/quotations/${encodeURIComponent(params.id)}/selling-costs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, action: "approve", expectedTotal }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || "อนุมัติค่าใช้จ่ายการขายไม่สำเร็จ");
      applySellingCostsResponse(json);
      showAlert("อนุมัติค่าใช้จ่ายการขายเรียบร้อยแล้ว");
    } catch (err: any) {
      showAlert(err?.message || "อนุมัติค่าใช้จ่ายการขายไม่สำเร็จ", "อนุมัติไม่สำเร็จ", "error");
    } finally {
      setApprovingSellingCosts(false);
    }
  };

  // Handle Save with Multi-channel Audit Trail (Patch 11 & 12)
  const handleSave = async (isSubmit: boolean = false, sendChannel?: 'EMAIL' | 'LINE' | 'DOWNLOAD' | 'SYSTEM') => {
    if (isLocked) {
      showAlert(canRevise ? "ใบเสนอราคานี้ส่งลูกค้าแล้ว แก้ไขได้โดยสร้างฉบับแก้ไข" : "ใบเสนอราคานี้แก้ไขไม่ได้แล้ว");
      return;
    }
    const totalPaymentPercent = paymentSchedules.reduce((sum, p) => sum + (Number(p.percent) || 0), 0);
    if (paymentSchedules.length > 0 && Math.abs(totalPaymentPercent - 100) > 0.01) {
      showAlert("ผลรวมสัดส่วนงวดชำระต้องเท่ากับ 100%", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!selectedCustomerId && !customerSearchTerm.trim()) {
      showAlert("กรุณาระบุชื่อลูกค้า", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!customerTaxId || !/^\d{13}$/.test(customerTaxId.trim())) {
      showAlert("กรุณาระบุเลขประจำตัวผู้เสียภาษีให้ถูกต้องครบ 13 หลัก", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    if (!companyId) {
      showAlert("ไม่พบรหัสบริษัท กรุณาเข้าสู่ระบบใหม่", "ข้อมูลไม่ครบ", "warning");
      return;
    }
    // ห้ามส่งคีย์ sellingCosts ถ้ายังโหลดไม่เสร็จหรือโหลดไม่สำเร็จ (ส่ง [] = ลบรายการเดิม)
    const canSendSellingCosts = canSeeCost && sellingCostsLoadState === "loaded";
    if (canSendSellingCosts && sellingCostLines.length > 0) {
      const firstSellingErr = Object.values(sellingCostErrors(sellingCostLines, sellingCostCustomer))[0];
      if (firstSellingErr) {
        showAlert(`ค่าใช้จ่ายการขาย: ${firstSellingErr}`, "ข้อมูลไม่ครบ", "warning");
        return;
      }
    }

    try {
      const isGpBelowThreshold = summary.profitMargin < minGpPercentForAutoSend;
      let finalCustomerId = selectedCustomerId;
      let finalCustomerName = getCustomerName(selectedCustomer);
      let newCustomer: { name: string; address: string; taxId: string } | null = null;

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
      const customerSnapshotPayload = customerSnapshot || {
        customerId: finalCustomerId,
        customerName: finalCustomerName,
        customerTaxId: customerTaxId,
        customerBranch,
        contactPerson,
        contactPhone,
        contactEmail,
        addrLine1,
        addrLine2,
        subDistrict,
        district,
        province,
        postalCode,
        fullAddress: fullAddressStr,
        updatedAt: new Date().toISOString()
      };


      const headerPayload = {
        companyId,
        isDeleted: false,
        documentNo: quotationNumber,
        quotationNumber,
        quotationType,
        revisionNumber: revisionNumber || 1,
        parentQuotationId: parentQuotationId || null,
        revisionHistory: revisionHistory || [],
        customerSnapshot: customerSnapshotPayload,
        nextFollowUpDate: nextFollowUpDate || "",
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
        customerBranch,
        contactPerson,
        contactPhone,
        contactEmail,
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
        probability,
        expectedCloseDate,
        leadSource,
        projectName,
        incoTerms,
        expectedDeliveryDays,
        shippingAddress,
        internalNotes,
        paymentSchedules,
        warrantyTerms,
        scopeOfWork,
        exclusions,
      };

      const linesPayload = items.map((item) => ({
        itemType: item.itemType || "PRODUCT",
        // item.id = รหัสแถว (ไม่ใช่รหัสสินค้า)
        productId: item.productId || "",
        sku: item.sku || "",
        productName: item.name || "",
        description: item.description || "",
        details: item.details || "",
        qty: Number(item.qty) || 0,
        uom: item.unit || "ชิ้น",
        costPrice: Number(item.cost) || 0,
        unitPrice: Number(item.price) || 0,
        discountString: item.discount || "",
        discountType: item.discountType || "PERCENT",
        discountValue: Number(item.discountValue) || 0,
        whtRate: Number(item.whtRate) || 0,
        glAccountId: item.incomeAccountId || "4111-00",
        isOptional: !!item.isOptional,
        recipe: item.recipe || null,
        priceBase: item.priceBase || "",
        priceManual: !!item.priceManual,
        bomRounding: !!item.bomRounding,
      }));
      const productWritebacks = items
        .filter((item) => item.saveToProductMaster && item.productId)
        .map((item) => ({ productId: item.productId, technicalSpecs: item.details || "", datasheetUrl: item.datasheetUrl || "" }));

      // บันทึกผ่านเซิร์ฟเวอร์: ตรวจสถานะ (ส่งลูกค้าแล้วแก้ไม่ได้) และเกณฑ์ GP ซ้ำอีกครั้ง
      const res = await apiFetch(`/api/quotations/${encodeURIComponent(params.id)}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          submit: isSubmit,
          requiresApproval: isSubmit && (isGpBelowThreshold || showCreditWarning),
          sendChannel,
          header: headerPayload,
          lines: linesPayload,
          newCustomer,
          productWritebacks,
          ...(canSendSellingCosts ? { sellingCosts: sellingCostLines } : {}),
          expectedVersion: version,
        }),
      });
      const saved = await res.json();
      if (!res.ok || !saved.success) throw new Error(saved.error || "บันทึกไม่สำเร็จ");
      if (saved.version) setVersion(saved.version);
      setStatus(saved.status);
      if (saved.customerId && !selectedCustomerId) setSelectedCustomerId(saved.customerId);

      if (sendChannel === 'DOWNLOAD') {
        setShowPreviewModal(true);
      }

      showAlert(`บันทึกใบเสนอราคา ${quotationNumber} สำเร็จ\nสถานะ: ${QUOTATION_STATUS_LABELS[saved.status as keyof typeof QUOTATION_STATUS_LABELS] || saved.status}`);

      if (saved.status === "SENT") {
        router.push("/sales?tab=quotations");
      } else if (canSendSellingCosts) {
        await loadSellingCosts();
      }
    } catch (error: any) {
      console.error("Error saving quotation:", error);
      showAlert(error?.message || "เกิดข้อผิดพลาดในการบันทึกข้อมูล", "เกิดข้อผิดพลาด", "error");
    }
  };

  const headerContent = (
    <DocumentPageHeader
      title="ใบเสนอราคา"
      docNumber={quotationNumber || "กำลังโหลด..."}
      copyDocNumber={Boolean(quotationNumber)}
      badges={
        <>
          {revisionNumber > 1 && (
            <span className="px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[12px] font-bold">
              Rev. {revisionNumber}
            </span>
          )}
          {status === "SUPERSEDED" && (
            <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[12px] font-bold border border-rose-500/30">
              ถูกทดแทนด้วยฉบับใหม่
            </span>
          )}
          {status === "PENDING_APPROVAL" && (
            <span className="px-2.5 py-0.5 rounded-full bg-warning/20 text-warning text-[12px] font-bold border border-warning/30">
              รออนุมัติพิเศษ
            </span>
          )}
        </>
      }
      subtitle="จัดการรายละเอียดใบเสนอราคา ประวัติเวอร์ชัน และการขออนุมัติทางการค้า"
      onBack={() => router.back()}
      stepper={
        <DocumentStepper
          steps={["ร่าง", "รออนุมัติ", "ส่งแล้ว", "ยอมรับแล้ว"]}
          currentStep={status === "DRAFT" ? 0 : status === "PENDING_APPROVAL" ? 1 : status === "SENT" ? 2 : 3}
        />
      }
      actions={
        <>
          {/* Live PDF Document Preview Button (Patch 12) */}
          <PillButton
            variant="glass"
            onClick={() => setShowPreviewModal(true)}
            className="h-8 px-4 text-xs font-bold text-nexus-teal border-nexus-teal/40 hover:bg-nexus-teal/10"
          >
            <FileText size={14} className="mr-1.5" /> ตัวอย่างเอกสาร
          </PillButton>

          {/* Manager/Admin Approval Gate Buttons */}
          {status === "PENDING_APPROVAL" && (can(roles, "sales:approve") || can(roles, "sales:quote_approve")) && (
            <div className="flex items-center gap-2 border-r border-white/10 pr-2 mr-1">
              {canApproveQuotation(roles, summary.grandTotal) ? (
                <PillButton variant="confirm" onClick={() => handleApprovalAction("SENT")} disabled={isApproving} className="h-8 px-4 text-xs font-bold text-emerald-400 border-emerald-500/40">
                  <CheckCircle2 size={14} className="mr-1.5" /> อนุมัติเอกสาร
                </PillButton>
              ) : (
                <span className="text-[12px] text-warning" title="ต้องให้ผู้บริหารอนุมัติ">เกินวงเงินอนุมัติของคุณ ({quotationApprovalLimit(roles).toLocaleString("th-TH")} บาท)</span>
              )}
              <PillButton variant="glass" onClick={() => handleApprovalAction("REJECTED")} disabled={isApproving} className="h-8 px-4 text-xs font-bold text-rose-400 border-rose-500/40 hover:bg-rose-500/10">
                <XCircle size={14} className="mr-1.5" /> ปฏิเสธ (ส่งกลับแก้ไข)
              </PillButton>
            </div>
          )}

          {canConvert && (
            <PillButton variant="save" onClick={convertToSo} disabled={converting} className="h-8 px-4 text-xs font-bold" title="ลูกค้าตอบรับแล้ว — สร้างใบสั่งขายจากใบเสนอราคานี้">
              <ClipboardCheck size={14} className="mr-1.5" /> {converting ? "กำลังแปลง…" : "แปลงเป็นใบสั่งขาย"}
            </PillButton>
          )}

          {/* Revision Trigger */}
          {canRevise && (
            <PillButton
              variant="glass"
              onClick={() => { setRevisionChangeSummary(""); setShowRevisionModal(true); }}
              className="h-8 px-4 text-xs font-bold text-purple-300 border-purple-500/30 hover:bg-purple-500/10"
              title="สร้างฉบับแก้ไข เพื่อปรับราคาหรือข้อเสนอโดยยังคงรักษาประวัติฉบับเดิมไว้"
            >
              <FileSpreadsheet size={14} className="mr-1.5" /> สร้างฉบับแก้ไข
            </PillButton>
          )}

          <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/50" onClick={() => router.back()}>
            ยกเลิก
          </PillButton>
          {!isLocked && (
            <>
              <PillButton variant="glass" className="h-8 px-4 text-xs font-bold text-white/80" onClick={() => handleSave(false)}>
                <Save size={14} className="mr-1.5" /> บันทึกฉบับร่าง
              </PillButton>
              <PillButton variant="confirm" className="h-8 px-5 font-bold text-xs" onClick={() => handleSave(true)}>
                <CheckCircle2 size={14} className="mr-1.5" /> ปรับปรุงใบเสนอราคา
              </PillButton>
            </>
          )}
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4 pr-2 pb-10">
      {/* ต้นทุนสินค้าเปลี่ยนหลังสร้างใบ (รับสินค้าล็อตใหม่ราคาต่างเกิน 5%) — ปรับต้นทุนแล้วโหลดใบใหม่ (กันบันทึกทับด้วยต้นทุนเดิม) */}
      {companyId && params.id && <PriceAlertBanner companyId={companyId} docType="quotation" docId={String(params.id)} onApplied={() => window.location.reload()} />}
      {isLocked && status !== "" && (
        <div className={cn("p-3 rounded-2xl text-[12px] border flex flex-wrap items-center justify-between gap-3",
          status === "SUPERSEDED" ? "bg-white/[0.04] border-white/15 text-white/70" : "bg-purple-500/10 border-purple-500/25 text-purple-200")}>
          <span>
            {status === "SUPERSEDED"
              ? <>ฉบับนี้ถูกแทนที่แล้ว (อ่านอย่างเดียว){supersededBy && <> · ฉบับล่าสุด <Link href={`/sales/quotations/${encodeURIComponent(supersededBy.id)}`} className="underline font-mono">{supersededBy.no || "เปิด"}</Link></>}</>
              : linkedSo
                ? <>ได้งานแล้ว (แปลงเป็นใบสั่งขาย <Link href={`/sales/orders/${encodeURIComponent(linkedSo)}`} className="underline font-mono">{linkedSo}</Link>) อ่านอย่างเดียว · การเปลี่ยนแปลงให้ทำที่ใบสั่งขายหรือใบลดหนี้/เพิ่มหนี้</>
                : canRevise
                  ? <>ส่งลูกค้าแล้ว ข้อมูลถูกล็อกเพื่อให้ตรงกับเอกสารที่ลูกค้าได้รับ · ต้องการเปลี่ยนราคา รายการ หรือเงื่อนไข ให้สร้างฉบับแก้ไข</>
                  : <>เอกสารนี้แก้ไขไม่ได้แล้ว (อ่านอย่างเดียว)</>}
          </span>
          {canRevise && (
            <PillButton variant="glass" onClick={() => { setRevisionChangeSummary(""); setShowRevisionModal(true); }} className="h-8 px-4 text-xs font-bold text-purple-300 border-purple-500/30 hover:bg-purple-500/10">
              <FileSpreadsheet size={14} className="mr-1.5" /> สร้างฉบับแก้ไข
            </PillButton>
          )}
        </div>
      )}
      <fieldset disabled={isLocked} className="m-0 p-0 border-0 min-w-0 space-y-4">

      {/* แถว 1: ข้อมูลลูกค้า / รายละเอียดการขาย */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* 1. Customer Info */}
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
            <FormField
              label="ชื่อลูกค้า / นิติบุคคล"
              required
              action={customersLoading ? <span className="text-[11px] text-white/40">กำลังโหลด...</span> : undefined}
            >
              <SmartSelect
                options={customerOptions}
                value={selectedCustomerId || customerSearchTerm}
                onChange={(val) => {
                  const found = customers.find(c => c.id === val);
                  if (found) {
                    setSelectedCustomerId(found.id);
                    setCustomerSearchTerm(getCustomerName(found));
                  } else {
                    setSelectedCustomerId("");
                    setCustomerSearchTerm(val);
                  }
                }}
                placeholder={customersLoading ? "กำลังโหลดข้อมูลลูกค้า..." : "ค้นหาหรือพิมพ์เลือกชื่อลูกค้าจากฐานข้อมูล..."}
                allowCustom={true}
                searchable={true}
                disabled={isLocked}
                className="w-full"
                inputClassName="text-[15px] font-semibold"
                dropdownClassName="min-w-[440px] max-w-[92vw]"
              />
            </FormField>

            {/* Collapsible Customer Address Section (Patch 13) */}
            <div className="space-y-3 pt-0.5">
              {!isEditingAddress ? (
                <FormField label="ที่อยู่ออกใบกำกับภาษี / เปิดบิล">
                  <div
                    data-compact-controls=""
                    onClick={() => { if (!isLocked) setIsEditingAddress(true); }}
                    className={cn(
                      "flex items-center justify-between px-2.5 py-1.5 rounded-none bg-transparent border border-transparent border-b-white/[0.08] transition-all group/addr",
                      !isLocked && "hover:rounded-2xl hover:border-white/25 hover:bg-white/[0.02] cursor-pointer"
                    )}
                    title={isLocked ? undefined : "คลิกเพื่อแก้ไขที่อยู่แบบละเอียด"}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2 text-[14px] font-medium text-white/90">
                      <span className="text-nexus-teal shrink-0">📍</span>
                      <span className="min-w-0 break-words line-clamp-2 leading-snug">
                        {formatAddress({ line1: addrLine1, line2: addrLine2, subDistrict, district, province, postalCode }) || "ยังไม่ได้ระบุที่อยู่"}
                      </span>
                    </div>
                    {!isLocked && (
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
                    )}
                  </div>
                </FormField>
              ) : (
                <div data-compact-controls="" className="space-y-2 p-2.5 rounded-2xl bg-black/20 border border-white/10">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-medium text-white/45 pl-2.5 leading-tight">ที่อยู่ออกใบกำกับภาษี / เปิดบิล</label>
                    <PillButton
                      type="button"
                      variant="ghost"
                      onClick={() => setIsEditingAddress(false)}
                      className="h-8 px-2.5 text-[11px] text-white/70 normal-case tracking-normal"
                    >
                      ย่อที่อยู่
                    </PillButton>
                  </div>
                  <div className="grid grid-cols-12 gap-1.5">
                    <PillInput
                      type="text"
                      value={addrLine1}
                      onChange={(e) => setAddrLine1(e.target.value)}
                      placeholder="บ้านเลขที่ / อาคาร / ชั้น"
                      className="col-span-12 h-8 text-white"
                    />
                    <PillInput
                      type="text"
                      value={addrLine2}
                      onChange={(e) => setAddrLine2(e.target.value)}
                      placeholder="ถนน / ซอย"
                      className="col-span-6 h-8 text-white"
                    />
                    <PillInput
                      type="text"
                      value={subDistrict}
                      onChange={(e) => setSubDistrict(e.target.value)}
                      placeholder="ตำบล / แขวง"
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

              <FormField label="ข้อมูลผู้ติดต่อ">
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
                disabled={isLocked}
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
                disabled={isLocked}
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
                disabled={isLocked}
                className="text-white font-semibold"
              />
            </FormField>
            <FormField label="เวลาจัดส่ง" className="col-span-4">
              <StepperInput
                value={expectedDeliveryDays}
                onChange={(val) => setExpectedDeliveryDays(val)}
                min={0}
                suffix="วัน"
                disabled={isLocked}
                className="text-white font-semibold"
              />
            </FormField>
            <FormField label="คาดว่าปิดจบ" className="col-span-5">
              <NexusDatePicker
                value={expectedCloseDate}
                onChange={(e) => setExpectedCloseDate(e.target.value)}
                disabled={isLocked}
                className="w-full h-8 px-2 font-mono text-center text-white"
              />
            </FormField>
            <FormField label="ชื่อโครงการ" className="col-span-12">
              <ChoiceInput
                historyKey="quotation.projectName"
                value={projectName}
                onChange={setProjectName}
                options={projectNameChoices}
                placeholder="เลือกโครงการจากระบบ หรือพิมพ์ชื่อใหม่"
                disabled={isLocked}
                className="w-full"
                inputClassName="text-[15px] font-semibold"
              />
            </FormField>
            <FormField label="แหล่งที่มา" className="col-span-6">
              <ChoiceInput historyKey="sales.leadSource" value={leadSource} onChange={setLeadSource} options={LEAD_SOURCES} placeholder="เช่น ลูกค้าแนะนำ, เว็บไซต์" disabled={isLocked} className="w-full" />
            </FormField>
            <FormField label="เงื่อนไขการส่งมอบ" className="col-span-6">
              <ChoiceInput historyKey="sales.deliveryTerms" value={incoTerms} onChange={setIncoTerms} options={DELIVERY_TERMS} placeholder="เช่น ส่งถึงหน้างานลูกค้า" disabled={isLocked} className="w-full" />
            </FormField>
            <FormField label="สถานที่จัดส่ง" className="col-span-12">
              <PillInput
                type="text"
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="ระบุสถานที่จัดส่ง หรือเว้นว่างเพื่อใช้ที่อยู่ตามบิล"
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
                <NexusDatePicker value={docDate} onChange={(e) => setDocDate(e.target.value)} disabled={isLocked} className="w-full h-8 px-2 text-nexus-teal font-mono text-center" />
              </FormField>
              <FormField label="ยืนราคาถึง" required className="col-span-6">
                <NexusDatePicker value={validUntil} onChange={(e) => setValidUntil(e.target.value)} disabled={isLocked} className="w-full h-8 px-2 text-nexus-teal font-mono text-center" />
              </FormField>
            </div>
            <FormField label="เงื่อนไขชำระ">
              <ChoiceInput historyKey="sales.paymentTerms" value={paymentTerms} onChange={setPaymentTerms} options={PAYMENT_TERMS} placeholder="เลือกหรือพิมพ์เงื่อนไขชำระ" disabled={isLocked} className="w-full" />
            </FormField>
            <FormField label="เลขอ้างอิง">
              <PillInput
                type="text"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="เช่น PR-2026-001"
                className="w-full h-8 text-nexus-teal font-mono"
              />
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
          readOnly={isLocked}
          items={items}
        />

        {/* เงื่อนไขการชำระเงิน (งวดชำระ) */}
        <QuotationPaymentSchedulesCard
          grandTotal={summary.grandTotal}
          schedules={paymentSchedules}
          onSchedules={setPaymentSchedules}
          readOnly={isLocked}
        />
      </div>

      {/* แถว 3: รายการสินค้า / บริการ */}
      <FormCard
        title="รายการสินค้า / บริการ"
        accent="emerald"
        cleanForm={false}
        headerRight={
          items.length > 0 && canSeeCost ? (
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
          isLocked={isLocked}
          taxType={taxType}
          markupVatRate={taxType === "INCLUSIVE_AUTO" ? vatRate : undefined}
          priceVat={taxType === "NON_VAT" ? undefined : { rate: vatRate, included: vatIncludedRate(taxType, vatRate) > 0 }}
          customerId={selectedCustomerId}
          priceDeviationWarningPercent={priceDeviationWarningPercent}
          docRef={quotationNumber}
          unitMode="sale"
        />
      </FormCard>

      {/* แถว 4: เงื่อนไขการค้า / หมายเหตุ / หมายเหตุภายใน */}
      <div className={cn("grid grid-cols-1 gap-4 items-stretch", isLocked ? "md:grid-cols-2" : "md:grid-cols-3")}>
        <FormCard title="เงื่อนไขการค้า" accent="teal">
          <FieldHistory k="quotation.terms" value={termsAndConditions} onPick={isLocked ? () => undefined : setTermsAndConditions}>
            <PillTextarea
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              placeholder="ระบุเงื่อนไขการค้า..."
              className="h-32 text-white resize-none"
            />
          </FieldHistory>
        </FormCard>
        <FormCard title="หมายเหตุ" accent="blue">
          <FieldHistory k="quotation.remark" value={remark} onPick={isLocked ? () => undefined : setRemark}>
            <PillTextarea
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder="หมายเหตุเพิ่มเติมที่ต้องการแสดงบนเอกสาร..."
              className="h-32 text-white resize-none"
            />
          </FieldHistory>
        </FormCard>
        {!isLocked && (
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
        )}
      </div>

      </fieldset>

      {/* ค่าใช้จ่ายการขาย (ภายใน): อยู่นอก fieldset เพื่อให้ใบที่ส่งแล้ว/ได้งานยังแก้และบันทึกแยกได้ · ฉบับที่ถูกแทนที่ดูได้อย่างเดียว */}
      {canSeeCost && (
        <SellingCostsCard
          lines={sellingCostLines}
          onChange={setSellingCostLines}
          quote={sellingCostQuote}
          customer={sellingCostCustomer}
          status={sellingCostStatus}
          history={sellingCostHistory}
          canApprove={sellingCostCanApprove}
          savedLines={sellingCostSavedLines}
          savedTotal={sellingCostSavedTotal}
          loadState={sellingCostsLoadState}
          loadError={sellingCostsLoadError}
          onRetry={loadSellingCosts}
          readOnly={isSellingCostReadOnly}
          standaloneSave={isLocked && !isSellingCostReadOnly}
          onSaveStandalone={handleSaveSellingCosts}
          savingStandalone={savingSellingCosts}
          onApprove={handleApproveSellingCosts}
          approving={approvingSellingCosts}
        />
      )}

      {/* แถว 5: เอกสารแนบ (อยู่นอก fieldset: ใบที่ล็อกแล้วยังเปิดดูไฟล์ได้ · การ์ดปิดการแนบ/ลบเองด้วย readOnly) */}
      <DocumentAttachmentsCard
        ownerId={params.id || undefined}
        readOnly={isLocked}
      />

      {/* ประวัติการแก้ไข */}
      {revisionHistory && revisionHistory.length > 0 && (
        <FormCard
          title="ประวัติการแก้ไข"
          icon={<History size={16} className="text-purple-400" />}
          accent="purple"
          cleanForm={false}
        >
          <div className="space-y-2">
            {revisionHistory.map((rev: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between p-3 rounded-2xl bg-white/[0.03] border border-white/5 text-[12px]">
                <div className="flex items-center gap-3">
                  <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-bold border border-purple-500/30">
                    Rev. {rev.revisionNumber}
                  </span>
                  {rev.quotationId && rev.quotationId !== params.id
                    ? <Link href={`/sales/quotations/${encodeURIComponent(rev.quotationId)}`} className="font-mono text-nexus-teal font-semibold hover:underline">{rev.documentNumber}</Link>
                    : <span className="font-mono text-white font-semibold">{rev.documentNumber}{rev.quotationId === params.id ? " (ฉบับนี้)" : ""}</span>}
                  <span className="text-white/50">{rev.changeSummary || "ไม่มีรายละเอียดบันทึกการแก้ไข"}</span>
                </div>
                <div className="text-right font-mono text-white/70">
                  {formatCurrency(rev.grandTotal)} THB
                </div>
              </div>
            ))}
          </div>
        </FormCard>
      )}

      {/* ใบที่ล็อกแล้ว: หมายเหตุภายในยังแก้ได้ (ลูกค้าไม่เห็น) บันทึกแยกเฉพาะฟิลด์นี้ */}
      {isLocked && (
        <FormCard title="หมายเหตุภายใน (ไม่พิมพ์)" accent="warning">
          <FieldHistory k="quotation.internal" value={internalNotes} onPick={status === "SUPERSEDED" ? () => undefined : setInternalNotes}>
            <PillTextarea
              value={internalNotes}
              onChange={(e) => { setInternalNotes(e.target.value); setNotesDirty(true); }}
              disabled={status === "SUPERSEDED"}
              placeholder="ระบุเหตุผลการให้ส่วนลด หรือข้อความสำหรับผู้อนุมัติ (ลูกค้าจะไม่เห็นข้อความนี้)..."
              className="h-32 text-warning/90 resize-none"
            />
          </FieldHistory>
          {status !== "SUPERSEDED" && (
            <div className="flex items-center justify-end gap-3">
              {notesDirty && <span className="text-[12px] text-warning/70">ยังไม่ได้บันทึก</span>}
              <PillButton variant="glass" onClick={saveInternalNotes} disabled={!notesDirty || savingNotes} className="h-8 px-4 text-xs font-bold text-warning border-warning/30">
                <Save size={14} className="mr-1.5" /> {savingNotes ? "กำลังบันทึก..." : "บันทึกหมายเหตุภายใน"}
              </PillButton>
            </div>
          )}
        </FormCard>
      )}
    </div>
  );

  const rightSidebar = (
    <div className="space-y-4 h-fit pb-10">
      <fieldset disabled={isLocked} className="m-0 p-0 border-0 min-w-0 space-y-4">

      {/* Credit Limit Guardrail Warning */}
      {showCreditWarning && (
        <GlassCard className="p-4 border-danger/30 rounded-3xl bg-danger/10 shadow-[0_0_30px_rgba(239,68,68,0.15)] space-y-3 w-full">
          <div className="flex items-center gap-2 text-danger">
            <AlertTriangle size={18} />
            <span className="text-[12px] font-semibold uppercase tracking-widest">แจ้งเตือนวงเงินเครดิตเต็ม</span>
          </div>
          <p className="text-[12px] text-white/70 leading-relaxed">
            มูลค่าเอกสารรวมกับยอดค้างชำระปัจจุบัน เกินวงเงินเครดิตที่ตั้งไว้สำหรับลูกค้ารายนี้ (<span className="text-danger font-mono font-bold">{formatCurrency(selectedCustomer?.creditLimit || 0)}</span>) เอกสารฉบับนี้จะต้องเข้าสู่กระบวนการขออนุมัติพิเศษ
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
        <div className="flex flex-col gap-3 border-b border-white/5 pb-4">
          <span className="text-[12px] font-semibold text-white/40 uppercase tracking-widest">รูปแบบภาษี</span>
          <div className="flex bg-black/40 p-1 rounded-full border border-white/5 w-full">
            <button
              type="button"
              title="ไม่มี VAT: เอกสารไม่คิดภาษีมูลค่าเพิ่ม (0%)"
              onClick={() => handleTaxTypeChange("NON_VAT")}
              className={cn(
                "flex-1 h-8 rounded-full flex flex-col items-center justify-center text-[12px] font-black uppercase tracking-widest transition-all",
                taxType === "NON_VAT" ? "bg-white/10 text-white shadow-sm" : "text-white/40 hover:text-white/70 hover:bg-white/[0.02]"
              )}
            >
              ไม่มี VAT
            </button>
            <button
              type="button"
              title="แยก VAT: ราคาสินค้ายังไม่รวมภาษี ระบบจะคำนวณ VAT ตามอัตราของบริษัท เพิ่มจากยอดรวม"
              onClick={() => handleTaxTypeChange("EXCLUSIVE")}
              className={cn(
                "flex-1 h-8 rounded-full flex flex-col items-center justify-center text-[12px] font-black uppercase tracking-widest transition-all",
                taxType === "EXCLUSIVE" ? "bg-nexus-teal/20 text-nexus-teal shadow-sm border border-nexus-teal/30" : "text-white/40 hover:text-white/70 hover:bg-white/[0.02]"
              )}
            >
              แยก VAT
            </button>
            <button
              type="button"
              title="รวม VAT (ปกติ): ราคาสินค้ารวม VAT ตามอัตราของบริษัท แล้ว ระบบจะถอด VAT ออกมาคำนวณแยก"
              onClick={() => handleTaxTypeChange("INCLUSIVE")}
              className={cn(
                "flex-1 h-8 rounded-full flex flex-col items-center justify-center gap-[1px] text-[12px] font-black uppercase tracking-widest transition-all leading-none",
                taxType === "INCLUSIVE" ? "bg-nexus-teal/20 text-nexus-teal shadow-sm border border-nexus-teal/30" : "text-white/40 hover:text-white/70 hover:bg-white/[0.02]"
              )}
            >
              <span>รวม VAT</span>
              <span className="text-[12px] font-normal tracking-normal text-white/70 leading-none mt-0.5">(ปกติ)</span>
            </button>
            <button
              type="button"
              title="รวม VAT (บวกเพิ่ม): ราคาสินค้ารวม VAT ตามอัตราของบริษัท โดยคำนวณบวก VAT เพิ่มจากฐานราคาทุน/ขาย"
              onClick={() => handleTaxTypeChange("INCLUSIVE_AUTO")}
              className={cn(
                "flex-1 h-8 rounded-full flex flex-col items-center justify-center gap-[1px] text-[12px] font-black uppercase tracking-widest transition-all leading-none",
                taxType === "INCLUSIVE_AUTO" ? "bg-nexus-teal/20 text-nexus-teal shadow-sm border border-nexus-teal/30" : "text-white/40 hover:text-white/70 hover:bg-white/[0.02]"
              )}
            >
              <span>รวม VAT</span>
              <span className="text-[12px] font-normal tracking-normal text-white/70 leading-none mt-0.5">(บวกเพิ่ม)</span>
            </button>
          </div>
        </div>

        {/* WHT Selector */}
        <div className="flex flex-col gap-3 border-b border-white/5 pb-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-white/40 uppercase tracking-widest">หัก ณ ที่จ่าย</span>
            <button
              type="button"
              onClick={() => {
                setItems(prev => prev.map(item => ({ ...item, whtRate })));
              }}
              className="text-[12px] text-nexus-teal hover:text-white font-bold bg-nexus-teal/10 hover:bg-nexus-teal/20 px-2.5 py-1 rounded-full border border-nexus-teal/30 transition-all cursor-pointer"
            >
              ใช้กับทุกบรรทัด
            </button>
          </div>
          <div className="flex bg-black/40 p-1 rounded-full border border-white/5 w-full">
            {[0, 1, 3, 5].map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setWhtRate(rate)}
                className={cn(
                  "flex-1 h-8 rounded-full flex flex-col items-center justify-center text-[12px] font-black uppercase tracking-widest transition-all",
                  whtRate === rate ? (rate === 0 ? "bg-white/10 text-white shadow-sm" : "bg-warning/20 text-warning shadow-sm border border-warning/30") : "text-white/40 hover:text-white/70 hover:bg-white/[0.02]"
                )}
              >
                {rate === 0 ? "ไม่มี" : `${rate}%`}
              </button>
            ))}
          </div>
        </div>

        {/* Document Discount Selector */}
        <div className="flex flex-col gap-2 border-b border-white/5 pb-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-white/40 uppercase tracking-widest">ส่วนลดท้ายบิล/เอกสาร</span>
            <div className="flex bg-black/40 p-0.5 rounded-full border border-white/5">
              <button
                type="button"
                onClick={() => setDocDiscountType('PERCENT')}
                className={cn("px-2.5 py-0.5 rounded-full text-[12px] font-bold transition-all", docDiscountType === 'PERCENT' ? "bg-nexus-teal/20 text-nexus-teal border border-nexus-teal/30" : "text-white/40")}
              >
                %
              </button>
              <button
                type="button"
                onClick={() => setDocDiscountType('AMOUNT')}
                className={cn("px-2.5 py-0.5 rounded-full text-[12px] font-bold transition-all", docDiscountType === 'AMOUNT' ? "bg-nexus-teal/20 text-nexus-teal border border-nexus-teal/30" : "text-white/40")}
              >
                บาท
              </button>
            </div>
          </div>
          <PillInput
            type="number"
            value={docDiscountValue === 0 ? '' : docDiscountValue}
            onChange={(e) => setDocDiscountValue(Math.max(0, Number(e.target.value) || 0))}
            placeholder="0.00"
            className="w-full h-8 px-4 rounded-full bg-black/40 border border-white/10 text-right font-mono text-[12px] text-nexus-teal font-bold focus:outline-none focus:border-nexus-teal"
          />
        </div>

        <div className="flex justify-between items-center pt-2">
          <span className="text-sm font-semibold text-white/40 uppercase tracking-widest">มูลค่ารวมก่อนส่วนลด</span>
          <span className="text-sm text-white font-mono font-bold not-italic text-right">{formatCurrency(summary.subTotal)} บาท</span>
        </div>

        {summary.docDiscountAmount > 0 && (
          <div className="flex justify-between items-center pb-2">
            <span className="text-sm font-semibold text-warning uppercase tracking-widest">ส่วนลดเอกสาร</span>
            <span className="text-sm text-warning font-mono font-bold not-italic text-right">-{formatCurrency(summary.docDiscountAmount)} บาท</span>
          </div>
        )}

        {taxType !== 'NON_VAT' && (
          <div className="flex justify-between items-center pb-2">
            <span className="text-sm font-semibold text-white/40 uppercase tracking-widest">ภาษีมูลค่าเพิ่ม 7%</span>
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

      </fieldset>
    </div>
  );

  if (isLoading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-surface-0">
        <div className="animate-pulse flex flex-col items-center gap-4">
          <div className="w-8 h-8 border-2 border-nexus-teal border-t-transparent rounded-full animate-spin"></div>
          <p className="text-nexus-teal/50 font-mono text-[12px]">Loading Quotation Data...</p>
        </div>
      </div>
    );
  }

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
        onClose={() => setShowPreviewModal(false)}
        model={previewDocumentData}
        shareSource={params.id ? { type: "quotation", id: params.id } : undefined}
        shareEmail={contactEmail}
        title={`ตัวอย่างใบเสนอราคา${quotationNumber ? ` ${quotationNumber}` : ""}`}
      />

      {showRevisionModal && (
        <Modal isOpen={showRevisionModal} onClose={() => setShowRevisionModal(false)} title="สร้างฉบับแก้ไข">
          <div className="space-y-4 p-2">
            <p className="text-[12px] text-white/70">
              ระบบจะสร้างใบเสนอราคาฉบับแก้ไข (เลขที่ต่อท้าย -R{revisionNumber + 1}) เป็นฉบับร่างให้แก้ไขต่อ และเปลี่ยนฉบับปัจจุบันเป็น &ldquo;ถูกแทนที่&rdquo; (อ่านอย่างเดียว)
            </p>
            <div className="space-y-1">
              <label className="text-[12px] font-semibold text-white/60">สรุปการเปลี่ยนแปลง (บันทึกในประวัติฉบับแก้ไข) *</label>
              <textarea
                value={revisionChangeSummary}
                onChange={(e) => setRevisionChangeSummary(e.target.value)}
                placeholder="เช่น ปรับเปลี่ยนราคาตามข้อตกลงใหม่, เพิ่มรายการสินค้า..."
                className="w-full h-24 bg-black/40 border border-white/10 rounded-xl p-3 text-[12px] text-white focus:outline-none focus:border-nexus-teal resize-none"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <PillButton onClick={() => setShowRevisionModal(false)} className="h-8 px-5 rounded-full bg-white/5 text-white/60 border border-white/10 hover:bg-white/10">
                ยกเลิก
              </PillButton>
              <PillButton onClick={handleCreateRevisionSubmit} disabled={isCreatingRevision || !revisionChangeSummary.trim()} className="h-8 px-5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40 hover:bg-purple-500/30">
                {isCreatingRevision ? "กำลังสร้าง..." : "ยืนยันสร้างฉบับแก้ไข"}
              </PillButton>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
