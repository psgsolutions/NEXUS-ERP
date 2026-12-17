"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { suggestSku } from "@/lib/sku-scheme";
import { 
  Package, 
  ShieldCheck, 
  Truck,
  Plus, 
  MapPin,
  FileText,
  Search,
  ArrowLeft,
  AlertCircle,
  FileSpreadsheet,
  Boxes,
  Sliders,
  DollarSign,
  X,
  CheckCircle2,
  Copy,
  AlertTriangle,
  ChevronDown,
  ImageIcon
} from "lucide-react";
import { 
  PillButton, 
  PillInput, 
  PillSelect,
  PillTabs,
  PillTextarea,
  PillCheckbox,
  FormCard,
  FormField,
  DocumentPageHeader,
  NexusDataField,
  GlassCard,
  cn,
  Modal
} from "@/components/ui/Base";
import { SmartSelect, StepperInput } from "@/components/ui/SmartComponents";
import { useInventory } from "@/hooks/useInventory";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useWarehouses } from "@/hooks/useWarehouses";
import { useSuppliers } from "@/hooks/useCustomers";
import { apiFetch } from "@/lib/api-client";
import { saveToFirestore } from "@/lib/firebaseUtils";
import { Warehouse3D } from "@/components/inventory/Warehouse3D";
import { useSystemDialog } from "@/context/DialogContext";
import { SmartScanner } from "@/components/shared/SmartScanner";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import {
  ProductUnitsEditor,
  draftToConversions,
  draftToUnitPricing,
  findInvalidNumbers,
  findInvalidTiers,
  productToUnitsDraft,
  type ProductUnitsDraft,
} from "@/components/inventory/ProductUnitsCard";
import { SupplierMatrix } from "@/components/inventory/SupplierMatrix";
import { DocumentVaultUploader, DigitalDocumentItem } from "@/components/shared/DocumentVaultUploader";
import { ProductConversion, ProductSupplierInfo } from "@/types/inventory";
import { getRequiredFieldsStatus, checkSkuDuplicate, findBarcodeConflict } from "@/lib/product-validation";
import { useProductSynonyms } from "@/hooks/useProductSynonyms";
import { carryOver, findSimilarProducts, marginOf, productToForm, type MarginLevel } from "@/lib/product-form";
import { useRealtimeDocument } from "@/hooks/useRealtimeDocument";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { formatAmount } from "@/lib/company-settings";
import { linesTotal, lineTotal } from "@/lib/line-amounts";
import {
  productBaseUnit,
  productUnitChain,
  rateOf,
  resolveUnitChain,
  toBaseMovement,
  unitPrice,
  unitPriceTable,
  unitsEnabled,
} from "@/lib/product-units";
import { packsText, packsToBase, wholeUnitFor } from "@/lib/stock-packs";
import {
  DEFAULT_PROJECT_GP_PCT,
  DEFAULT_RETAIL_GP_PCT,
  gpOfPrice,
  mainUnitFromChain,
  priceFromGp,
  productMainUnit,
  saleTiersToBase,
  saleTiersToMain,
  supplierConfigToBase,
  supplierConfigToMain,
} from "@/lib/main-unit-price";
import { makeThumbnail, prepareAttachment } from "@/lib/attachments";
import { SpellHint } from "@/components/shared/SpellHint";

const INITIAL_FORM_DATA = {
  // 1. Identification & Classification
  sku: "",
  productCode: "",
  barcode: "",
  name: "",
  category: "",
  subCategory: "",
  brand: "",
  model: "",
  subModel: "",
  productType: "",
  lifecycleStatus: "",
  
  // 2. Accounting & Financial Dimension
  taxType: "",
  glIncomeAccount: "",
  glCogsAccount: "",
  glInventoryAccount: "",

  // 3. UOM & Packaging Hierarchy
  packageUnit: "",
  baseUnit: "",
  conversionRate: 1,
  conversions: [] as ProductConversion[],

  // 4. Pricing & Costing
  cost: 0,
  price: 0,
  priceProject: 0,
  priceWholesale: 0,
  minimumFloorPrice: 0,

  // 5. Supply Chain & Procurement
  supplierId: "",
  supplierSku: "",
  mpn: "",
  leadTimeDays: null as number | null,
  supplierConfig: [] as ProductSupplierInfo[],
  qty: null as number | null,
  reorderPoint: null as number | null,
  minStock: null as number | null,
  maxStock: null as number | null,
  warehouseId: "",
  rackLocation: "",

  // 6. Traceability & Technical Specs
  isSerialized: false,
  isBatchTracked: false,
  isExpiryTracked: false,
  sns: "",
  weightKg: null as number | null,
  dimensionW: null as number | null,
  dimensionL: null as number | null,
  dimensionH: null as number | null,
  technicalSpecs: "",
  documents: [] as DigitalDocumentItem[],
  aliases: "",
  accessories: "",

  // Media & Ref
  imageUrl: "",
  poRef: ""
};

// สีตามความหมาย: ขาดทุน = แดง · ต่ำกว่าเกณฑ์ = เหลือง · ผ่าน = เขียว
const MARGIN_TEXT: Record<MarginLevel, string> = { none: "text-white/60", loss: "text-rose-400", low: "text-amber-400", ok: "text-emerald-400" };
const MARGIN_BAR: Record<MarginLevel, string> = { none: "bg-white/20", loss: "bg-rose-400", low: "bg-amber-400", ok: "bg-emerald-400" };

const computeNextSku = (existingProducts: any[], extraSkus: string[] = []) => {
  const now = new Date();
  const yy = now.getFullYear().toString().slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const prefix = `PRD-${yy}${mm}-`;

  let nextNum = 1;
  const allSkus = [
    ...(existingProducts || []).map(p => p?.sku),
    ...extraSkus
  ].filter(sku => sku && typeof sku === "string" && sku.startsWith(prefix));

  if (allSkus.length > 0) {
    const numbers = allSkus.map(sku => {
      const parts = sku.split("-");
      const lastPart = parts[parts.length - 1];
      const num = parseInt(lastPart, 10);
      return isNaN(num) ? 0 : num;
    });
    const maxNum = Math.max(...numbers, 0);
    nextNum = maxNum + 1;
  }

  // ตัวอย่างรหัสที่จะได้ (รหัสจริงออกที่ server ตอนบันทึก ตามรูปแบบเลขที่ของบริษัท)
  return `${prefix}${String(nextNum).padStart(4, "0")}`;
};

/** ระบุขั้นหน่วยหลักด้วย tier.id (ไม่ใช่ชื่อ) เพื่อไม่ให้ลบอัตราจนว่างหรือแก้ชื่อขั้นถูกนับว่าเปลี่ยนหน่วยหลัก */
function mainKeyOfDraft(d: ProductUnitsDraft, resolvedMain: string) {
  const tierId = (u: string) => d.tiers.find((t) => t.toUnit.trim() === u)?.id;
  return (d.mainUnit.trim() && tierId(d.mainUnit.trim()))
    || tierId(resolvedMain)
    || `base:${resolvedMain}`;
}

function isMainTierUnresolved(d: ProductUnitsDraft, chain: { unit: string; rateToBase: number }[], resolvedMain: string) {
  const key = mainKeyOfDraft(d, resolvedMain);
  if (key.startsWith("base:")) return false;
  const tier = d.tiers.find((t) => t.id === key);
  return Boolean(tier && !rateOf(tier.toUnit.trim(), chain));
}

/** แปลงค่าระดับสต็อก (ขั้นต่ำ/จุดสั่งซื้อ/สูงสุด) เป็นหน่วยเล็กสุดด้วย packsToBase · หน่วยหลุดสาย = error ห้ามเดาหน่วยแทน */
function resolveStockLevelBase(
  val: number | null | undefined,
  chosenUnit: string,
  isMulti: boolean,
  chain: { unit: string; rateToBase: number }[],
  defaultMainUnit: string
): { base: number | null; unitError?: string } {
  const trimmed = chosenUnit.trim();
  const activeUnit = trimmed || defaultMainUnit;
  if (isMulti && trimmed && !chain.some((l) => l.unit === trimmed)) {
    return { base: null, unitError: `หน่วย "${trimmed}" ไม่อยู่ในสายหน่วย กรุณาเลือกหน่วยใหม่` };
  }
  if (val === null || val === undefined) return { base: null };
  if (!Number.isFinite(val) || val < 0) return { base: null, unitError: "จำนวนต้องไม่ติดลบ" };
  if (!isMulti) return { base: val };
  const base = packsToBase([{ unit: activeUnit, qty: val }], chain);
  if (base === null) return { base: null, unitError: `หน่วย "${activeUnit}" ไม่อยู่ในสายหน่วย กรุณาเลือกหน่วยใหม่` };
  return { base };
}

export default function NewProductPage() {
  const router = useRouter();
  const { showAlert, showConfirm } = useSystemDialog();
  const { products } = useInventory();
  const { user, companyId } = useAuth();
  const settings = useCompanySettings();
  
  const [submitting, setSubmitting] = useState(false);
  const [saveAndNext, setSaveAndNext] = useState(false);
  const isSubmittingRef = useRef(false);
  const [sourceMode, setSourceMode] = useState("manual");
  const [poItems, setPoItems] = useState<any[]>([]);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const [formData, setFormData] = useState(INITIAL_FORM_DATA);
  // สินค้าหลายหน่วย (ผู้ใช้เลือกเปิดเอง — ไม่เปิด = ทำงานเหมือนเดิมและไม่ส่ง unitPricing)
  const [multiUnit, setMultiUnit] = useState(false);
  const [unitsDraft, setUnitsDraft] = useState<ProductUnitsDraft>(() => productToUnitsDraft({ unit: "ชิ้น" }, false));
  const [openingUnit, setOpeningUnit] = useState("");
  const [openingUnitCostText, setOpeningUnitCostText] = useState("");
  const [stockLevelUnits, setStockLevelUnits] = useState<{ minStock: string; reorderPoint: string; maxStock: string }>({
    minStock: "",
    reorderPoint: "",
    maxStock: "",
  });
  const [unitResetNotice, setUnitResetNotice] = useState(false);

  const { data: suppliers } = useSuppliers();
  const { warehouses } = useWarehouses();
  // เกณฑ์ GP ขั้นต่ำเดียวกับใบเสนอราคา (ตั้งค่าบริษัท)
  const { data: companyDoc } = useRealtimeDocument(companyId ? `companies/${companyId}` : null);
  const minGp = Number((companyDoc as any)?.settings?.minGpPercentForAutoSend ?? 15);

  // ช่องขั้นสูง (ผังบัญชี มิติ หน่วยหลายระดับ ผู้ขายหลายราย การติดตาม/สเปก) — จำค่าที่เลือกไว้ในเครื่อง
  const [showAdvanced, setShowAdvanced] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem("nexus_product_form_advanced") === "1") setShowAdvanced(true); } catch { /* ใช้ค่าเริ่มต้น */ }
  }, []);
  const toggleAdvanced = () => setShowAdvanced((v) => {
    try { localStorage.setItem("nexus_product_form_advanced", v ? "0" : "1"); } catch { /* ใช้ได้เฉพาะหน้านี้ */ }
    return !v;
  });

  const INITIAL_CATEGORIES = [
    { value: "general", label: "ทั่วไป" },
    { value: "network-server", label: "ระบบเครือข่ายและเซิร์ฟเวอร์" },
    { value: "computer", label: "คอมพิวเตอร์และอุปกรณ์" },
    { value: "wires-cables", label: "สายไฟและสายสัญญาณ" },
    { value: "switches", label: "สวิตช์และเต้ารับ" },
    { value: "breakers", label: "เบรกเกอร์และตู้ไฟ" },
    { value: "lighting", label: "หลอดไฟและโคมไฟ" },
    { value: "conduits", label: "ท่อร้อยสายไฟและข้อต่อ" },
    { value: "cctv", label: "กล้องวงจรปิดและกันขโมย" },
    { value: "audio", label: "เครื่องเสียงและระบบประกาศ" },
    { value: "ups", label: "เครื่องสำรองไฟ" },
    { value: "tools", label: "เครื่องมือช่างและฮาร์ดแวร์" },
    { value: "software", label: "ซอฟต์แวร์" },
    { value: "service", label: "บริการและซ่อมบำรุง" },
    { value: "kit", label: "ชุดงานติดตั้ง" },
  ];

  const INITIAL_BRANDS = [
    { value: "NEXUS", label: "NEXUS (แบรนด์หลัก)" },
    { value: "Hikvision", label: "Hikvision" },
    { value: "Dahua", label: "Dahua" },
    { value: "Aruba", label: "Aruba" },
    { value: "Cisco", label: "Cisco" },
    { value: "Link", label: "Link" },
    { value: "Schneider", label: "Schneider Electric" },
    { value: "Panasonic", label: "Panasonic" },
    { value: "General", label: "ทั่วไป / ไม่ระบุ" },
  ];

  const INITIAL_UOMS = [
    { value: "ชิ้น", label: "ชิ้น" },
    { value: "เครื่อง", label: "เครื่อง" },
    { value: "กล่อง", label: "กล่อง" },
    { value: "ลัง", label: "ลัง" },
    { value: "แพ็ค", label: "แพ็ค" },
    { value: "ม้วน", label: "ม้วน" },
    { value: "ขด", label: "ขด" },
    { value: "เมตร", label: "เมตร" },
    { value: "เส้น", label: "เส้น" },
    { value: "หลอด", label: "หลอด" },
    { value: "โคม", label: "โคม" },
    { value: "ใบ", label: "ใบ" },
    { value: "ชุด", label: "ชุด" },
    { value: "งาน", label: "งาน" },
  ];

  const [categoriesList, setCategoriesList] = useState(INITIAL_CATEGORIES);
  const [brandOptions, setBrandOptions] = useState(INITIAL_BRANDS);
  const [uomOptions, setUomOptions] = useState(INITIAL_UOMS);

  // Load custom saved options from localStorage on mount
  useEffect(() => {
    try {
      const savedCats = localStorage.getItem("nexus_custom_categories");
      if (savedCats) {
        const parsed: string[] = JSON.parse(savedCats);
        setCategoriesList(prev => {
          const existingValues = new Set(prev.map(c => c.value));
          const newOpts = parsed.filter(c => !existingValues.has(c)).map(c => ({ value: c, label: c }));
          return [...prev, ...newOpts];
        });
      }

      const savedBrands = localStorage.getItem("nexus_custom_brands");
      if (savedBrands) {
        const parsed: string[] = JSON.parse(savedBrands);
        setBrandOptions(prev => {
          const existingValues = new Set(prev.map(b => b.value));
          const newOpts = parsed.filter(b => !existingValues.has(b)).map(b => ({ value: b, label: b }));
          return [...prev, ...newOpts];
        });
      }

      const savedUoms = localStorage.getItem("nexus_custom_uoms");
      if (savedUoms) {
        const parsed: string[] = JSON.parse(savedUoms);
        setUomOptions(prev => {
          const existingValues = new Set(prev.map(u => u.value));
          const newOpts = parsed.filter(u => !existingValues.has(u)).map(u => ({ value: u, label: u }));
          return [...prev, ...newOpts];
        });
      }
    } catch (e) {
      console.error("Error loading custom options:", e);
    }
  }, []);

  const handleCreateCategory = (newCat: string) => {
    if (!newCat.trim()) return;
    const catVal = newCat.trim();
    setCategoriesList(prev => {
      if (prev.some(c => c.value.toLowerCase() === catVal.toLowerCase())) return prev;
      const updated = [...prev, { value: catVal, label: catVal }];
      try {
        const customOnly = updated.filter(c => !INITIAL_CATEGORIES.some(ic => ic.value === c.value)).map(c => c.value);
        localStorage.setItem("nexus_custom_categories", JSON.stringify(customOnly));
      } catch { /* เก็บตัวเลือกในเครื่องไม่ได้ (โหมดส่วนตัว/พื้นที่เต็ม) — ยังใช้ได้ในหน้านี้ */ }
      return updated;
    });
    setFormData(prev => ({ ...prev, category: catVal }));
  };

  const handleCreateBrand = (newBrand: string) => {
    if (!newBrand.trim()) return;
    const brandVal = newBrand.trim();
    setBrandOptions(prev => {
      if (prev.some(b => b.value.toLowerCase() === brandVal.toLowerCase())) return prev;
      const updated = [...prev, { value: brandVal, label: brandVal }];
      try {
        const customOnly = updated.filter(b => !INITIAL_BRANDS.some(ib => ib.value === b.value)).map(b => b.value);
        localStorage.setItem("nexus_custom_brands", JSON.stringify(customOnly));
      } catch { /* เก็บตัวเลือกในเครื่องไม่ได้ (โหมดส่วนตัว/พื้นที่เต็ม) — ยังใช้ได้ในหน้านี้ */ }
      return updated;
    });
    setFormData(prev => ({ ...prev, brand: brandVal }));
  };

  const handleCreateUom = (newUom: string) => {
    if (!newUom.trim()) return;
    const uomVal = newUom.trim();
    setUomOptions(prev => {
      if (prev.some(u => u.value.toLowerCase() === uomVal.toLowerCase())) return prev;
      const updated = [...prev, { value: uomVal, label: uomVal }];
      try {
        const customOnly = updated.filter(u => !INITIAL_UOMS.some(iu => iu.value === u.value)).map(u => u.value);
        localStorage.setItem("nexus_custom_uoms", JSON.stringify(customOnly));
      } catch { /* เก็บตัวเลือกในเครื่องไม่ได้ (โหมดส่วนตัว/พื้นที่เต็ม) — ยังใช้ได้ในหน้านี้ */ }
      return updated;
    });
  };

  const productTypeOptions = [
    { value: "PHYSICAL", label: "สินค้าทั่วไป" },
    { value: "SERVICE", label: "งานบริการ / งานติดตั้ง" },
    { value: "ASSET", label: "สินทรัพย์" },
    { value: "BOM", label: "ชุดประกอบ" },
  ];

  const lifecycleStatusOptions = [
    { value: "ACTIVE", label: "ใช้งานปกติ" },
    { value: "DRAFT", label: "บันทึกร่าง" },
    { value: "PHASE_OUT", label: "ทยอยยกเลิก" },
  ];

  const taxTypeOptions = [
    { value: "VAT_7", label: "ภาษีมูลค่าเพิ่ม 7%" },
    { value: "NON_VAT", label: "ภาษี 0%" },
    { value: "EXEMPT", label: "ยกเว้นภาษี" },
  ];

  const glIncomeOptions = [
    { value: "4110-01", label: "4110-01 : รายได้จากการขายสินค้า" },
    { value: "4120-01", label: "4120-01 : รายได้จากการให้บริการ" },
  ];

  const glCogsOptions = [
    { value: "5110-01", label: "5110-01 : ต้นทุนขายสินค้า" },
    { value: "5120-01", label: "5120-01 : ต้นทุนการให้บริการ" },
  ];

  const glInventoryOptions = [
    { value: "1140-01", label: "1140-01 : สินค้าคงเหลือ" },
    { value: "1140-02", label: "1140-02 : วัตถุดิบและอุปกรณ์" },
  ];

  const [isPriceManuallyEdited, setIsPriceManuallyEdited] = useState(false);
  const [isProjectPriceManuallyEdited, setIsProjectPriceManuallyEdited] = useState(false);
  const [show3DPicker, setShow3DPicker] = useState(false);
  const [showSubCategory, setShowSubCategory] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // รูปสินค้า: ย่อเป็นรูปจัตุรัสเล็ก (≤60KB) เก็บกับข้อมูลสินค้า — ไม่ใช้ลิงก์ชั่วคราวของเบราว์เซอร์ที่หายเมื่อเปิดใหม่
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const thumb = await makeThumbnail(file);
      setFormData(prev => ({ ...prev, imageUrl: thumb }));
    } catch (err: any) {
      showAlert(err?.message || "ใช้รูปนี้ไม่ได้", "แนบรูปไม่สำเร็จ", "error");
    }
  };

  const handleCostChange = (val: number) => {
    const retailAuto = priceFromGp(val, DEFAULT_RETAIL_GP_PCT);
    const projectAuto = priceFromGp(val, DEFAULT_PROJECT_GP_PCT);
    setFormData(prev => ({
      ...prev,
      cost: val,
      ...(!isPriceManuallyEdited && retailAuto !== null ? { price: retailAuto } : {}),
      ...(!isProjectPriceManuallyEdited && projectAuto !== null ? { priceProject: projectAuto } : {}),
    }));
    if (errors.cost && val >= 0) {
      setErrors(prev => ({ ...prev, cost: "" }));
    }
  };

  const handlePriceChange = (val: number) => {
    setIsPriceManuallyEdited(true);
    setFormData(prev => ({ ...prev, price: val }));
    if (errors.price && val >= 0) {
      setErrors(prev => ({ ...prev, price: "" }));
    }
  };

  const handleProjectPriceChange = (val: number) => {
    setIsProjectPriceManuallyEdited(true);
    setFormData(prev => ({ ...prev, priceProject: val }));
  };

  // รหัสสินค้าแบบอ่านสเปก [หมวด]-[ยี่ห้อ]-[รุ่น](-[ตัวแปร]) จากชื่อ ยี่ห้อ รหัสผู้ผลิต/รุ่น — ตรงกับที่ server ออกตอนบันทึก
  // ชื่อยังไม่พอย่อรุ่น = เลขลำดับตามตั้งค่ารูปแบบเลขที่ (PRD) · พิมพ์แก้เอง = ใช้รหัสที่พิมพ์
  const [skuManual, setSkuManual] = useState(false);
  const skuSuggest = React.useMemo(() => {
    if (!formData.name.trim()) return null;
    const taken = new Set<string>((products || []).map((p: any) => String(p?.sku || "")).filter(Boolean));
    return suggestSku({ name: formData.name, brand: formData.brand, partNumber: formData.mpn || formData.model }, taken);
  }, [formData.name, formData.brand, formData.mpn, formData.model, products]);
  useEffect(() => {
    if (skuManual) return;
    const auto = skuSuggest && !skuSuggest.fallback ? skuSuggest.sku : computeNextSku(products);
    setFormData(prev => (prev.sku === auto ? prev : { ...prev, sku: auto }));
  }, [skuSuggest, skuManual, products]);

  const isServiceProduct = formData.productType === "SERVICE";
  const multiUnitActive = multiUnit && !isServiceProduct;

  const effectiveBaseUnit = multiUnitActive
    ? (unitsDraft.baseUnit.trim() || "ชิ้น")
    : (formData.baseUnit.trim() || "ชิ้น");
  const unitConversions = useMemo(
    () => (multiUnitActive ? draftToConversions(unitsDraft) : []),
    [multiUnitActive, unitsDraft]
  );
  const unitChain = useMemo(
    () => resolveUnitChain(effectiveBaseUnit, unitConversions),
    [effectiveBaseUnit, unitConversions]
  );
  const cleanUnitPricing = useMemo(
    () => (multiUnitActive ? draftToUnitPricing(unitsDraft, unitChain) : null),
    [multiUnitActive, unitsDraft, unitChain]
  );
  const unitRows = useMemo(
    () => (multiUnitActive ? unitPriceTable(unitChain, cleanUnitPricing) : []),
    [multiUnitActive, unitChain, cleanUnitPricing]
  );
  const unitInvalidTiers = useMemo(
    () => (multiUnitActive ? findInvalidTiers(unitsDraft, unitChain) : []),
    [multiUnitActive, unitsDraft, unitChain]
  );
  const unitInvalidNumbers = useMemo(
    () => (multiUnitActive ? findInvalidNumbers(unitsDraft) : {}),
    [multiUnitActive, unitsDraft]
  );

  // ต้นทุนจริงและราคาขายปลีกต่อหน่วยเล็กสุด (ห้ามใช้ต้นทุนที่ปัดขึ้นจากตารางเป็นต้นทุนสต็อก)
  // ถ้ามี mainCost ให้ใช้ toBaseMovement(1, mainCost, mainRate).unitCost ก่อนเสมอ
  // ใช้ต้นทุนที่แก้เองของหน่วยเล็กสุดเฉพาะเมื่อไม่มี mainCost
  const baseUnitCostExact = useMemo(() => {
    if (!multiUnitActive || !cleanUnitPricing) return formData.cost || 0;
    if (cleanUnitPricing.mainCost !== null && cleanUnitPricing.mainCost !== undefined) {
      const mainRate = rateOf(cleanUnitPricing.mainUnit || effectiveBaseUnit, unitChain) || 1;
      return toBaseMovement(1, cleanUnitPricing.mainCost, mainRate).unitCost;
    }
    const baseRow = unitRows.find((r) => r.unit === effectiveBaseUnit);
    if (baseRow?.costManual && baseRow.cost !== null) return baseRow.cost;
    return 0;
  }, [multiUnitActive, cleanUnitPricing, unitRows, effectiveBaseUnit, unitChain, formData.cost]);

  const baseUnitRetailPrice = useMemo(() => {
    if (!multiUnitActive || !cleanUnitPricing) return formData.price || 0;
    return unitPrice(unitChain, cleanUnitPricing, effectiveBaseUnit) ?? 0;
  }, [multiUnitActive, cleanUnitPricing, unitChain, effectiveBaseUnit, formData.price]);

  const effectiveBaseCost = multiUnitActive ? baseUnitCostExact : (formData.cost || 0);
  const effectiveBasePrice = multiUnitActive ? baseUnitRetailPrice : (formData.price || 0);

  // หน่วยหลักสำหรับแสดง/กรอกราคาขายและราคาทุนผู้ขาย (ฐานข้อมูลยังเก็บต่อหน่วยเล็กสุด)
  const mainUnit = useMemo(
    () => (multiUnitActive
      ? mainUnitFromChain(unitChain, cleanUnitPricing?.mainUnit)
      : { unit: effectiveBaseUnit, rate: 1, baseUnit: effectiveBaseUnit }),
    [multiUnitActive, unitChain, cleanUnitPricing?.mainUnit, effectiveBaseUnit]
  );
  const mainTierUnresolved = useMemo(
    () => (multiUnitActive ? isMainTierUnresolved(unitsDraft, unitChain, mainUnit.unit) : false),
    [multiUnitActive, unitsDraft, unitChain, mainUnit.unit]
  );
  const priceUnitLabel = multiUnitActive
    ? (mainTierUnresolved ? (unitsDraft.mainUnit.trim() || mainUnit.unit) : mainUnit.unit)
    : effectiveBaseUnit;
  const displayCost = multiUnitActive ? (cleanUnitPricing?.mainCost ?? 0) : (formData.cost || 0);
  // ใช้ unitPrice() สำหรับราคาหน้าร้านหน่วยหลัก เพื่อให้ตรงกับตารางหน่วยแม้ผู้ใช้แก้ราคาเองในแถวหน่วยหลัก (overrides)
  // ระหว่างที่อัตราของขั้นหน่วยหลักยังว่าง คงค่า mainPrice ไว้ไม่คำนวณทับด้วยหน่วยอื่น
  const mainUnitRetailPrice = useMemo(() => {
    if (!multiUnitActive || !cleanUnitPricing) return formData.price || 0;
    if (mainTierUnresolved) return cleanUnitPricing.mainPrice ?? 0;
    return unitPrice(unitChain, cleanUnitPricing, mainUnit.unit) ?? 0;
  }, [multiUnitActive, cleanUnitPricing, mainTierUnresolved, unitChain, mainUnit.unit, formData.price]);
  const displayRetailPrice = multiUnitActive ? mainUnitRetailPrice : (formData.price || 0);

  // ล้าง override เฉพาะฟิลด์ของหน่วยหลักเมื่อผู้ใช้แก้จาก Card 2 เพื่อไม่ให้ override เก่าบังค่าที่เพิ่งกรอก
  const stripMainOverride = (
    overrides: ProductUnitsDraft["overrides"],
    unitName: string,
    field: "costText" | "priceText"
  ): ProductUnitsDraft["overrides"] => {
    const cur = overrides[unitName];
    if (!cur || !cur[field]) return overrides;
    const nextEntry = { ...cur, [field]: "" };
    const nextOverrides = { ...overrides };
    if (!String(nextEntry.costText || "").trim() && !String(nextEntry.priceText || "").trim()) delete nextOverrides[unitName];
    else nextOverrides[unitName] = nextEntry;
    return nextOverrides;
  };

  // แก้ต้นทุน/ราคาหน้าร้านต่อหน่วยหลัก: ผูกกับ unitsDraft.mainCostText / mainPriceText ชุดเดียวกับตารางหน่วย (ไม่แยก state)
  const handleMainCostChange = (val: number | null) => {
    const costNum = val !== null && Number.isFinite(val) && val > 0 ? val : 0;
    const costText = costNum > 0 ? String(val) : "";
    if (mainTierUnresolved) {
      // อัตราของขั้นหน่วยหลักยังว่าง: อัปเดตเฉพาะช่องที่พิมพ์ ห้ามคำนวณ/เขียนทับราคาอื่น
      setUnitsDraft((prev) => ({ ...prev, mainCostText: costText }));
      return;
    }
    const retailAuto = costNum > 0 ? priceFromGp(costNum, DEFAULT_RETAIL_GP_PCT) : null;
    const projectAuto = costNum > 0 ? priceFromGp(costNum, DEFAULT_PROJECT_GP_PCT) : null;
    setUnitsDraft((prev) => ({
      ...prev,
      ...(costNum > 0 ? { mainUnit: mainUnit.unit, mainUnitPicked: true } : {}),
      mainCostText: costText,
      overrides: stripMainOverride(prev.overrides, mainUnit.unit, "costText"),
      ...(!isPriceManuallyEdited
        ? { mainPriceText: retailAuto !== null && retailAuto > 0 ? String(retailAuto) : "" }
        : {}),
    }));
    if (!isProjectPriceManuallyEdited) {
      setFormData((prev) => ({ ...prev, priceProject: projectAuto ?? 0 }));
    }
    if (errors.cost && costNum > 0) setErrors((prev) => ({ ...prev, cost: "" }));
    if (!isPriceManuallyEdited && errors.price && retailAuto && retailAuto > 0) {
      setErrors((prev) => ({ ...prev, price: "" }));
    }
  };

  const handleMainPriceChange = (val: number | null) => {
    const priceNum = val !== null && Number.isFinite(val) && val > 0 ? val : 0;
    if (mainTierUnresolved) {
      setUnitsDraft((prev) => ({ ...prev, mainPriceText: priceNum > 0 ? String(val) : "" }));
      return;
    }
    setIsPriceManuallyEdited(true);
    setUnitsDraft((prev) => ({
      ...prev,
      ...(priceNum > 0 ? { mainUnit: mainUnit.unit, mainUnitPicked: true } : {}),
      mainPriceText: priceNum > 0 ? String(val) : "",
      overrides: stripMainOverride(prev.overrides, mainUnit.unit, "priceText"),
    }));
    if (errors.price && priceNum > 0) setErrors((prev) => ({ ...prev, price: "" }));
  };

  // หน่วยและต้นทุนยกมาในโหมดหลายหน่วย: แปลงเป็นหน่วยเล็กสุดด้วย toBaseMovement()
  const effectiveOpeningUnit = useMemo(() => {
    if (!multiUnitActive) return effectiveBaseUnit;
    const chosen = openingUnit.trim();
    if (chosen && rateOf(chosen, unitChain) > 0) return chosen;
    return cleanUnitPricing?.mainUnit && rateOf(cleanUnitPricing.mainUnit, unitChain) > 0
      ? cleanUnitPricing.mainUnit
      : effectiveBaseUnit;
  }, [multiUnitActive, openingUnit, unitChain, cleanUnitPricing, effectiveBaseUnit]);

  const openingCostRaw = openingUnitCostText.trim().replace(/,/g, "");
  const openingCostValid = openingCostRaw === "" || (/^\d+(\.\d+)?$/.test(openingCostRaw) && Number.isFinite(Number(openingCostRaw)));
  const openingCostNum = openingCostRaw !== "" && openingCostValid ? Number(openingCostRaw) : null;

  const openingMovement = useMemo(() => {
    const qty = formData.qty && formData.qty > 0 ? formData.qty : 0;
    if (!multiUnitActive) {
      const total = qty * (formData.conversionRate || 1);
      return { quantity: total, unitCost: formData.cost || 0, factor: formData.conversionRate || 1 };
    }
    const rate = rateOf(effectiveOpeningUnit, unitChain) || 1;
    if (openingCostNum !== null) {
      return toBaseMovement(qty, openingCostNum, rate);
    }
    if (
      cleanUnitPricing?.mainCost !== null &&
      cleanUnitPricing?.mainCost !== undefined &&
      effectiveOpeningUnit === (cleanUnitPricing.mainUnit || "")
    ) {
      return toBaseMovement(qty, cleanUnitPricing.mainCost, rate);
    }
    const qtyConverted = toBaseMovement(qty, 0, rate);
    return { quantity: qtyConverted.quantity, unitCost: baseUnitCostExact, factor: rate };
  }, [multiUnitActive, formData.qty, formData.conversionRate, formData.cost, effectiveOpeningUnit, unitChain, openingCostNum, cleanUnitPricing, baseUnitCostExact]);

  const fmtCost = (v: number) => {
    const hasSubSatang = Math.abs(Math.round(v * 100) - v * 100) > 1e-6;
    return hasSubSatang
      ? v.toLocaleString(settings.locale, { minimumFractionDigits: 2, maximumFractionDigits: 6 })
      : formatAmount(v, settings.locale);
  };

  // ล้างราคา ระดับสต็อก และราคาผู้ขายเดิมเมื่อหน่วยที่ใช้คิดราคาเปลี่ยน (ห้ามคูณหรือหารเองในหน้าจอ)
  const resetUnitDependentFields = (opts?: { clearSingleCostPrice?: boolean; hadMainDraftValues?: boolean }) => {
    const hadValues =
      Boolean(opts?.hadMainDraftValues) ||
      (Boolean(opts?.clearSingleCostPrice) && (formData.cost > 0 || formData.price > 0)) ||
      formData.priceProject > 0 ||
      formData.priceWholesale > 0 ||
      formData.minimumFloorPrice > 0 ||
      (formData.reorderPoint !== null && formData.reorderPoint !== undefined && formData.reorderPoint > 0) ||
      (formData.minStock !== null && formData.minStock !== undefined && formData.minStock > 0) ||
      (formData.maxStock !== null && formData.maxStock !== undefined && formData.maxStock > 0) ||
      formData.supplierConfig.some((s: any) => {
        const latest = Number(s?.latestCost) || 0;
        const list = Number(s?.listPrice) || 0;
        const quoted = Number(s?.quotedCost) || 0;
        const hasMoq = s?.moq !== undefined && s?.moq !== null && Number(s.moq) > 0;
        return latest > 0 || list > 0 || quoted > 0 || hasMoq;
      });
    setFormData((prev) => ({
      ...prev,
      ...(opts?.clearSingleCostPrice ? { cost: 0, price: 0 } : {}),
      priceProject: 0,
      priceWholesale: 0,
      minimumFloorPrice: 0,
      reorderPoint: null,
      minStock: null,
      maxStock: null,
      supplierConfig: prev.supplierConfig.map((s) => {
        const next: Record<string, any> = { ...s, latestCost: 0 };
        delete next.listPrice;
        delete next.quotedCost;
        delete next.moq;
        return next as ProductSupplierInfo;
      }),
    }));
    setOpeningUnitCostText("");
    setStockLevelUnits({ minStock: "", reorderPoint: "", maxStock: "" });
    setIsProjectPriceManuallyEdited(false);
    if (opts?.clearSingleCostPrice) setIsPriceManuallyEdited(false);
    if (hadValues) {
      setUnitResetNotice(true);
    }
  };

  const handleToggleMultiUnit = (checked: boolean) => {
    if (checked === multiUnit) return;
    const hadMainDraftValues =
      unitsDraft.mainCostText.trim() !== "" ||
      unitsDraft.mainPriceText.trim() !== "" ||
      Object.keys(unitsDraft.overrides).length > 0;
    if (checked) {
      // เปิดหลายหน่วย: ล้างราคาค้างใน unitsDraft กันราคาเดิมจากรอบก่อนค้างผิดหน่วย
      if (unitsDraft.tiers.length === 0 && unitsDraft.baseUnit === "ชิ้น" && formData.baseUnit.trim()) {
        setUnitsDraft(productToUnitsDraft({ unit: formData.baseUnit.trim() }, false));
      } else {
        setUnitsDraft((prev) => ({ ...prev, mainCostText: "", mainPriceText: "", overrides: {} }));
      }
    } else {
      setUnitsDraft((prev) => ({ ...prev, mainCostText: "", mainPriceText: "", overrides: {} }));
    }
    setMultiUnit(checked);
    resetUnitDependentFields({ clearSingleCostPrice: true, hadMainDraftValues });
    setErrors((prev) => ({ ...prev, units: "", openingUnitCost: "", cost: "", price: "" }));
  };

  const handleProductTypeChange = (val: string) => {
    const crossing = (val === "SERVICE") !== (formData.productType === "SERVICE");
    if (crossing && multiUnit) handleToggleMultiUnit(false); // ล้างราคาและปิดหลายหน่วย
    setFormData((prev) => ({ ...prev, productType: val }));
  };

  const handleUnitsDraftChange = (next: ProductUnitsDraft) => {
    const prevBase = unitsDraft.baseUnit.trim() || "ชิ้น";
    const nextBase = next.baseUnit.trim() || "ชิ้น";
    const prevChain = resolveUnitChain(prevBase, draftToConversions(unitsDraft));
    const nextChain = resolveUnitChain(nextBase, draftToConversions(next));
    const prevMain = mainUnitFromChain(prevChain, unitsDraft.mainUnit).unit;
    const nextMain = mainUnitFromChain(nextChain, next.mainUnit).unit;
    const mainChanged = mainKeyOfDraft(next, nextMain) !== mainKeyOfDraft(unitsDraft, prevMain);
    const unitChanged = nextBase !== prevBase || mainChanged;
    const prevUnresolved = isMainTierUnresolved(unitsDraft, prevChain, prevMain);
    const nextUnresolved = isMainTierUnresolved(next, nextChain, nextMain);

    const hadMainDraftValues =
      unitsDraft.mainCostText.trim() !== "" ||
      unitsDraft.mainPriceText.trim() !== "" ||
      Object.keys(unitsDraft.overrides).length > 0;

    let finalNext = next;
    if (mainChanged) {
      // เปลี่ยนหน่วยหลัก: ล้างต้นทุน/ราคาต่อหน่วยหลักเดิมออก กันราคาของหน่วยเก่าค้างอยู่บนหน่วยใหม่
      finalNext = { ...next, mainCostText: "", mainPriceText: "", overrides: {} };
      setIsPriceManuallyEdited(false);
    } else if (!prevUnresolved && !nextUnresolved) {
      // ระหว่างที่อัตราของขั้นหน่วยหลักยังว่าง (unresolved) ห้ามคำนวณ/เขียนทับราคา และต้องไม่ตั้ง isPriceManuallyEdited
      const prevPricing = draftToUnitPricing(unitsDraft, prevChain);
      const nextPricing = draftToUnitPricing(next, nextChain);
      const prevMainPrice = unitPrice(prevChain, prevPricing, prevMain);
      const nextMainPrice = unitPrice(nextChain, nextPricing, nextMain);
      const mainPriceChanged = next.mainPriceText !== unitsDraft.mainPriceText || nextMainPrice !== prevMainPrice;
      const mainCostChanged = next.mainCostText !== unitsDraft.mainCostText;
      if (mainPriceChanged) {
        setIsPriceManuallyEdited(true);
      } else if (mainCostChanged) {
        const nextCost = nextPricing?.mainCost ?? 0;
        const retailAuto = nextCost > 0 ? priceFromGp(nextCost, DEFAULT_RETAIL_GP_PCT) : null;
        const projectAuto = nextCost > 0 ? priceFromGp(nextCost, DEFAULT_PROJECT_GP_PCT) : null;
        if (!isPriceManuallyEdited) {
          finalNext = { ...next, mainPriceText: retailAuto !== null && retailAuto > 0 ? String(retailAuto) : "" };
        }
        if (!isProjectPriceManuallyEdited && !unitChanged) {
          setFormData((prev) => ({ ...prev, priceProject: projectAuto ?? 0 }));
        }
      }
    }

    setUnitsDraft(finalNext);
    if (unitChanged) {
      resetUnitDependentFields({ hadMainDraftValues: mainChanged && hadMainDraftValues });
    }
    if (errors.units || errors.cost || errors.price) {
      setErrors((prev) => ({ ...prev, units: "", cost: "", price: "" }));
    }
  };

  const isFormDirty = () => {
    return (
      formData.name.trim() !== "" ||
      formData.category !== "" ||
      formData.brand !== "" ||
      formData.model !== "" ||
      formData.subModel !== "" ||
      formData.barcode !== "" ||
      effectiveBaseCost > 0 ||
      effectiveBasePrice > 0 ||
      formData.poRef !== "" ||
      formData.technicalSpecs !== "" ||
      formData.aliases !== "" ||
      formData.accessories !== "" ||
      poItems.length > 0 ||
      (multiUnitActive && (unitsDraft.tiers.length > 0 || unitsDraft.mainCostText !== "" || unitsDraft.mainPriceText !== ""))
    );
  };

  const handleCancel = async () => {
    if (isFormDirty()) {
      const confirmed = await showConfirm(
        "คุณมีข้อมูลที่ยังไม่ได้บันทึก ต้องการยกเลิกและออกจากหน้านี้ใช่หรือไม่?",
        "ยืนยันการยกเลิก"
      );
      if (confirmed) {
        router.push("/inventory");
      }
    } else {
      router.push("/inventory");
    }
  };

  const totalCost = linesTotal(sourceMode === "manual"
    ? [{ qty: openingMovement.quantity, price: openingMovement.unitCost }]
    : poItems.map((item) => ({ qty: item.qtyReceived, price: item.cost })));

  // รับสินค้าจากใบสั่งซื้อทำที่หน้ารับสินค้าเข้าคลัง (ผ่าน stock engine + ลงบัญชี)
  const fetchPOItems = () => {
    router.push("/inventory/in/new");
  };

  const updatePoItem = (id: string, field: string, value: any) => {
    setPoItems(poItems.map(item => item.id === id ? { ...item, [field]: value } : item));
  };

  const barcodeConflict = React.useMemo(
    () => findBarcodeConflict(formData.barcode, products || [], companyId || ""),
    [formData.barcode, products, companyId]
  );

  const isSkuDuplicate = React.useMemo(() => {
    return checkSkuDuplicate(formData.sku, products || [], companyId || "");
  }, [formData.sku, products, companyId]);

  // หมายเลขเครื่องของยอดยกมา (คั่นด้วยขึ้นบรรทัดหรือจุลภาค)
  const serialList = React.useMemo(() => formData.sns.split(/[\n,;]+/).map((v) => v.trim()).filter(Boolean), [formData.sns]);

  const requiredStatus = React.useMemo(() => {
    return getRequiredFieldsStatus({
      ...formData,
      cost: effectiveBaseCost,
      price: effectiveBasePrice,
      qty: openingMovement.quantity,
    });
  }, [formData, effectiveBaseCost, effectiveBasePrice, openingMovement.quantity]);

  // สินค้าที่อาจซ้ำ (ไม่บล็อกการบันทึก — ให้เปิดดูก่อน)
  // ตัวตรวจกลาง: ชื่อเรียกต่างกัน (คำพ้องไทย/อังกฤษ + คำพ้องของบริษัท) · หมวดเดียวกันก่อน
  const { synonyms: productSynonyms } = useProductSynonyms();
  const similarProducts = React.useMemo(
    () => findSimilarProducts(formData, products || [], companyId || "", 3, productSynonyms),
    [formData.name, formData.mpn, formData.supplierSku, formData.brand, formData.model, formData.category, products, companyId, productSynonyms] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const posMargin = marginOf(displayCost, displayRetailPrice, minGp);
  const otherMargins = [
    { label: "โครงการ", price: formData.priceProject },
    { label: "ขายส่ง", price: formData.priceWholesale },
    { label: "ต่ำสุด", price: formData.minimumFloorPrice },
  ].filter((m) => m.price > 0).map((m) => ({ ...m, ...marginOf(displayCost, m.price, minGp) }));

  // สร้างจากสินค้าเดิม: เลือกในหน้านี้ หรือเปิดมาจากคลังสินค้า (?from=รหัสสินค้า)
  const [cloneSourceId, setCloneSourceId] = useState("");
  const cloneOptions = React.useMemo(
    () => (products || []).filter((p: any) => !p.isDeleted).map((p: any) => ({ value: p.id, label: `${p.sku ? `${p.sku} · ` : ""}${p.name || p.productName || p.id}` })),
    [products]
  );
  const applyClone = async (id: string, ask = true) => {
    const src = (products || []).find((p: any) => p.id === id);
    if (!src) return;
    if (ask && isFormDirty() && !(await showConfirm("ข้อมูลที่กรอกไว้จะถูกแทนด้วยข้อมูลจากสินค้าที่เลือก ดำเนินการต่อใช่หรือไม่?", "สร้างจากสินค้าเดิม"))) return;
    const baseCloned = productToForm(INITIAL_FORM_DATA, src);
    const srcMulti = unitsEnabled(src) && baseCloned.productType !== "SERVICE" && String(src?.itemType || "").toUpperCase() !== "SERVICE";
    const srcMain = productMainUnit(src);
    const srcChain = srcMulti ? productUnitChain(src) : [];
    const srcMinW = srcMulti && baseCloned.minStock && baseCloned.minStock > 0 ? wholeUnitFor(baseCloned.minStock, srcChain, srcMain.unit) : null;
    const srcReorderW = srcMulti && baseCloned.reorderPoint && baseCloned.reorderPoint > 0 ? wholeUnitFor(baseCloned.reorderPoint, srcChain, srcMain.unit) : null;
    const srcMaxW = srcMulti && baseCloned.maxStock && baseCloned.maxStock > 0 ? wholeUnitFor(baseCloned.maxStock, srcChain, srcMain.unit) : null;
    // สินค้าหลายหน่วย: ฐานข้อมูลเก็บต่อหน่วยเล็กสุด จึงแปลง supplierConfig และราคาโครงการ/ส่ง/ต่ำสุดเป็นต่อหน่วยหลักครั้งเดียวตอนโหลด
    const mainTiers = srcMulti
      ? saleTiersToMain(
          {
            priceProject: baseCloned.priceProject,
            priceWholesale: baseCloned.priceWholesale,
            minimumFloorPrice: baseCloned.minimumFloorPrice,
          },
          srcMain
        )
      : null;
    setFormData((prev) => ({
      ...baseCloned,
      sku: prev.sku,
      ...(mainTiers ? mainTiers : {}),
      ...(srcMulti
        ? {
            minStock: srcMinW ? srcMinW.qty : baseCloned.minStock,
            reorderPoint: srcReorderW ? srcReorderW.qty : baseCloned.reorderPoint,
            maxStock: srcMaxW ? srcMaxW.qty : baseCloned.maxStock,
          }
        : {}),
      supplierConfig: srcMulti ? supplierConfigToMain(baseCloned.supplierConfig, srcMain) : baseCloned.supplierConfig,
    }));
    const clonedDraft = srcMulti
      ? productToUnitsDraft(src, false)
      : productToUnitsDraft({ unit: productBaseUnit(src) }, false);
    // สร้างจากสินค้าเดิม: ล้างบาร์โค้ดของทุกขั้นบรรจุภัณฑ์ (ไม่คัดลอกบาร์โค้ดเดิม) และไม่ล้างราคา/สต็อก
    setMultiUnit(srcMulti);
    setUnitsDraft({
      ...clonedDraft,
      tiers: clonedDraft.tiers.map((t) => ({ ...t, barcode: "" })),
    });
    setStockLevelUnits(
      srcMulti
        ? {
            minStock: srcMinW ? srcMinW.unit : "",
            reorderPoint: srcReorderW ? srcReorderW.unit : "",
            maxStock: srcMaxW ? srcMaxW.unit : "",
          }
        : { minStock: "", reorderPoint: "", maxStock: "" }
    );
    setOpeningUnit("");
    setOpeningUnitCostText("");
    setUnitResetNotice(false);
    setIsPriceManuallyEdited(true);
    setIsProjectPriceManuallyEdited(true);
    setErrors({});
    setCloneSourceId(id);
  };
  const cloneParamDone = useRef(false);
  useEffect(() => {
    if (cloneParamDone.current || !products?.length) return;
    cloneParamDone.current = true;
    const from = new URLSearchParams(window.location.search).get("from");
    if (from) applyClone(from, false);
  }, [products]); // eslint-disable-line react-hooks/exhaustive-deps

  // สถานะของแต่ละส่วน (แถบลำดับขั้นด้านบน)
  const has = (v: unknown) => v !== null && v !== undefined && v !== "" && v !== 0 && !(Array.isArray(v) && !v.length);
  const sections = [
    { id: "sec-main", label: "ข้อมูลหลัก", done: has(formData.name) && has(formData.category), required: true },
    { id: "sec-price", label: "ราคา/ต้นทุน", done: effectiveBaseCost > 0 && effectiveBasePrice > 0, required: true },
    { id: "sec-stock", label: "คลังและหน่วย", done: has(effectiveBaseUnit) || has(formData.warehouseId), required: !!(openingMovement.quantity > 0) && !formData.warehouseId },
    { id: "sec-purchase", label: "จัดซื้อและสต็อก", done: has(formData.supplierId) || has(formData.reorderPoint), required: false },
    { id: "sec-advanced", label: "ขั้นสูง", done: formData.isSerialized || formData.isBatchTracked || formData.isExpiryTracked || has(formData.technicalSpecs) || has(formData.documents), required: false },
  ];
  const advancedFilled = [formData.glIncomeAccount, formData.glCogsAccount, formData.glInventoryAccount, formData.weightKg, formData.dimensionW, formData.dimensionL, formData.dimensionH, formData.supplierConfig, formData.sns, formData.technicalSpecs, formData.aliases, formData.accessories, formData.documents].filter(has).length
    + [formData.isSerialized, formData.isBatchTracked, formData.isExpiryTracked].filter(Boolean).length;
  const goToSection = (id: string) => {
    if (id === "sec-advanced" && !showAdvanced) toggleAdvanced();
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  const scrollToField = (fieldId: string) => {
    const el = document.getElementById(fieldId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => {
        const input = el.querySelector("input, select, textarea, button") as HTMLElement | null;
        if (input) {
          input.focus();
        }
      }, 200);
    }
  };

  const skuStatusDisplay = React.useMemo(() => {
    if (!formData.sku?.trim()) {
      return {
        label: "รอระบุ",
        variant: "bg-white/10 text-white/50 border-white/10"
      };
    }
    if (isSkuDuplicate) {
      return {
        label: "รหัสซ้ำ",
        variant: "bg-rose-500/20 text-rose-400 border-rose-500/40"
      };
    }
    return {
      label: "รหัสไม่ซ้ำ",
      variant: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
    };
  }, [formData.sku, isSkuDuplicate]);

  const validateForm = () => {
    const newErrors: { [key: string]: string } = {};
    const reqStatus = getRequiredFieldsStatus({
      ...formData,
      cost: effectiveBaseCost,
      price: effectiveBasePrice,
      qty: openingMovement.quantity,
    });

    for (const missing of reqStatus.missingFields) {
      if (missing.key === "name") newErrors.name = "กรุณาระบุชื่อสินค้า";
      if (missing.key === "category") newErrors.category = "กรุณาระบุหมวดหมู่หลัก";
      if (missing.key === "cost") newErrors.cost = multiUnitActive ? `กรุณาระบุต้นทุน (บาท/${priceUnitLabel}) มากกว่า 0` : "ราคาต้นทุนต้องมากกว่า 0";
      if (missing.key === "price") newErrors.price = multiUnitActive ? `กรุณาระบุราคาขายหน้าร้าน (บาท/${priceUnitLabel}) มากกว่า 0` : "ราคาขายต้องมากกว่า 0";
      if (missing.key === "warehouseId") newErrors.warehouseId = "กรุณาระบุคลังสินค้าเมื่อมียอดยกมา";
    }

    if (multiUnitActive) {
      if (!unitsDraft.baseUnit.trim()) {
        newErrors.units = "กรุณาระบุหน่วยเล็กสุดในตารางหน่วย";
      } else if (unitInvalidTiers.length > 0) {
        newErrors.units = "กรุณาแก้ไขขั้นบรรจุภัณฑ์ที่ไม่ถูกต้องในตารางหน่วย";
      } else if (Object.keys(unitInvalidNumbers).length > 0) {
        newErrors.units = "กรุณาแก้ไขช่องตัวเลขที่ไม่ถูกต้องในตารางหน่วย";
      }
      if (!openingCostValid) {
        newErrors.openingUnitCost = "กรุณากรอกต้นทุนยกมาเป็นตัวเลขที่ไม่ติดลบ";
      }
    }

    const expectedSerialQty = multiUnitActive ? openingMovement.quantity : (formData.qty || 0);
    if (formData.isSerialized && serialList.length && serialList.length !== expectedSerialQty) {
      newErrors.sns = `หมายเลขเครื่อง ${serialList.length} รายการ ต้องเท่ากับจำนวนรับเริ่มต้น ${expectedSerialQty} ${effectiveBaseUnit}`;
    }

    if (isSkuDuplicate) {
      newErrors.sku = "รหัสสินค้านี้มีอยู่ในระบบแล้ว";
    }

    if (barcodeConflict) {
      newErrors.barcode = `บาร์โค้ดซ้ำกับ ${barcodeConflict}`;
    }

    // ตรวจระดับสต็อกหลังแปลงเป็นหน่วยเล็กสุดเท่านั้น: ขั้นต่ำ <= จุดสั่งซื้อ <= สูงสุด (เท่ากันได้, 0/ว่าง = ยังไม่ตั้ง)
    const minRes = resolveStockLevelBase(formData.minStock, stockLevelUnits.minStock, multiUnitActive, unitChain, mainUnit.unit);
    const reorderRes = resolveStockLevelBase(formData.reorderPoint, stockLevelUnits.reorderPoint, multiUnitActive, unitChain, mainUnit.unit);
    const maxRes = resolveStockLevelBase(formData.maxStock, stockLevelUnits.maxStock, multiUnitActive, unitChain, mainUnit.unit);

    if (minRes.unitError) newErrors.minStock = minRes.unitError;
    if (reorderRes.unitError) newErrors.reorderPoint = reorderRes.unitError;
    if (maxRes.unitError) newErrors.maxStock = maxRes.unitError;

    const minVal = minRes.base;
    const reorderVal = reorderRes.base;
    const maxVal = maxRes.base;

    if (!minRes.unitError && !reorderRes.unitError && minVal !== null && reorderVal !== null && minVal > 0 && reorderVal > 0 && minVal > reorderVal) {
      newErrors.minStock = "สต็อกขั้นต่ำต้องไม่เกินจุดสั่งซื้อ";
      newErrors.reorderPoint = "จุดสั่งซื้อต้องไม่ต่ำกว่าสต็อกขั้นต่ำ";
    }

    if (!reorderRes.unitError && !maxRes.unitError && reorderVal !== null && maxVal !== null && reorderVal > 0 && maxVal > 0 && reorderVal > maxVal) {
      newErrors.reorderPoint = "จุดสั่งซื้อต้องไม่เกินสต็อกสูงสุด";
      newErrors.maxStock = "สต็อกสูงสุดต้องไม่ต่ำกว่าจุดสั่งซื้อ";
    }

    if (!minRes.unitError && !maxRes.unitError && minVal !== null && maxVal !== null && minVal > 0 && maxVal > 0 && minVal > maxVal) {
      newErrors.minStock = "สต็อกขั้นต่ำต้องไม่เกินสต็อกสูงสุด";
      newErrors.maxStock = "สต็อกสูงสุดต้องไม่ต่ำกว่าสต็อกขั้นต่ำ";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (saveAndContinue = false) => {
    if (isSubmittingRef.current || submitting) return;
    if (!companyId || !user) return;
    
    if (sourceMode === "manual") {
      if (!validateForm()) {
        showAlert("กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน");
        return;
      }
    }

    isSubmittingRef.current = true;
    setSaveAndNext(saveAndContinue);
    setSubmitting(true);
    
    try {
      if (sourceMode === "manual") {
        const prodId = `PROD-${Date.now()}`;
        const totalQty = openingMovement.quantity;
        const openingUnitCostFinal = openingMovement.unitCost;
        const mainUnitName = multiUnitActive
          ? mainUnit.unit
          : (formData.packageUnit || "ชิ้น");
        const mainUnitRate = multiUnitActive
          ? mainUnit.rate
          : (formData.conversionRate || 1);
        const baseTiers = multiUnitActive
          ? saleTiersToBase(
              {
                priceProject: formData.priceProject,
                priceWholesale: formData.priceWholesale,
                minimumFloorPrice: formData.minimumFloorPrice,
              },
              mainUnit,
              { mainCost: displayCost, mainPrice: displayRetailPrice }
            )
          : {
              priceProject: formData.priceProject || formData.price * 1.2,
              priceWholesale: formData.priceWholesale || formData.price * 0.9,
              minimumFloorPrice: formData.minimumFloorPrice || formData.cost * 1.05,
            };
        const priceProjectFinal = baseTiers.priceProject;
        const priceWholesaleFinal = baseTiers.priceWholesale;
        const floorPriceFinal = baseTiers.minimumFloorPrice;
        const minStockBaseFinal = resolveStockLevelBase(formData.minStock, stockLevelUnits.minStock, multiUnitActive, unitChain, mainUnit.unit).base ?? 0;
        const reorderPointBaseFinal = resolveStockLevelBase(formData.reorderPoint, stockLevelUnits.reorderPoint, multiUnitActive, unitChain, mainUnit.unit).base ?? 0;
        const maxStockBaseFinal = resolveStockLevelBase(formData.maxStock, stockLevelUnits.maxStock, multiUnitActive, unitChain, mainUnit.unit).base ?? 0;
        // รหัสสินค้าจริงออกที่ server ตามรูปแบบเลขที่ (ค่าในฟอร์มเป็นตัวอย่าง)
        let savedSku = formData.sku;

        const saveOp = async () => {
          const productData = {
            sku: formData.sku,
            productCode: formData.productCode || formData.sku,
            barcode: formData.barcode,
            barcodes: formData.barcode ? [formData.barcode] : [],
            name: formData.name,
            productName: formData.name,
            category: formData.category || "general",
            subCategory: formData.subCategory || "",
            // ไม่เลือกยี่ห้อ = ว่าง (รหัสสินค้าใช้ GEN) — เดิมใส่ NEXUS ทำให้รหัสเป็นยี่ห้อบริษัทผิด ๆ
            brand: formData.brand || "",
            partNumber: formData.mpn || "",
            model: formData.model || "",
            mainModel: formData.model || "",
            subModel: formData.subModel || "",
            productType: formData.productType || "PHYSICAL",
            // งานบริการ/ไลเซนส์ไม่นับสต็อก (ใบเสนอราคา เบิกของ POS และมูลค่าคงคลังดูจาก itemType)
            itemType: formData.productType === "SERVICE" ? "SERVICE" : "PRODUCT",
            lifecycleStatus: formData.lifecycleStatus || "ACTIVE",
            taxType: formData.taxType || "VAT_7",
            vatType: formData.taxType || "VAT_7",
            glIncomeAccount: formData.glIncomeAccount || "4110-01",
            glCogsAccount: formData.glCogsAccount || "5110-01",
            glInventoryAccount: formData.glInventoryAccount || "1140-01",
            unit: effectiveBaseUnit,
            baseUnit: effectiveBaseUnit,
            packageUnit: mainUnitName,
            purchaseUnit: mainUnitName,
            conversionRate: mainUnitRate,
            conversionFactor: mainUnitRate,
            conversions: multiUnitActive
              ? unitConversions
              : (formData.conversions.length > 0 ? formData.conversions : [
                  {
                    toUnit: formData.packageUnit || "ชิ้น",
                    relativeRate: formData.conversionRate,
                    relativeToUnit: formData.baseUnit || "ชิ้น",
                    rateToBase: formData.conversionRate,
                    barcode: formData.barcode
                  }
                ]),
            ...(multiUnitActive && cleanUnitPricing ? { unitPricing: cleanUnitPricing } : {}),
            warehouseId: formData.warehouseId || "WH-01",
            rackLocation: formData.rackLocation || "",
            warehouseLocation: formData.rackLocation ? `${formData.warehouseId || "WH-01"}:${formData.rackLocation}` : (formData.warehouseId || "WH-01"),
            supplierId: formData.supplierId || "",
            supplierConfig: formData.supplierConfig.length > 0
              ? (multiUnitActive ? supplierConfigToBase(formData.supplierConfig, mainUnit) : formData.supplierConfig)
              : [
                  {
                    supplierId: formData.supplierId,
                    supplierSku: formData.supplierSku,
                    mpn: formData.mpn,
                    latestCost: effectiveBaseCost, // ต่อหน่วยเล็กสุดอยู่แล้ว ห้ามแปลงซ้ำ
                    leadTimeDays: formData.leadTimeDays,
                    isPrimary: true
                  }
                ],
            inventoryControl: {
              reorderPoint: reorderPointBaseFinal,
              minStock: minStockBaseFinal,
              maxStock: maxStockBaseFinal,
              orderUnit: multiUnitActive ? effectiveBaseUnit : formData.packageUnit
            },
            imageUrl: formData.imageUrl || "",
            stockStatus: {
              onHand: totalQty,
              reserved: 0,
              available: totalQty
            },
            pricing: {
              costWAC: effectiveBaseCost,
              pricePOS: effectiveBasePrice,
              priceProject: priceProjectFinal,
              priceWholesale: priceWholesaleFinal,
              minimumFloorPrice: floorPriceFinal
            },
            costPrice: effectiveBaseCost,
            unitPrice: effectiveBasePrice,
            wholesalePrice: priceWholesaleFinal,
            isSerialized: formData.isSerialized,
            isSerialTracked: formData.isSerialized,
            isBatchTracked: formData.isBatchTracked,
            isExpiryTracked: formData.isExpiryTracked,
            weightKg: formData.weightKg,
            dimensions: {
              w: formData.dimensionW,
              l: formData.dimensionL,
              h: formData.dimensionH
            },
            technicalSpecs: formData.technicalSpecs,
            aliases: formData.aliases ? [{ type: "CUSTOMER", name: formData.aliases }] : [],
            accessories: formData.accessories ? formData.accessories.split(",").map(a => a.trim()) : [],
          };
          // สต็อกและต้นทุนเริ่มต้นไม่เขียนตรง: ส่งเป็นยอดยกมาให้ server รับเข้าผ่าน stock engine
          const { stockStatus: _s, ...withoutStock } = productData as any; void _s;
          const res = await apiFetch("/api/master-data", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ companyId, action: "create", entity: "products", id: prodId, autoSku: !skuManual, data: skuManual ? { ...withoutStock, sku: formData.sku.trim(), productCode: formData.sku.trim() } : { ...withoutStock, sku: "", productCode: "" }, openingStock: { qty: totalQty, unitCost: openingUnitCostFinal, ...(formData.isSerialized && serialList.length ? { serials: serialList } : {}) } }),
          });
          const d = await res.json();
          if (!res.ok || !d.success) throw new Error(d.error || "บันทึกสินค้าไม่สำเร็จ");
          if (d.sku) savedSku = d.sku;
        };
        await saveToFirestore(saveOp());

        // เอกสารประกอบ (datasheet คู่มือ ใบรับรอง): อัปโหลดหลังสินค้าถูกสร้าง — ไฟล์ที่ไม่ผ่านแจ้งชื่อไว้ สินค้ายังบันทึกแล้ว
        const failedDocs: string[] = [];
        for (const doc of formData.documents) {
          if (!doc.file) continue;
          try {
            const file = await prepareAttachment(doc.file);
            const up = await apiFetch("/api/attachments", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ companyId, action: "upload", ownerType: "product", ownerId: prodId, file: { ...file, name: doc.title ? `${doc.title}${file.name.slice(file.name.lastIndexOf("."))}` : file.name } }),
            });
            const u = await up.json();
            if (!up.ok || !u.success) throw new Error(u.error);
          } catch (err: any) {
            failedDocs.push(`${doc.fileName}${err?.message ? ` (${err.message})` : ""}`);
          }
        }
        if (failedDocs.length) await showAlert(`บันทึกสินค้าแล้ว แต่แนบไฟล์ไม่สำเร็จ ${failedDocs.length} ไฟล์: ${failedDocs.join(", ")} — แนบใหม่ได้ที่หน้ารายละเอียดสินค้า`, "แนบไฟล์ไม่ครบ", "warning");
        if (saveAndContinue) {
          // ตัวถัดไปคงหมวด ยี่ห้อ หน่วย ภาษี ผู้ขาย คลัง และการติดตามไว้ — ล้างเฉพาะตัวสินค้าและราคา
          const nextSku = computeNextSku(products, [savedSku]);
          setSkuManual(false);
          setFormData(prev => ({ ...carryOver(INITIAL_FORM_DATA, prev), sku: nextSku }));
          setUnitsDraft((prev) => ({ ...prev, mainCostText: "", mainPriceText: "", overrides: {} }));
          setOpeningUnitCostText("");
          setStockLevelUnits({ minStock: "", reorderPoint: "", maxStock: "" });
          setErrors({});
          setPoItems([]);
          setIsPriceManuallyEdited(false);
          setIsProjectPriceManuallyEdited(false);
          setCloneSourceId("");
          showAlert(`บันทึก ${savedSku} แล้ว · ตัวถัดไปใช้หมวด ยี่ห้อ หน่วย ผู้ขาย และคลังเดิม แก้ได้ตามต้องการ`);
          document.getElementById("sec-main")?.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        if (formData.productType === "SERVICE") {
          // งานบริการ: ไปหน้าสินค้าเพื่อใส่สูตร (วัสดุ + ค่าแรง) ต่อทันที
          showAlert("บันทึกงานบริการแล้ว — ใส่วัสดุและค่าแรงต่อได้ที่การ์ด \"สูตรงานบริการ\"");
          router.push(`/inventory/${prodId}#service-recipe`);
          return;
        }
        showAlert("เพิ่มสินค้าใหม่เข้าสู่ระบบเรียบร้อยแล้ว");

      } else {
        // รับสินค้าจากใบสั่งซื้อทำที่หน้ารับสินค้าเข้าคลัง (ตัดสต็อก ต้นทุนเฉลี่ย และลงบัญชีที่ server)
        setSubmitting(false);
        isSubmittingRef.current = false;
        router.push("/inventory/in/new");
        return;
      }

      router.push("/inventory");
    } catch (error: any) {
      console.error("APO Product Save Alert:", error);
      showAlert(error?.message || "ล้มเหลวในการบันทึกข้อมูลสินค้า", "บันทึกไม่สำเร็จ", "error");
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  const headerContent = (
    <DocumentPageHeader
      title="เพิ่มข้อมูลสินค้าใหม่"
      docNumber="PROD-NEW"
      subtitle="ลงทะเบียนข้อมูลสินค้า กำหนดรหัสสินค้า SKU บาร์โค้ด หมวดหมู่ และการควบคุมสต็อก"
      onBack={handleCancel}
      actions={
        <div className="flex flex-col items-end gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-2 flex-wrap justify-end">
            <PillButton variant="glass" onClick={handleCancel} disabled={submitting} className="h-9 px-5">
              ยกเลิก
            </PillButton>
            {sourceMode === "manual" && (
              <PillButton
                variant="primary"
                state={submitting && saveAndNext ? "pending" : "idle"}
                onClick={() => handleSubmit(true)}
                disabled={submitting}
                className="h-9 px-5"
                title="บันทึกแล้วเริ่มสินค้าตัวถัดไป โดยคงหมวด ยี่ห้อ หน่วย ภาษี ผู้ขาย และคลังไว้"
              >
                บันทึกและเพิ่มตัวถัดไป
              </PillButton>
            )}
            <PillButton variant="save" state={submitting && !saveAndNext ? "pending" : "idle"} onClick={() => handleSubmit(false)} disabled={submitting} className="h-9 px-6 shadow-neon-teal">
              <CheckCircle2 size={14} /> บันทึก
            </PillButton>
          </div>
          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end flex-wrap xl:flex-nowrap">
            {sourceMode === "manual" && (
              <div className="flex items-center gap-1.5 w-full sm:w-[230px] shrink-0" title="คัดลอกหมวด ยี่ห้อ หน่วย ราคา ผู้ขาย และการตั้งค่าจากสินค้าเดิม (ไม่คัดลอกรหัส บาร์โค้ด รูป และยอดยกมา)">
                <Copy size={14} className="text-nexus-teal shrink-0" />
                <SmartSelect
                  options={cloneOptions}
                  value={cloneSourceId}
                  onChange={(val) => { if (val) applyClone(val); }}
                  allowCustom={false}
                  placeholder="สร้างจากสินค้าเดิม..."
                  className="flex-1"
                />
              </div>
            )}
            <PillTabs
              tabs={[
                { id: "manual", label: "คีย์สินค้าเข้าระบบ", icon: <Package size={14} /> },
                { id: "po", label: "รับจากคำสั่งซื้อ", icon: <Truck size={14} /> }
              ]} 
              activeTab={sourceMode} 
              onTabChange={(tab: string) => tab === "po" ? router.push("/inventory/in/new") : setSourceMode(tab)}
            />
          </div>
        </div>
      }
    />
  );

  const warehouseOptions = warehouses?.map(wh => ({ value: wh.id, label: wh.name })) || [
    { value: "WH-01", label: "คลังสินค้าหลัก (WH-01)" }
  ];

  const supplierOptions = suppliers?.map(s => ({ value: s.id, label: s.name })) || [];

  const leftContent = (
    <div className="space-y-3.5 pr-1 pb-10">
      {sourceMode === "manual" ? (
        <div className="space-y-3.5">
          {/* ลำดับขั้นของฟอร์ม: คลิกเพื่อไปยังส่วน · จุดสี = กรอกแล้ว / ยังขาดช่องบังคับ / ไม่บังคับ */}
          <div className="sticky -top-4 xl:-top-6 z-30 flex items-center gap-1.5 flex-wrap bg-surface-1/95 backdrop-blur-xl border border-white/10 rounded-2xl px-2 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
            {sections.map((sec, i) => (
              <PillButton
                key={sec.id}
                variant="ghost"
                onClick={() => goToSection(sec.id)}
                className="h-8 px-3 normal-case tracking-normal font-semibold text-white/80 gap-1.5"
                title={sec.done ? "กรอกแล้ว" : sec.required ? "ยังขาดช่องบังคับ" : "ไม่บังคับ"}
              >
                <span className={cn("w-4 h-4 rounded-full flex items-center justify-center text-[11px] font-bold font-mono",
                  sec.done ? "bg-emerald-500/25 text-emerald-300" : sec.required ? "bg-rose-500/25 text-rose-300" : "bg-white/10 text-white/60")}>
                  {sec.done ? <CheckCircle2 size={11} /> : i + 1}
                </span>
                {sec.label}
              </PillButton>
            ))}
            <PillButton
              variant={showAdvanced ? "primary" : "glass"}
              onClick={toggleAdvanced}
              className="h-8 px-3 ml-auto normal-case tracking-normal font-semibold gap-1.5"
              title="ผังบัญชี มิติและน้ำหนัก หน่วยหลายระดับ ผู้ขายหลายราย การติดตาม สเปก และเอกสาร"
            >
              <Sliders size={12} />
              {showAdvanced ? "ซ่อนช่องขั้นสูง" : "แสดงช่องขั้นสูง"}
              {!showAdvanced && advancedFilled > 0 && <span className="text-[11px] font-mono text-nexus-teal">({advancedFilled})</span>}
            </PillButton>
          </div>

          {/* ROW 1: Card 1 (ซ้าย) & Card 2 (ขวา) */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5 items-start">
            {/* CARD 1: ข้อมูลหลัก หมวดหมู่ และผังบัญชี */}
            <FormCard
              id="sec-main"
              title="1. ข้อมูลหลัก หมวดหมู่ และผังบัญชี"
              icon={<Package size={15} />}
              accent="teal"
              className="scroll-mt-14"
              headerRight={
                <SmartScanner 
                  type="product_label"
                  buttonLabel="สแกนฉลาก"
                  onDataExtracted={(data) => {
                    setFormData(prev => ({
                      ...prev,
                      name: data.name || prev.name,
                      barcode: data.model || prev.barcode,
                    }));
                  }}
                />
              }
            >

              {/* BROW 1 & 2: รูปภาพสินค้า (สี่เหลี่ยมด้านเท่า สูงเท่ากับ 2 บรรทัด) | (รหัสสินค้า-ชื่อสินค้ามาตรฐาน) | (บาร์โค้ด-หมวดหมู่หลัก-หมวดหมู่ย่อย) */}
              <div className="flex gap-3 items-start">
                {/* ช่องใส่รูปภาพ (สี่เหลี่ยมด้านเท่า สูงเท่ากับ 2 บรรทัด = 104px) */}
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="w-[104px] h-[104px] aspect-square rounded-xl bg-white/[0.02] border border-dashed border-white/20 flex flex-col items-center justify-center text-white/30 hover:border-nexus-teal hover:text-nexus-teal cursor-pointer transition-colors shrink-0 overflow-hidden relative group"
                  title="แนบรูปสินค้า"
                >
                  {formData.imageUrl ? (
                    <>
                      <img src={formData.imageUrl} alt="รูปสินค้า" className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <span className="text-[11px] font-semibold uppercase text-white">เปลี่ยนรูป</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <Plus size={18} className="mb-0.5 text-nexus-teal" />
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/60">แนบรูป</span>
                    </>
                  )}
                </div>
                <input type="file" ref={fileInputRef} onChange={handleImageUpload} accept="image/*" className="hidden" />

                <div className="flex-1 min-w-0 space-y-2.5">
                  {/* บรรทัดที่ 1: รหัสสินค้า - ชื่อสินค้ามาตรฐาน */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                    <div className="sm:col-span-5 min-w-0" data-sku-field>
                      <Field label={skuManual ? "รหัสสินค้า (กำหนดเอง)" : skuSuggest && !skuSuggest.fallback ? `รหัสสินค้า (อ่านสเปก${skuSuggest.confidence === "low" ? " · ควรตรวจ" : ""})` : "รหัสสินค้า (เลขลำดับ)"} error={errors.sku}>
                        <div className="flex items-center gap-1">
                          <PillInput
                            value={formData.sku}
                            onChange={(e) => { setSkuManual(true); setFormData(prev => ({ ...prev, sku: e.target.value.toUpperCase().replace(/[^A-Z0-9._-]/g, "").slice(0, 40) })); }}
                            title={skuManual ? "รหัสที่พิมพ์เอง" : "ระบบตั้งจาก หมวด-ยี่ห้อ-รุ่น (พิมพ์แก้ได้) · รหัสจริงยืนยันตอนบันทึก ไม่ซ้ำในระบบ"}
                            aria-label="รหัสสินค้า"
                            className={cn("w-full h-8 px-3 rounded-full font-mono font-black text-center text-[12px] text-nexus-teal", skuSuggest?.confidence === "low" && !skuManual && "border-warning/50")}
                          />
                          {skuManual && (
                            <PillButton type="button" variant="glass" className="h-8 px-2 text-[11px] shrink-0" title="กลับไปใช้รหัสอัตโนมัติ" onClick={() => { setSkuManual(false); setErrors(prev => ({ ...prev, sku: "" })); }}>อัตโนมัติ</PillButton>
                          )}
                        </div>
                      </Field>
                    </div>
                    
                    <div id="field-product-name" className="sm:col-span-7 min-w-0">
                      <Field label="ชื่อสินค้ามาตรฐาน" required error={errors.name}>
                        <PillInput 
                          value={formData.name} 
                          onChange={(e) => {
                            setFormData(prev => ({ ...prev, name: e.target.value }));
                            if (errors.name) setErrors(prev => ({ ...prev, name: "" }));
                          }} 
                          className={cn("w-full h-8 px-3 rounded-full text-[12px]", errors.name && "border-danger focus:ring-danger")} 
                          placeholder="ระบุชื่อสินค้า ยี่ห้อ รุ่น และสเปก..." 
                        />
                        <SpellHint value={formData.name} onFix={(v) => setFormData(prev => ({ ...prev, name: v }))} />
                      </Field>
                    </div>
                  </div>

                  {/* บรรทัดที่ 2: บาร์โค้ด - หมวดหมู่หลัก - (หมวดหมู่ย่อย) */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                    <div className={cn("min-w-0", showSubCategory || formData.subCategory ? "sm:col-span-4" : "sm:col-span-5")}>
                      <Field label="บาร์โค้ด" error={errors.barcode || (barcodeConflict ? `ซ้ำกับ ${barcodeConflict}` : undefined)}>
                        <PillInput
                          value={formData.barcode}
                          onChange={(e) => setFormData(prev => ({ ...prev, barcode: e.target.value }))} 
                          className="w-full h-8 px-3 rounded-full font-mono text-center text-[12px] placeholder:text-center" 
                          placeholder="สแกนบาร์โค้ด..." 
                        />
                      </Field>
                    </div>

                    {showSubCategory || formData.subCategory ? (
                      <>
                        <div id="field-product-category" className="sm:col-span-4 min-w-0">
                          <Field label="หมวดหมู่หลัก" required error={errors.category}>
                            <SmartSelect
                              options={categoriesList}
                              value={formData.category}
                              onChange={(val) => {
                                setFormData(prev => ({ ...prev, category: val }));
                                if (errors.category) setErrors(prev => ({ ...prev, category: "" }));
                              }}
                              onCreateOption={handleCreateCategory}
                              placeholder="เลือกหมวดหมู่..."
                            />
                          </Field>
                        </div>

                        <div className="sm:col-span-4 min-w-0">
                          <Field label="หมวดหมู่ย่อย">
                            <div className="relative">
                              <PillInput
                                value={formData.subCategory}
                                onChange={(e) => setFormData(prev => ({ ...prev, subCategory: e.target.value }))}
                                placeholder="ระบุหมวดหมู่ย่อย..."
                                className="w-full h-8 px-3 pr-7 rounded-full text-[12px]"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  setShowSubCategory(false);
                                  setFormData(prev => ({ ...prev, subCategory: "" }));
                                }}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-rose-400 p-0.5 transition-colors"
                                title="ซ่อนหมวดหมู่ย่อย"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          </Field>
                        </div>
                      </>
                    ) : (
                      <div className="sm:col-span-7 flex items-start gap-2 min-w-0">
                        <div id="field-product-category" className="flex-1 min-w-0">
                          <Field label="หมวดหมู่หลัก" required error={errors.category}>
                            <SmartSelect
                              options={categoriesList}
                              value={formData.category}
                              onChange={(val) => {
                                setFormData(prev => ({ ...prev, category: val }));
                                if (errors.category) setErrors(prev => ({ ...prev, category: "" }));
                              }}
                              onCreateOption={handleCreateCategory}
                              placeholder="เลือกหมวดหมู่..."
                            />
                          </Field>
                        </div>
                        <div data-field-action-align="" className="pt-[22px] shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowSubCategory(true)}
                            title="เพิ่มหมวดหมู่ย่อย"
                            className="group/btn relative w-8 h-8 rounded-full bg-white/[0.04] border border-white/10 hover:bg-nexus-teal/10 hover:border-nexus-teal/40 hover:text-nexus-teal text-white/60 transition-all flex items-center justify-center shrink-0"
                          >
                            <Plus size={14} />
                            <span className="absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 hidden group-hover/btn:flex items-center bg-gray-900/95 text-white text-[11px] font-medium px-2 py-1 rounded-md shadow-xl border border-white/10 whitespace-nowrap z-50 pointer-events-none animate-in fade-in duration-150">
                              เพิ่มหมวดหมู่ย่อย
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* อาจซ้ำกับสินค้าเดิม: เปิดดูในแท็บใหม่ได้ ไม่บล็อกการบันทึก */}
              {similarProducts.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 space-y-1">
                  <p className="text-[12px] font-bold text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle size={12} /> อาจซ้ำกับสินค้าที่มีอยู่ — ตรวจก่อนบันทึก
                  </p>
                  {similarProducts.map((p) => (
                    <a key={p.id} href={`/inventory/${p.id}`} target="_blank" rel="noreferrer"
                      className="flex items-center gap-2 text-[12px] text-white/85 hover:text-white rounded-lg px-1.5 py-0.5 hover:bg-white/5 min-w-0">
                      <span className="font-mono text-nexus-teal shrink-0">{p.sku || "—"}</span>
                      <span className="truncate flex-1">{p.name}</span>
                      <span className="text-[11px] text-amber-300 shrink-0">{p.reason}</span>
                    </a>
                  ))}
                </div>
              )}

              {/* BROW 3: ยี่ห้อ - รุ่นหลัก - รุ่นย่อย / ซีรีส์ */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-start">
                <div className="min-w-0">
                  <Field label="ยี่ห้อ">
                    <SmartSelect
                      options={brandOptions}
                      value={formData.brand}
                      onChange={(val) => setFormData(prev => ({ ...prev, brand: val }))}
                      onCreateOption={handleCreateBrand}
                      placeholder="เลือกยี่ห้อ..."
                    />
                  </Field>
                </div>

                <div className="min-w-0">
                  <Field label="รุ่นหลัก">
                    <PillInput
                      value={formData.model}
                      onChange={(e) => setFormData(prev => ({ ...prev, model: e.target.value }))}
                      placeholder="ระบุรุ่นหลัก..."
                    />
                  </Field>
                </div>

                <div className="min-w-0">
                  <Field label="รุ่นย่อย / ซีรีส์">
                    <PillInput
                      value={formData.subModel}
                      onChange={(e) => setFormData(prev => ({ ...prev, subModel: e.target.value }))}
                      placeholder="ระบุรุ่นย่อย..."
                    />
                  </Field>
                </div>
              </div>

              {/* BROW 4: ประเภทสินค้า - ประเภทภาษี - สถานะการจำหน่าย (วงจรชีวิตสินค้า) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-start">
                <div className="min-w-0">
                  <Field label="ประเภทสินค้า">
                    <SmartSelect
                      options={productTypeOptions}
                      value={formData.productType}
                      onChange={handleProductTypeChange}
                      placeholder="ประเภท..."
                    />
                  </Field>
                </div>

                <div className="min-w-0">
                  <Field label="ประเภทภาษี">
                    <SmartSelect
                      noUsageSort
                      options={taxTypeOptions}
                      value={formData.taxType}
                      onChange={(val) => setFormData(prev => ({ ...prev, taxType: val }))}
                      placeholder="เลือกภาษี..."
                    />
                  </Field>
                </div>

                <div className="min-w-0">
                  <Field label="สถานะการจำหน่าย">
                    <SmartSelect
                      noUsageSort
                      options={lifecycleStatusOptions}
                      value={formData.lifecycleStatus}
                      onChange={(val) => setFormData(prev => ({ ...prev, lifecycleStatus: val }))}
                      placeholder="เลือกสถานะ..."
                    />
                  </Field>
                </div>
              </div>
              {formData.productType === "SERVICE" && (
                <p className="text-[12px] text-nexus-teal/90 leading-relaxed" data-service-hint>
                  งานบริการ/งานติดตั้ง: บันทึกแล้วระบบพาไปหน้าสินค้านี้ — ใส่วัสดุ (ดึงจากรายการสินค้า) และค่าแรงต่อ 1 หน่วยงานได้ที่การ์ด &quot;สูตรงานบริการ&quot;
                  เวลาเลือกงานนี้ในใบเสนอราคา ระบบคิดต้นทุนจากวัสดุ + ค่าแรง และตัดวัสดุตอนส่งของ/เบิกงาน
                  {" "}<Link href="/inventory/services/new" className="underline font-bold">หรือใช้หน้าสร้างงานบริการ (ทำครบในหน้าเดียว)</Link>
                </p>
              )}

              {/* BROW 5: การผูกผังบัญชี (ขั้นสูง — ว่างไว้ใช้ค่าตั้งต้นตามประเภทสินค้า) */}
              {showAdvanced && <div className="pt-2 border-t border-white/5 space-y-2">
                <h6 className="text-[11px] font-bold uppercase text-nexus-teal tracking-wider">การผูกผังบัญชี</h6>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-black/40 p-2.5 rounded-xl border border-white/5 items-start">
                  <div className="min-w-0">
                    <Field label="บัญชีรายได้">
                      <SmartSelect
                        options={glIncomeOptions}
                        value={formData.glIncomeAccount}
                        onChange={(val) => setFormData(prev => ({ ...prev, glIncomeAccount: val }))}
                        placeholder="รายได้..."
                      />
                    </Field>
                  </div>

                  <div className="min-w-0">
                    <Field label="บัญชีต้นทุน">
                      <SmartSelect
                        options={glCogsOptions}
                        value={formData.glCogsAccount}
                        onChange={(val) => setFormData(prev => ({ ...prev, glCogsAccount: val }))}
                        placeholder="ต้นทุน..."
                      />
                    </Field>
                  </div>

                  <div className="min-w-0">
                    <Field label="บัญชีคลังสินค้า">
                      <SmartSelect
                        options={glInventoryOptions}
                        value={formData.glInventoryAccount}
                        onChange={(val) => setFormData(prev => ({ ...prev, glInventoryAccount: val }))}
                        placeholder="คลัง..."
                      />
                    </Field>
                  </div>
                </div>
              </div>}
            </FormCard>

            {/* CARD 2: ราคาและอัตรากำไร */}
            <FormCard id="sec-price" title="2. ราคาและอัตรากำไร" icon={<DollarSign size={15} />} accent="blue" className="scroll-mt-14">

              <div className="space-y-2.5">
                {unitResetNotice && isServiceProduct && (
                  <div
                    role="status"
                    className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 flex items-start justify-between gap-2 text-[12px] text-amber-200"
                  >
                    <span className="flex items-start gap-2 min-w-0">
                      <AlertTriangle size={14} className="text-amber-300 shrink-0 mt-0.5" />
                      <span className="leading-relaxed break-words">
                        หน่วยที่ใช้คิดราคาเปลี่ยนเป็น &quot;{priceUnitLabel}&quot; แล้ว — ล้างราคา ระดับสต็อก และราคาผู้ขายเดิมออก กรุณากรอกใหม่ตามหน่วยใหม่
                      </span>
                    </span>
                    <PillButton
                      type="button"
                      variant="ghost"
                      onClick={() => setUnitResetNotice(false)}
                      className="h-8 w-8 p-0 text-amber-200/70 hover:text-amber-100 shrink-0"
                      aria-label="ปิดข้อความแจ้งเตือน"
                    >
                      <X size={13} />
                    </PillButton>
                  </div>
                )}
                {/* บรรทัดที่ 1: ราคาต้นทุนเฉลี่ย - ราคาขายหน้าร้าน - GP หน้าร้าน (%) */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                  <div id="field-product-cost" className="sm:col-span-4 min-w-0">
                    <FormField
                      label={`ราคาต้นทุนเฉลี่ย (บาท/${priceUnitLabel})`}
                      required
                      error={errors.cost}
                    >
                      {multiUnitActive ? (
                        <StepperInput
                          value={cleanUnitPricing?.mainCost ?? null}
                          onChange={handleMainCostChange}
                          className="text-danger font-black"
                        />
                      ) : (
                        <StepperInput
                          value={formData.cost}
                          onChange={(val) => handleCostChange(Number(val) || 0)}
                          className="text-danger font-black"
                        />
                      )}
                    </FormField>
                  </div>
                  
                  <div id="field-product-price" className="sm:col-span-5 min-w-0">
                    <FormField
                      label={`ราคาขายหน้าร้าน (บาท/${priceUnitLabel})`}
                      required
                      error={errors.price}
                    >
                      {multiUnitActive ? (
                        <StepperInput
                          value={displayRetailPrice > 0 ? displayRetailPrice : null}
                          onChange={handleMainPriceChange}
                          className="text-nexus-teal font-black"
                        />
                      ) : (
                        <StepperInput
                          value={formData.price}
                          onChange={(val) => handlePriceChange(Number(val) || 0)}
                          className="text-nexus-teal font-black"
                        />
                      )}
                    </FormField>
                  </div>

                  <div className="sm:col-span-3 min-w-0">
                    <FormField label="GP หน้าร้าน (%)">
                      <GpPercentInput
                        cost={displayCost}
                        price={displayRetailPrice}
                        onApplyPrice={(next) => (multiUnitActive ? handleMainPriceChange(next) : handlePriceChange(next))}
                        ariaLabel="GP หน้าร้าน (%)"
                      />
                    </FormField>
                  </div>
                </div>

                {/* บรรทัดที่ 2: ราคาขายส่ง B2B - ราคาขายโครงการ - GP โครงการ (%) */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                  <div className="sm:col-span-4 min-w-0">
                    <Field label={`ราคาขายส่ง B2B (บาท/${priceUnitLabel})`}>
                      <StepperInput 
                        value={formData.priceWholesale} 
                        onChange={(val) => setFormData(prev => ({ ...prev, priceWholesale: Number(val) || 0 }))} 
                        className="text-indigo-400 font-black" 
                      />
                    </Field>
                  </div>

                  <div className="sm:col-span-5 min-w-0">
                    <Field label={`ราคาขายโครงการ (บาท/${priceUnitLabel})`}>
                      <StepperInput 
                        value={formData.priceProject} 
                        onChange={(val) => handleProjectPriceChange(Number(val) || 0)} 
                        className="text-cyan-400 font-black" 
                      />
                    </Field>
                  </div>

                  <div className="sm:col-span-3 min-w-0">
                    <FormField label="GP โครงการ (%)">
                      <GpPercentInput
                        cost={displayCost}
                        price={formData.priceProject}
                        onApplyPrice={handleProjectPriceChange}
                        ariaLabel="GP โครงการ (%)"
                      />
                    </FormField>
                  </div>
                </div>

                {/* บรรทัดที่ 3: ราคาควบคุมขายต่ำสุด */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                  <div className="sm:col-span-4 min-w-0">
                    <Field label={`ราคาควบคุมขายต่ำสุด (บาท/${priceUnitLabel})`}>
                      <StepperInput 
                        value={formData.minimumFloorPrice} 
                        onChange={(val) => setFormData(prev => ({ ...prev, minimumFloorPrice: Number(val) || 0 }))} 
                        className="text-rose-400 font-black" 
                      />
                    </Field>
                  </div>
                </div>

                {/* กำไรขั้นต้นเทียบเกณฑ์ GP ของบริษัท (เดียวกับใบเสนอราคา) */}
                <div className="pt-2 border-t border-white/5 px-1 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-[12px] font-bold text-white/60 uppercase tracking-wide">กำไรขั้นต้นหน้าร้าน</span>
                    <span className={cn("text-[14px] font-bold font-mono", MARGIN_TEXT[posMargin.level])}>
                      ฿{posMargin.profit.toLocaleString()} <span className="text-[12px]">({posMargin.percent}%)</span>
                    </span>
                  </div>
                  <div className="relative w-full h-1.5 rounded-full bg-white/10">
                    <div className={cn("h-full rounded-full transition-all duration-300", MARGIN_BAR[posMargin.level])} style={{ width: `${Math.min(Math.max(posMargin.percent, 0), 100)}%` }} />
                    <div className="absolute -top-0.5 w-0.5 h-2.5 bg-white/70 rounded-full" style={{ left: `${Math.min(Math.max(minGp, 0), 100)}%` }} title={`เกณฑ์ GP ขั้นต่ำ ${minGp}%`} />
                  </div>
                  <div className="flex justify-between items-center gap-2 flex-wrap">
                    <span className={cn("text-[11px] font-semibold flex items-center gap-1", MARGIN_TEXT[posMargin.level])}>
                      {posMargin.level === "loss" ? <><AlertTriangle size={11} /> ราคาขายต่ำกว่าต้นทุน</>
                        : posMargin.level === "low" ? <><AlertTriangle size={11} /> ต่ำกว่าเกณฑ์ GP {minGp}% (ใบเสนอราคาต้องขออนุมัติ)</>
                        : posMargin.level === "ok" ? <><CheckCircle2 size={11} /> ผ่านเกณฑ์ GP {minGp}%</>
                        : <span className="text-white/60">ใส่ราคาขายเพื่อดูกำไร · เกณฑ์ GP {minGp}%</span>}
                    </span>
                    {otherMargins.length > 0 && (
                      <span className="flex items-center gap-2 text-[11px] font-mono">
                        {otherMargins.map((m) => (
                          <span key={m.label} className={MARGIN_TEXT[m.level]} title={`กำไร ฿${m.profit.toLocaleString()}`}>
                            <span className="text-white/60 font-sans">{m.label}</span> {m.percent}%
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </FormCard>
          </div>

          {/* ROW 2: Card 3 (ซ้าย) & Card 4 (ขวา) */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5 items-start">
            {/* CARD 3: คลังจัดเก็บ และหน่วยนับ */}
            <FormCard
              id="sec-stock"
              title="3. คลังจัดเก็บ และหน่วยนับ"
              icon={<Boxes size={15} />}
              accent="purple"
              className={cn("scroll-mt-14", multiUnitActive && "xl:col-span-2")}
            >

              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
                  <div id="field-product-warehouse" className="min-w-0">
                    <Field label="คลังสินค้า" required={openingMovement.quantity > 0} error={errors.warehouseId}>
                      <SmartSelect
                        options={warehouseOptions}
                        value={formData.warehouseId}
                        onChange={(val) => {
                          setFormData(prev => ({ ...prev, warehouseId: val, rackLocation: "" }));
                          if (errors.warehouseId) setErrors(prev => ({ ...prev, warehouseId: "" }));
                        }}
                        placeholder="เลือกคลังสินค้า..."
                      />
                    </Field>
                  </div>

                  <div className="min-w-0">
                    <Field label="พิกัดจัดเก็บ">
                      <div className="flex items-center gap-1.5">
                        <PillInput 
                          value={formData.rackLocation} 
                          onChange={(e) => setFormData(prev => ({ ...prev, rackLocation: e.target.value }))} 
                          placeholder="พิกัด..." 
                          className="flex-1 h-8 px-3.5 rounded-full font-mono font-bold text-nexus-teal text-[12px]" 
                        />
                        <PillButton 
                          type="button"
                          variant="glass" 
                          onClick={() => setShow3DPicker(true)} 
                          className="px-3 h-8 rounded-full hover:text-nexus-teal hover:border-nexus-teal/30 flex items-center gap-1 text-[11px] shrink-0"
                        >
                          <MapPin size={12} className="text-nexus-teal" />
                          <span>พิกัด 3D</span>
                        </PillButton>
                      </div>
                    </Field>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <h6 className="text-[11px] font-bold uppercase text-nexus-teal tracking-wider">
                      {multiUnitActive ? "หน่วยสินค้าหลายขนาดและตารางราคา" : "หน่วยนับแปลงค่า"}
                    </h6>
                    {!isServiceProduct && (
                      <PillCheckbox
                        label="เปิดใช้สินค้าหลายหน่วย (เช่น ขด→เมตร, ลัง→กล่อง→แพ็ค→หัว)"
                        checked={multiUnit}
                        onChange={(e) => handleToggleMultiUnit(e.target.checked)}
                      />
                    )}
                  </div>

                  {unitResetNotice && !isServiceProduct && (
                    <div
                      role="status"
                      className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 flex items-start justify-between gap-2 text-[12px] text-amber-200"
                    >
                      <span className="flex items-start gap-2 min-w-0">
                        <AlertTriangle size={14} className="text-amber-300 shrink-0 mt-0.5" />
                        <span className="leading-relaxed break-words">
                          หน่วยที่ใช้คิดราคาเปลี่ยนเป็น &quot;{priceUnitLabel}&quot; แล้ว — ล้างราคา ระดับสต็อก และราคาผู้ขายเดิมออก กรุณากรอกใหม่ตามหน่วยใหม่
                        </span>
                      </span>
                      <PillButton
                        type="button"
                        variant="ghost"
                        onClick={() => setUnitResetNotice(false)}
                        className="h-8 w-8 p-0 text-amber-200/70 hover:text-amber-100 shrink-0"
                        aria-label="ปิดข้อความแจ้งเตือน"
                      >
                        <X size={13} />
                      </PillButton>
                    </div>
                  )}

                  {multiUnitActive ? (
                    <div className="space-y-2" data-new-product-units-editor>
                      <ProductUnitsEditor
                        draft={unitsDraft}
                        onChange={handleUnitsDraftChange}
                        readOnly={submitting}
                      />
                      {errors.units && (
                        <p className="text-[12px] font-semibold text-danger flex items-center gap-1.5">
                          <AlertTriangle size={13} className="shrink-0" />
                          <span>{errors.units}</span>
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_96px_minmax(0,1fr)] gap-2.5 bg-black/40 p-3 rounded-xl border border-white/5 items-start">
                      <div className="min-w-0">
                        <Field label="หน่วยจัดเก็บ">
                          <SmartSelect
                            usageKey="package-unit"
                            options={uomOptions}
                            value={formData.packageUnit}
                            onChange={(val) => setFormData(prev => ({ ...prev, packageUnit: val }))}
                            onCreateOption={(val) => {
                              handleCreateUom(val);
                              setFormData(prev => ({ ...prev, packageUnit: val }));
                            }}
                            placeholder="หน่วย..."
                          />
                        </Field>
                      </div>
                      
                      <div className="min-w-0">
                        <Field label="อัตรา">
                          <StepperInput 
                            value={formData.conversionRate} 
                            onChange={(val) => setFormData(prev => ({ ...prev, conversionRate: val }))} 
                            className="text-center text-nexus-teal font-bold" 
                          />
                        </Field>
                      </div>
                      
                      <div className="min-w-0">
                        <Field label="หน่วยขาย">
                          <SmartSelect
                            usageKey="base-unit"
                            options={uomOptions}
                            value={formData.baseUnit}
                            onChange={(val) => setFormData(prev => ({ ...prev, baseUnit: val }))}
                            onCreateOption={(val) => {
                              handleCreateUom(val);
                              setFormData(prev => ({ ...prev, baseUnit: val }));
                            }}
                            placeholder="หน่วย..."
                          />
                        </Field>
                      </div>
                    </div>
                  )}
                </div>

                {/* น้ำหนักและขนาด (ขั้นสูง) */}
                {showAdvanced && <div className="pt-2 border-t border-white/5 space-y-2">
                  <h6 className="text-[11px] font-bold uppercase text-nexus-teal tracking-wider">มิติและน้ำหนัก</h6>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-black/40 p-3 rounded-xl border border-white/5 items-start">
                    <div className="min-w-0">
                      <Field label="น้ำหนัก (กก.)">
                        <StepperInput 
                          value={formData.weightKg} 
                          placeholder="0.00"
                          step={0.1}
                          onChange={(val) => setFormData(prev => ({ ...prev, weightKg: val }))} 
                        />
                      </Field>
                    </div>
                    <div className="min-w-0">
                      <Field label="กว้าง (ซม.)">
                        <StepperInput 
                          value={formData.dimensionW} 
                          placeholder="0.0"
                          step={0.5}
                          onChange={(val) => setFormData(prev => ({ ...prev, dimensionW: val }))} 
                        />
                      </Field>
                    </div>
                    <div className="min-w-0">
                      <Field label="ยาว (ซม.)">
                        <StepperInput 
                          value={formData.dimensionL} 
                          placeholder="0.0"
                          step={0.5}
                          onChange={(val) => setFormData(prev => ({ ...prev, dimensionL: val }))} 
                        />
                      </Field>
                    </div>
                    <div className="min-w-0">
                      <Field label="สูง (ซม.)">
                        <StepperInput 
                          value={formData.dimensionH} 
                          placeholder="0.0"
                          step={0.5}
                          onChange={(val) => setFormData(prev => ({ ...prev, dimensionH: val }))} 
                        />
                      </Field>
                    </div>
                  </div>
                </div>}
              </div>
            </FormCard>

            {/* CARD 4: การจัดซื้อ และการควบคุมสต๊อก */}
            <FormCard
              id="sec-purchase"
              title="4. การจัดซื้อ และควบคุมสต๊อก"
              icon={<Truck size={15} />}
              accent="amber"
              className={cn("scroll-mt-14", multiUnitActive && "xl:col-span-2")}
            >

              <div className="space-y-2.5">
                <div className="w-full">
                  <Field label="ผู้จำหน่ายหลัก">
                    <SmartSelect
                      options={supplierOptions}
                      value={formData.supplierId}
                      onChange={(val) => setFormData(prev => ({ ...prev, supplierId: val }))}
                      placeholder="เลือกผู้จำหน่าย..."
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
                  <div className="min-w-0">
                    <Field label="รหัสซัพพลายเออร์">
                      <PillInput 
                        value={formData.supplierSku} 
                        onChange={(e) => setFormData(prev => ({ ...prev, supplierSku: e.target.value }))} 
                        placeholder="รหัสซัพฯ..." 
                        className="w-full h-8 px-4 rounded-full font-mono text-center placeholder:text-center text-[12px]"
                      />
                    </Field>
                  </div>

                  <div className="min-w-0">
                    <Field label="รหัสพาร์ท MPN">
                      <PillInput 
                        value={formData.mpn} 
                        onChange={(e) => setFormData(prev => ({ ...prev, mpn: e.target.value }))} 
                        placeholder="MPN..." 
                        className="w-full h-8 px-4 rounded-full font-mono text-center placeholder:text-center text-[12px]"
                      />
                    </Field>
                  </div>
                </div>

                <div className={cn("grid grid-cols-1 gap-2.5 items-start", multiUnitActive ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-2")}>
                  <div className="min-w-0">
                    <Field label="รอสินค้า (วัน)">
                      <StepperInput 
                        value={formData.leadTimeDays} 
                        placeholder="ระบุวัน"
                        onChange={(val) => setFormData(prev => ({ ...prev, leadTimeDays: val }))} 
                        className="font-bold"
                      />
                    </Field>
                  </div>

                  {multiUnitActive && (
                    <div className="min-w-0">
                      <Field label="หน่วยยอดยกมา">
                        <PillSelect
                          noUsageSort
                          value={effectiveOpeningUnit}
                          onChange={(e) => setOpeningUnit(e.target.value)}
                          aria-label="หน่วยยอดยกมา"
                          className="h-9"
                        >
                          {[...unitChain].reverse().map((l) => (
                            <option key={l.unit} value={l.unit}>
                              {l.unit}
                            </option>
                          ))}
                        </PillSelect>
                      </Field>
                    </div>
                  )}

                  <div className="min-w-0">
                    <Field label={`จำนวนยอดยกมา (${multiUnitActive ? effectiveOpeningUnit : (formData.packageUnit || effectiveBaseUnit)})`} error={errors.qty}>
                      <StepperInput 
                        value={formData.qty} 
                        placeholder="0 (ทางเลือก)"
                        onChange={(val) => setFormData(prev => ({ ...prev, qty: val }))} 
                        className="font-bold text-nexus-teal" 
                      />
                    </Field>
                  </div>

                  {multiUnitActive && (
                    <div className="min-w-0">
                      <FormField
                        label={`ต้นทุนยกมา (บาท/${effectiveOpeningUnit})`}
                        error={errors.openingUnitCost}
                        hint="เว้นว่างเพื่อใช้ต้นทุนจริงจากตารางหน่วย"
                      >
                        <PillInput
                          type="text"
                          inputMode="decimal"
                          value={openingUnitCostText}
                          onChange={(e) => {
                            setOpeningUnitCostText(e.target.value);
                            if (errors.openingUnitCost) setErrors((prev) => ({ ...prev, openingUnitCost: "" }));
                          }}
                          placeholder={(() => {
                            if (
                              cleanUnitPricing?.mainCost !== null &&
                              cleanUnitPricing?.mainCost !== undefined &&
                              effectiveOpeningUnit === (cleanUnitPricing.mainUnit || "")
                            ) {
                              return fmtCost(cleanUnitPricing.mainCost);
                            }
                            if (effectiveOpeningUnit === effectiveBaseUnit) {
                              return fmtCost(baseUnitCostExact);
                            }
                            const exact = unitRows.find((r) => r.unit === effectiveOpeningUnit)?.costExact;
                            if (exact != null) return fmtCost(exact);
                            return "ใช้ต้นทุนต่อหน่วยเล็กสุด";
                          })()}
                          className="w-full h-9 px-3.5 text-right font-mono font-bold text-danger"
                        />
                      </FormField>
                    </div>
                  )}
                </div>

                {multiUnitActive && openingMovement.quantity > 0 && (() => {
                  const openingPacksDisplay = packsText(openingMovement.quantity, unitChain, mainUnit.unit, settings.locale);
                  const openingBaseDisplay = `${openingMovement.quantity.toLocaleString(settings.locale, { maximumFractionDigits: 4 })} ${effectiveBaseUnit}`;
                  return (
                    <div className="rounded-xl border border-nexus-teal/25 bg-nexus-teal/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className="text-white/70" title={openingPacksDisplay !== openingBaseDisplay ? openingBaseDisplay : undefined}>
                        รับเข้าสต็อก:{" "}
                        <span className="font-mono font-bold text-nexus-teal">
                          {openingPacksDisplay}
                        </span>
                        {openingPacksDisplay !== openingBaseDisplay && (
                          <span className="text-white/45 font-mono ml-1.5">({openingBaseDisplay})</span>
                        )}
                      </span>
                      <span className="text-white/70">
                        ต้นทุนสต็อก:{" "}
                        <span className="font-mono font-bold text-white">
                          ฿{fmtCost(openingMovement.unitCost)}/{effectiveBaseUnit}
                        </span>{" "}
                        · มูลค่า{" "}
                        <span className="font-mono font-bold text-nexus-teal">
                          ฿{formatAmount(lineTotal(openingMovement.quantity, openingMovement.unitCost), settings.locale)}
                        </span>
                      </span>
                    </div>
                  );
                })()}

                {showAdvanced && <SupplierMatrix
                  supplierConfig={formData.supplierConfig}
                  suppliersList={supplierOptions}
                  multiUnit={multiUnitActive}
                  costUnit={mainUnit.unit}
                  onChange={(supplierConfig) => setFormData(prev => ({ ...prev, supplierConfig }))}
                />}

                {(() => {
                  const chainUnitNames = [...unitChain].reverse().map((l) => l.unit);
                  const reorderUnitVal = stockLevelUnits.reorderPoint.trim() || mainUnit.unit;
                  const minUnitVal = stockLevelUnits.minStock.trim() || mainUnit.unit;
                  const maxUnitVal = stockLevelUnits.maxStock.trim() || mainUnit.unit;
                  const reorderUnitErr = multiUnitActive
                    ? resolveStockLevelBase(formData.reorderPoint, stockLevelUnits.reorderPoint, true, unitChain, mainUnit.unit).unitError
                    : undefined;
                  const minUnitErr = multiUnitActive
                    ? resolveStockLevelBase(formData.minStock, stockLevelUnits.minStock, true, unitChain, mainUnit.unit).unitError
                    : undefined;
                  const maxUnitErr = multiUnitActive
                    ? resolveStockLevelBase(formData.maxStock, stockLevelUnits.maxStock, true, unitChain, mainUnit.unit).unitError
                    : undefined;
                  const renderUnitSelect = (
                    fieldKey: "reorderPoint" | "minStock" | "maxStock",
                    currentVal: string,
                    ariaLabel: string
                  ) => {
                    const orphaned = Boolean(currentVal && !chainUnitNames.includes(currentVal));
                    return (
                      <PillSelect
                        noUsageSort
                        value={currentVal}
                        onChange={(e) => {
                          setStockLevelUnits((prev) => ({ ...prev, [fieldKey]: e.target.value }));
                          setErrors((prev) => ({ ...prev, reorderPoint: "", minStock: "", maxStock: "" }));
                        }}
                        aria-label={ariaLabel}
                        className="w-24 shrink-0"
                      >
                        {orphaned && (
                          <option value={currentVal}>{currentVal} (ไม่อยู่ในสาย)</option>
                        )}
                        {chainUnitNames.map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </PillSelect>
                    );
                  };
                  return (
                    <div className="pt-2 border-t border-white/5 space-y-2">
                      <h6 className="text-[11px] font-bold uppercase text-nexus-teal tracking-wider">
                        ระดับสต๊อกสินค้า{multiUnitActive ? "" : ` (${effectiveBaseUnit})`}
                      </h6>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-black/40 p-3 rounded-xl border border-white/5 items-start">
                        <div className="min-w-0">
                          <Field
                            label={multiUnitActive ? "จุดสั่งซื้อ" : `จุดสั่งซื้อ (${effectiveBaseUnit})`}
                            error={errors.reorderPoint || reorderUnitErr}
                          >
                            {multiUnitActive ? (
                              <div className="flex items-center gap-1.5">
                                <div className="flex-1 min-w-0">
                                  <StepperInput
                                    value={formData.reorderPoint}
                                    placeholder="0"
                                    onChange={(val) => {
                                      setFormData(prev => ({ ...prev, reorderPoint: val }));
                                      if (errors.reorderPoint) setErrors(prev => ({ ...prev, reorderPoint: "", minStock: "", maxStock: "" }));
                                    }}
                                    className="text-amber-400 font-bold"
                                  />
                                </div>
                                {renderUnitSelect("reorderPoint", reorderUnitVal, "หน่วยจุดสั่งซื้อ")}
                              </div>
                            ) : (
                              <StepperInput 
                                value={formData.reorderPoint} 
                                placeholder="0"
                                onChange={(val) => {
                                  setFormData(prev => ({ ...prev, reorderPoint: val }));
                                  if (errors.reorderPoint) setErrors(prev => ({ ...prev, reorderPoint: "", minStock: "", maxStock: "" }));
                                }} 
                                className="text-amber-400 font-bold"
                              />
                            )}
                          </Field>
                        </div>

                        <div className="min-w-0">
                          <Field
                            label={multiUnitActive ? "ขั้นต่ำ" : `ขั้นต่ำ (${effectiveBaseUnit})`}
                            error={errors.minStock || minUnitErr}
                          >
                            {multiUnitActive ? (
                              <div className="flex items-center gap-1.5">
                                <div className="flex-1 min-w-0">
                                  <StepperInput
                                    value={formData.minStock}
                                    placeholder="0"
                                    onChange={(val) => {
                                      setFormData(prev => ({ ...prev, minStock: val }));
                                      if (errors.minStock) setErrors(prev => ({ ...prev, minStock: "", reorderPoint: "", maxStock: "" }));
                                    }}
                                    className="text-rose-400 font-bold"
                                  />
                                </div>
                                {renderUnitSelect("minStock", minUnitVal, "หน่วยสต็อกขั้นต่ำ")}
                              </div>
                            ) : (
                              <StepperInput 
                                value={formData.minStock} 
                                placeholder="0"
                                onChange={(val) => {
                                  setFormData(prev => ({ ...prev, minStock: val }));
                                  if (errors.minStock) setErrors(prev => ({ ...prev, minStock: "", reorderPoint: "", maxStock: "" }));
                                }} 
                                className="text-rose-400 font-bold"
                              />
                            )}
                          </Field>
                        </div>

                        <div className="min-w-0">
                          <Field
                            label={multiUnitActive ? "สูงสุด" : `สูงสุด (${effectiveBaseUnit})`}
                            error={errors.maxStock || maxUnitErr}
                          >
                            {multiUnitActive ? (
                              <div className="flex items-center gap-1.5">
                                <div className="flex-1 min-w-0">
                                  <StepperInput
                                    value={formData.maxStock}
                                    placeholder="0"
                                    onChange={(val) => {
                                      setFormData(prev => ({ ...prev, maxStock: val }));
                                      if (errors.maxStock) setErrors(prev => ({ ...prev, maxStock: "", reorderPoint: "", minStock: "" }));
                                    }}
                                    className="text-emerald-400 font-bold"
                                  />
                                </div>
                                {renderUnitSelect("maxStock", maxUnitVal, "หน่วยสต็อกสูงสุด")}
                              </div>
                            ) : (
                              <StepperInput 
                                value={formData.maxStock} 
                                placeholder="0"
                                onChange={(val) => {
                                  setFormData(prev => ({ ...prev, maxStock: val }));
                                  if (errors.maxStock) setErrors(prev => ({ ...prev, maxStock: "", reorderPoint: "", minStock: "" }));
                                }} 
                                className="text-emerald-400 font-bold"
                              />
                            )}
                          </Field>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </FormCard>
          </div>

          {/* ROW 3: Card 5 (แถวล่างสุด - เต็มความกว้าง) — ช่องขั้นสูง */}
          {showAdvanced && (
          <FormCard id="sec-advanced" title="5. การติดตาม สเปก และเอกสาร" icon={<Sliders size={15} />} accent="emerald" className="scroll-mt-14">
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-4 bg-black/40 p-2.5 rounded-xl border border-white/5 justify-between">
                <PillCheckbox
                  label="คุม S/N"
                  checked={formData.isSerialized}
                  onChange={(e) => setFormData(prev => ({ ...prev, isSerialized: e.target.checked }))}
                />
                <PillCheckbox
                  label="คุมล็อต"
                  checked={formData.isBatchTracked}
                  onChange={(e) => setFormData(prev => ({ ...prev, isBatchTracked: e.target.checked }))}
                />
                <PillCheckbox
                  label="คุมหมดอายุ"
                  checked={formData.isExpiryTracked}
                  onChange={(e) => setFormData(prev => ({ ...prev, isExpiryTracked: e.target.checked }))}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-start">
                <Field label={`หมายเลขซีเรียล${serialList.length ? ` (${serialList.length}/${openingMovement.quantity || 0} ${effectiveBaseUnit})` : ""}`} error={errors.sns || (!formData.isSerialized && serialList.length ? "เลือก คุม S/N ก่อน หมายเลขจึงจะถูกบันทึก" : undefined)}>
                  <PillTextarea 
                    value={formData.sns} 
                    onChange={(e) => setFormData(prev => ({ ...prev, sns: e.target.value }))} 
                    placeholder="สแกนหรือพิมพ์หมายเลขเครื่องของยอดรับเริ่มต้น บรรทัดละ 1 เครื่อง..." 
                    rows={3}
                    className="font-mono text-[12px]" 
                  />
                </Field>

                <Field label="รายละเอียดเชิงเทคนิคและสเปก">
                  <PillTextarea 
                    value={formData.technicalSpecs} 
                    onChange={(e) => setFormData(prev => ({ ...prev, technicalSpecs: e.target.value }))} 
                    placeholder="รายละเอียดทางเทคนิค เช่น แรงดันไฟฟ้า สเปก TOR..." 
                    rows={3}
                    className="text-[12px]" 
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-start">
                <div className="min-w-0">
                  <Field label="ชื่อเรียกหลายมิติ / TOR">
                    <PillInput 
                      value={formData.aliases} 
                      onChange={(e) => setFormData(prev => ({ ...prev, aliases: e.target.value }))} 
                      placeholder="ชื่อลูกค้า/TOR..." 
                      className="w-full h-8 text-[12px]"
                    />
                  </Field>
                </div>

                <div className="min-w-0">
                  <Field label="อุปกรณ์พ่วง">
                    <PillInput 
                      value={formData.accessories} 
                      onChange={(e) => setFormData(prev => ({ ...prev, accessories: e.target.value }))} 
                      placeholder="น็อต พุก..." 
                      className="w-full h-8 text-[12px]"
                    />
                  </Field>
                </div>
              </div>

              <DocumentVaultUploader
                documents={formData.documents}
                onChange={(documents) => setFormData(prev => ({ ...prev, documents }))}
              />
            </div>
          </FormCard>
          )}
        </div>
      ) : (
        /* PO Import Mode */
        <FormCard title="รับสินค้าจากใบสั่งซื้อ" icon={<Truck size={15} />} className="p-6 space-y-6">
          <div className="flex items-start gap-3 bg-white/[0.02] p-4 rounded-xl border border-white/5">
            <div className="flex-1 min-w-0">
              <Field label="ค้นหาเลขที่คำสั่งซื้อ">
                <div className="relative">
                  <FileText className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20" size={16} />
                  <PillInput 
                    value={formData.poRef} 
                    onChange={(e) => setFormData(prev => ({ ...prev, poRef: e.target.value }))} 
                    placeholder="ระบุเลขที่ใบสั่งซื้อ (PO-XXXXX)..." 
                    className="w-full h-8 pl-10 rounded-full font-mono text-[12px]" 
                  />
                </div>
              </Field>
            </div>
            <div data-field-action-align="" className="pt-[22px] shrink-0">
              <PillButton 
                type="button"
                onClick={fetchPOItems} 
                className="px-5 h-8 bg-nexus-teal/20 text-nexus-teal border border-nexus-teal/30 font-black hover:bg-nexus-teal/30 rounded-full text-xs"
              >
                <Search size={13} className="mr-1.5" />
                ดึงรายการ
              </PillButton>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex justify-between items-center px-1">
              <h5 className="text-[11px] font-semibold text-white/40 uppercase tracking-widest">รายการที่รอการรับเข้า ({poItems.length})</h5>
            </div>
            
            {poItems.length === 0 ? (
              <div className="p-12 border border-dashed border-white/10 rounded-xl flex flex-col items-center justify-center text-center space-y-2">
                <Package size={32} className="text-white/20" />
                <p className="text-xs text-white/30 font-bold">ยังไม่มีรายการ (กรุณาระบุเลขที่ใบสั่งซื้อแล้วกดยืนยันดึงรายการ)</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {poItems.map((item) => (
                  <div key={item.id} className="bg-white/[0.02] border border-white/5 p-3 rounded-xl flex items-center gap-4 hover:bg-white/[0.04] transition-all">
                    <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center text-nexus-teal shrink-0">
                      <Package size={16} />
                    </div>
                    <div className="flex-1">
                      <p className="text-xs font-semibold text-white uppercase">{item.name}</p>
                      <p className="text-[11px] text-white/40 font-mono mt-0.5">{item.sku} • สั่งซื้อ: {item.qtyOrdered}</p>
                    </div>
                    <div className="w-24">
                      <p className="text-[11px] font-semibold text-white/40 uppercase mb-1">รับจริง</p>
                      <StepperInput 
                        value={item.qtyReceived} 
                        onChange={(val) => updatePoItem(item.id, "qtyReceived", val)} 
                        className="text-center font-bold text-nexus-teal" 
                      />
                    </div>
                    <div className="w-28">
                      <p className="text-[11px] font-semibold text-white/40 uppercase mb-1">ต้นทุน/หน่วย</p>
                      <StepperInput 
                        value={item.cost} 
                        onChange={(val) => updatePoItem(item.id, "cost", val)} 
                        className="text-right font-bold font-mono" 
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </FormCard>
      )}
    </div>
  );

  const rightSidebar = (
    <GlassCard className="p-6 space-y-6 sticky top-0 bg-surface-1 shadow-2xl relative overflow-hidden border-white/5 rounded-3xl">
      {/* ตัวอย่างสินค้า: เห็นตลอดขณะเลื่อนฟอร์ม */}
      {sourceMode === "manual" && (
        <div className="relative z-10 space-y-3">
          <div className="flex gap-3 items-start">
            <div className="w-16 h-16 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
              {formData.imageUrl
                ? <img src={formData.imageUrl} alt="รูปสินค้า" className="w-full h-full object-cover" />
                : <ImageIcon size={20} className="text-white/30" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-mono font-bold text-nexus-teal">{formData.sku || "—"}</p>
              <p className={cn("text-[14px] font-bold leading-snug line-clamp-2", formData.name ? "text-white" : "text-white/40")}>
                {formData.name || "ยังไม่ระบุชื่อสินค้า"}
              </p>
              <p className="text-[12px] text-white/60 truncate">
                {[formData.brand, formData.model, categoriesList.find((c) => c.value === formData.category)?.label || formData.category].filter(Boolean).join(" · ") || "ยี่ห้อ · รุ่น · หมวดหมู่"}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-white/[0.04] border border-white/10 px-2.5 py-2 min-w-0">
              <p className="text-[11px] font-semibold text-white/60 truncate" title={`ราคาขาย (บาท/${priceUnitLabel})`}>ราคาขาย/{priceUnitLabel}</p>
              <p className="text-[16px] font-bold font-mono text-white tabular-nums truncate">฿{formatAmount(displayRetailPrice, settings.locale)}</p>
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/10 px-2.5 py-2 min-w-0">
              <p className="text-[11px] font-semibold text-white/60 truncate" title={`ต้นทุน (บาท/${priceUnitLabel})`}>ต้นทุน/{priceUnitLabel}</p>
              <p className="text-[16px] font-bold font-mono text-white/85 tabular-nums truncate">฿{fmtCost(displayCost)}</p>
            </div>
            <div className={cn("rounded-xl border px-2.5 py-2",
              posMargin.level === "loss" ? "bg-rose-500/10 border-rose-500/30" : posMargin.level === "low" ? "bg-amber-500/10 border-amber-500/30" : posMargin.level === "ok" ? "bg-emerald-500/10 border-emerald-500/30" : "bg-white/[0.04] border-white/10")}
              title={`เกณฑ์ GP ขั้นต่ำ ${minGp}%`}>
              <p className="text-[11px] font-semibold text-white/60">กำไร</p>
              <p className={cn("text-[16px] font-bold font-mono tabular-nums", MARGIN_TEXT[posMargin.level])}>{posMargin.level === "none" ? "—" : `${posMargin.percent}%`}</p>
            </div>
          </div>
          {cloneSourceId && (
            <p className="text-[11px] text-white/60 flex items-center gap-1.5">
              <Copy size={11} className="text-nexus-teal" /> สร้างจาก {cloneOptions.find((o) => o.value === cloneSourceId)?.label || cloneSourceId}
            </p>
          )}
        </div>
      )}

      <div className="space-y-1 relative z-10 border-b border-white/5 pb-3">
        <p className="text-[12px] font-bold text-white/60 uppercase tracking-widest">การตรวจสอบข้อมูล</p>
        <h5 className="text-[14px] font-bold text-white uppercase tracking-tight">สรุปความถูกต้องของสินค้า</h5>
      </div>

      <div className="p-5 rounded-2xl bg-nexus-teal/5 border border-nexus-teal/10 space-y-4 relative z-10">
        {sourceMode === "manual" ? (
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-bold text-white/60 uppercase">สถานะรหัสสินค้า</span>
            <span className={cn("text-[12px] font-bold px-2.5 py-0.5 rounded-full border", skuStatusDisplay.variant)}>
              {skuStatusDisplay.label}
            </span>
          </div>
        ) : (
          <NexusDataField label="สถานะตรวจสอบคำสั่งซื้อ" value={poItems.length > 0 ? "สมบูรณ์" : "รอตรวจสอบ"} highlight={poItems.length > 0} />
        )}

        {/* Dynamic Checklist */}
        {sourceMode === "manual" && (
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-white/60 uppercase">
                ช่องบังคับ {requiredStatus.filledCount}/{requiredStatus.totalCount}
              </span>
              <span className={cn(
                "text-[11px] font-bold px-2 py-0.5 rounded-full border",
                requiredStatus.isComplete 
                  ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
                  : "bg-amber-500/20 text-amber-400 border-amber-500/40"
              )}>
                {requiredStatus.isComplete ? "ครบถ้วน" : "ยังไม่ครบ"}
              </span>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-white/10 h-1.5 rounded-full overflow-hidden">
              <div 
                className={cn(
                  "h-full transition-all duration-300 rounded-full",
                  requiredStatus.isComplete ? "bg-emerald-400" : "bg-nexus-teal"
                )}
                style={{ width: `${(requiredStatus.filledCount / requiredStatus.totalCount) * 100}%` }}
              />
            </div>

            {/* Missing Fields or Complete Message */}
            {!requiredStatus.isComplete ? (
              <div className="space-y-1.5 pt-1">
                <p className="text-[11px] font-bold text-white/50">ช่องที่ยังไม่ระบุ ({requiredStatus.missingFields.length}):</p>
                <div className="space-y-1">
                  {requiredStatus.missingFields.map((field) => (
                    <button
                      key={field.key}
                      type="button"
                      onClick={() => scrollToField(field.id)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-[12px] text-white/80 hover:text-white transition-all text-left group"
                    >
                      <span className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                        <span className="font-medium">{field.label}</span>
                      </span>
                      <span className="text-[11px] text-nexus-teal opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 font-bold">
                        ไปยังช่อง <ArrowLeft size={10} className="rotate-180" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[12px] font-medium">
                <CheckCircle2 size={14} className="shrink-0" />
                <span>กรอกข้อมูลจำเป็นครบถ้วนแล้ว</span>
              </div>
            )}
          </div>
        )}

        {sourceMode === "manual" && similarProducts.length > 0 && (
          <PillButton variant="warning" onClick={() => goToSection("sec-main")} className="w-full h-8 normal-case tracking-normal font-semibold justify-start">
            <AlertTriangle size={13} /> อาจซ้ำกับสินค้าเดิม {similarProducts.length} รายการ
          </PillButton>
        )}

        <div className="pt-2 border-t border-white/10">
          <NexusDataField label="มูลค่าต้นทุนรวม" value={`฿${formatAmount(totalCost, settings.locale)}`} highlight />
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 relative z-10">
        <p className="text-[14px] text-white/60 font-normal leading-relaxed">
          * ข้อมูลสินค้าใหม่จะได้รับการจัดสรรพิกัดและประทับเวลาเคลื่อนย้ายของคลังสินค้าโดยทันทีหลังจากกดยืนยัน
        </p>
      </div>
      
      <div className="absolute bottom-0 right-0 w-48 h-48 bg-nexus-teal/10 blur-[60px] translate-x-1/4 translate-y-1/4 rounded-full pointer-events-none" />
    </GlassCard>
  );

  return (
    <>
      {/* จอใหญ่: สูงเท่ากรอบเนื้อหา (จอ − แถบบน h-16) ฟอร์มและแผงสรุปจึงเลื่อนแยกกัน — แถบลำดับขั้นและแผงสรุปอยู่บนจอตลอด */}
      <NexusPageLayout
        className="xl:h-[calc(100dvh-4rem)] xl:min-h-0"
        header={headerContent}
        leftContent={leftContent}
        rightSidebar={rightSidebar}
      />
      <Modal isOpen={show3DPicker} onClose={() => setShow3DPicker(false)} title="เครื่องมือเลือกพิกัด 3 มิติ" maxWidth="max-w-[1400px]">
        <div className="w-full h-[85vh] bg-surface-0 flex flex-col overflow-hidden p-6">
          <div className="flex-1 overflow-hidden relative rounded-2xl border border-white/5 bg-surface-1">
            <Warehouse3D 
              pickerMode={true} 
              initialWarehouseId={formData.warehouseId} 
              onSelectLocation={(loc, whId) => {
                setFormData(prev => ({ ...prev, rackLocation: loc, warehouseId: whId }));
                setShow3DPicker(false);
              }} 
            />
          </div>
        </div>
      </Modal>
    </>
  );
}

function GpPercentInput({
  cost,
  price,
  onApplyPrice,
  ariaLabel,
}: {
  cost: number;
  price: number;
  onApplyPrice: (nextPrice: number) => void;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const computed = gpOfPrice(cost, price);
  const display = computed !== null ? String(computed) : "";

  return (
    <div className="relative flex items-center w-full">
      <PillInput
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        placeholder="0"
        value={draft ?? display}
        onFocus={(e) => {
          setDraft(display);
          const el = e.target;
          requestAnimationFrame(() => el.select());
        }}
        onChange={(e) => {
          const cleaned = e.target.value.replace(/[^0-9.-]/g, "");
          setDraft(cleaned);
          if (cost > 0) {
            const next = priceFromGp(cost, cleaned);
            if (next !== null) onApplyPrice(next);
          }
        }}
        onBlur={() => setDraft(null)}
        className="w-full h-8 pl-2.5 pr-6 rounded-full font-mono text-right text-[12px] font-bold text-nexus-teal"
      />
      <span className="absolute right-2.5 text-[11px] font-bold text-white/45 pointer-events-none select-none">%</span>
    </div>
  );
}

function Field({ label, children, required, error }: { label: string, children: React.ReactNode, required?: boolean, error?: string }) {
  const cleanLabel = label.replace('*', '').trim();
  const hasAsterisk = required || label.includes('*');

  return (
    <FormField label={cleanLabel} required={hasAsterisk} error={error}>
      {children}
    </FormField>
  );
}
