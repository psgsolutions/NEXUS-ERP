"use client";
import Link from "next/link";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  ArrowLeft,
  Package,
  ChevronLeft,
  Edit3,
  Save,
  ScanBarcode,
  Truck,
  History,
  TrendingUp,
  Activity,
  ShieldCheck,
  BarChart3,
  ArrowUpRight,
  RefreshCw,
  Loader2,
  Box,
  DollarSign,
  Zap,
  Lock,
  Unlock,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Info
} from 'lucide-react';
import {
  PillButton,
  GlassCard,
  cn,
  PillTabs,
  NexusTable,
  NexusTableRow,
  NexusTableCell,
  StatusBadge,
  MasterMetricCard,
  PillInput,
  PillSelect,
  PillTextarea,
  PillCheckbox,
  FormCard,
  FormField,
  ReadonlyFieldValue,
  DocumentPageHeader,
  Toast
} from "@/components/ui/Base";
import { AttachmentPicker } from "@/components/shared/AttachmentPicker";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase-client";
import {
  doc,
  onSnapshot,
  collection,
  query,
  where,
  orderBy,
  limit
} from "firebase/firestore";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useProducts } from "@/hooks/useProducts";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { apiFetch } from "@/lib/api-client";
import { findBarcodeConflict } from "@/lib/product-validation";
import { Product } from "@/types/database";
import { RecordDeleteButton } from "@/components/shared/RecordDeleteButton";
import { ProductSuppliersBox } from "@/components/shared/ProductSuppliersBox";
import { ProductCostHistory } from "@/components/shared/ProductCostHistory";
import { ServiceRecipeCard } from "@/components/inventory/ServiceRecipeCard";
import { SpecItemsCard } from "@/components/inventory/SpecItemsCard";
import { RealModelsCard } from "@/components/inventory/RealModelsCard";
import { ProductLotsCard } from "@/components/inventory/ProductLotsCard";
import { ProductUnitsCard } from "@/components/inventory/ProductUnitsCard";
import { can } from "@/lib/permissions";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { productBaseUnit, productUnitChain, unitPrice, unitsEnabled } from "@/lib/product-units";
import { priceToBase, priceToMain, productMainUnit, saleTiersToMain } from "@/lib/main-unit-price";
import { packsToBase, stockText, wholeUnitFor } from "@/lib/stock-packs";
import { refCostUnitLabel } from "@/lib/ref-prices";

/** ช่องที่ฝ่ายขาย/วิศวกร (ไม่มีสิทธิ์คลัง) แก้ได้ — ตรงกับ PRODUCT_SALES_FIELDS ที่ server */
const SALES_FIELDS = ["description", "datasheetUrl", "warrantyMonths"];
const LIFECYCLE: { value: string; label: string }[] = [
  { value: "ACTIVE", label: "ใช้งาน" }, { value: "DRAFT", label: "ร่าง (ยังไม่ขาย)" }, { value: "PHASE_OUT", label: "ทยอยยกเลิก" },
];
const blankForm = {
  sku: "", barcode: "", name: "", description: "", category: "", subCategory: "", brand: "", model: "", partNumber: "",
  unit: "ชิ้น", warrantyMonths: 0, datasheetUrl: "", lifecycleStatus: "ACTIVE",
  minStock: 0, minStockText: "", minStockUnit: "ชิ้น",
  reorderPoint: 0, reorderPointText: "", reorderPointUnit: "ชิ้น",
  maxStock: 0, maxStockText: "", maxStockUnit: "ชิ้น",
  costWAC: 0, pricePOS: 0, priceProject: 0, priceWholesale: 0, onHand: 0, reserved: 0,
};

function parseStockLevelInput(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

/** ข้อมูลสินค้า → ฟอร์ม (อ่านทั้งชื่อฟิลด์ใหม่และรุ่นเก่า · สินค้าหลายหน่วยแปลงราคาโครงการ/ส่งเป็นต่อหน่วยหลัก และเลือกระดับสต็อกเป็นหน่วยที่หารลงตัว) */
function formFromProduct(p: any): typeof blankForm {
  const ic = p?.inventoryControl || {};
  const n = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const multi = unitsEnabled(p);
  const main = productMainUnit(p);
  const chain = multi ? productUnitChain(p) : [];
  const baseUnit = multi ? productBaseUnit(p) : (p?.unit || "ชิ้น");
  const tiers = multi
    ? saleTiersToMain({ priceProject: p?.pricing?.priceProject, priceWholesale: p?.pricing?.priceWholesale ?? p?.wholesalePrice }, main)
    : { priceProject: n(p?.pricing?.priceProject), priceWholesale: n(p?.pricing?.priceWholesale ?? p?.wholesalePrice) };
  const posMain = multi
    ? (unitPrice(chain, p?.unitPricing, main.unit) ?? priceToMain(p?.pricing?.pricePOS ?? p?.unitPrice, main))
    : n(p?.pricing?.pricePOS ?? p?.unitPrice);
  const minRaw = n(ic.minStock ?? p?.minStock);
  const reorderRaw = n(ic.reorderPoint ?? p?.reorderPoint);
  const maxRaw = n(ic.maxStock ?? p?.maxStock);
  const minW = multi ? wholeUnitFor(minRaw, chain, main.unit) : { unit: baseUnit, qty: minRaw };
  const reorderW = multi ? wholeUnitFor(reorderRaw, chain, main.unit) : { unit: baseUnit, qty: reorderRaw };
  const maxW = multi ? wholeUnitFor(maxRaw, chain, main.unit) : { unit: baseUnit, qty: maxRaw };
  return {
    sku: p?.sku || "", barcode: p?.barcode || "", name: p?.name || "", description: p?.description || p?.technicalSpecs || "",
    category: p?.category || "", subCategory: p?.subCategory || "", brand: p?.brand || "", model: p?.model || p?.mainModel || "",
    partNumber: p?.partNumber || "", unit: baseUnit, warrantyMonths: n(p?.warrantyMonths), datasheetUrl: p?.datasheetUrl || "",
    lifecycleStatus: p?.lifecycleStatus || "ACTIVE",
    minStock: minW.qty, minStockText: minW.qty ? String(minW.qty) : "", minStockUnit: minW.unit,
    reorderPoint: reorderW.qty, reorderPointText: reorderW.qty ? String(reorderW.qty) : "", reorderPointUnit: reorderW.unit,
    maxStock: maxW.qty, maxStockText: maxW.qty ? String(maxW.qty) : "", maxStockUnit: maxW.unit,
    costWAC: n(p?.pricing?.costWAC ?? p?.costPrice),
    pricePOS: posMain,
    priceProject: tiers.priceProject,
    priceWholesale: tiers.priceWholesale,
    onHand: n(p?.stockStatus?.onHand), reserved: n(p?.stockStatus?.reserved),
  };
}



export default function ProductDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { user, companyId, roles } = useAuth();
  const settings = useCompanySettings();
  const productId = params.id as string;

  const [activeTab, setActiveTab] = useState("overview");
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [isEditMode, setIsEditMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [movements, setMovements] = useState<any[]>([]);

  // สิทธิ์: คลัง/จัดซื้อ/วิศวกร/ผู้บริหาร แก้ได้ทั้งหมด (ยกเว้นค่าที่ระบบสร้าง) · ฝ่ายขายแก้ได้เฉพาะข้อมูลประกอบการขาย
  const canFull = can(roles, "inventory:edit");
  const canSalesInfo = !canFull && (can(roles, "sales:edit") || can(roles, "projects:edit"));
  const canSku = can(roles, "settings:manage");
  const ed = (field: string) => isEditMode && (canFull || (canSalesInfo && SALES_FIELDS.includes(field)));

  // Form state
  const [form, setForm] = useState(blankForm);

  const [toast, setToast] = useState({
    message: "",
    isVisible: false,
    type: "success" as "success" | "error" | "warning"
  });

  // สินค้าของบริษัท (ข้อมูลกลางของเครือ + ค่าของบริษัท หรือข้อมูลรุ่นเก่า) แบบเรียลไทม์
  const { data: companyProducts, loading: productsLoading } = useProducts<any>();
  const [masterCtx, setMasterCtx] = useState<{ companyCount: number; canEditMaster: boolean } | null>(null);
  const [saveToGroup, setSaveToGroup] = useState(false);
  useEffect(() => {
    if (!companyId) return;
    apiFetch("/api/master-data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "context" }) })
      .then((r) => r.json()).then((d) => d.success && setMasterCtx({ companyCount: d.companyCount, canEditMaster: !!d.canEditMaster?.products }))
      .catch(() => setMasterCtx(null));
  }, [companyId]);
  const prevUnitsRef = useRef<{ id: string; enabled: boolean } | null>(null);
  // จำชื่อหน่วยหลักตอนเข้าโหมดแก้ไข (รวมเข้าด้วย ?edit=1) เพื่อกันบันทึกตัวเลขคนละหน่วยหากหน่วยหลักเปลี่ยนระหว่างแก้
  const editMainUnitRef = useRef<string | null>(null);
  const enterEditMode = (target: Product | null = product) => {
    editMainUnitRef.current = target && unitsEnabled(target) ? productMainUnit(target).unit : null;
    setIsEditMode(true);
  };
  useEffect(() => {
    if (!productId) return;
    if (productsLoading) return; // รอข้อมูลครบทุกแหล่งก่อน กันข้อมูลบางส่วนถูกนับเป็นการแปลงหน่วย
    const found = companyProducts.find((x: any) => x.id === productId);
    if (found) {
      const data = found as Product;
      const nowEnabled = unitsEnabled(data);
      const prev = prevUnitsRef.current;
      // การโหลดครั้งแรกของสินค้าตัวนี้ (รวม ?edit=1) ต้องไม่นับเป็นการเปลี่ยน
      const justConverted = prev !== null && prev.id === productId && !prev.enabled && nowEnabled;
      prevUnitsRef.current = { id: productId, enabled: nowEnabled };
      setProduct(data);
      if (isEditMode && justConverted) {
        // แปลงหน่วยระหว่างโหมดแก้ไข: รีเซ็ตทั้งฟอร์มตามหน่วยใหม่และออกจากโหมดแก้ไข กันส่งราคา/ขั้นต่ำหน่วยเดิมไปทับ
        setForm(formFromProduct(data));
        editMainUnitRef.current = null;
        setIsEditMode(false);
        setToast({ message: "หน่วยสินค้าเปลี่ยนแล้ว กรุณาตรวจและแก้ไขข้อมูลใหม่", isVisible: true, type: "warning" });
      } else if (!isEditMode) {
        setForm(formFromProduct(data));
      } else if (nowEnabled) {
        // คงค่าที่กำลังพิมพ์ในโหมดแก้ไข แต่ซิงก์ unit/pricePOS ของสินค้าที่เปิดใช้อยู่แล้ว
        const synced = formFromProduct(data);
        setForm((prevForm) => ({ ...prevForm, unit: synced.unit, pricePOS: synced.pricePOS }));
      }
    }
    setLoading(false);
  }, [productId, companyProducts, productsLoading, isEditMode]);

  useEffect(() => {
    if (!product || typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("edit") === "1" && (canFull || canSalesInfo)) enterEditMode(product);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.id]);

  // Real-time stock movements
  useEffect(() => {
    if (!companyId || !productId) return;
    const q = query(
      collection(db, "stockMovements"),
      where("companyId", "==", companyId),
      where("productId", "==", productId),
      orderBy("createdAt", "desc"),
      limit(10)
    );
    const unsubscribe = onSnapshot(q, (snap) => {
      const items: any[] = [];
      snap.forEach((d) => items.push({ id: d.id, ...d.data() }));
      setMovements(items);
    }, (err) => {
      // ไม่ใช้ข้อมูลจำลอง: ถ้าโหลดไม่ได้ (เช่น index ยังสร้างไม่เสร็จ) ให้แสดงว่าง
      console.warn("Product stock movements snapshot failed", err?.code || err);
      setMovements([]);
    });
    return () => unsubscribe();
  }, [companyId, productId]);

  // ตัวเลือกจากสินค้าที่มีอยู่จริง (หมวด หมวดย่อย หน่วย ยี่ห้อ)
  const choices = useMemo(() => {
    const uniq = (k: string) => Array.from(new Set(companyProducts.map((x: any) => String(x?.[k] || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, "th"));
    return { category: uniq("category"), subCategory: uniq("subCategory"), unit: uniq("unit"), brand: uniq("brand") };
  }, [companyProducts]);

  // ตรวจบาร์โค้ดซ้ำกับสินค้าอื่นในบริษัท (เทียบทั้งบาร์โค้ดและ SKU)
  const barcodeConflict = useMemo(
    () => findBarcodeConflict(form.barcode, companyProducts, companyId || "", productId as string),
    [form.barcode, companyProducts, companyId, productId]
  );

  const mainUnit = useMemo(() => productMainUnit(product), [product]);
  const productChain = useMemo(() => productUnitChain(product), [product]);
  const stockLevelUnits = useMemo(() => [...productChain].reverse().map((l) => l.unit), [productChain]);
  const costWACDisplay = useMemo(
    () => (unitsEnabled(product) ? priceToMain(form.costWAC, mainUnit) : form.costWAC),
    [product, form.costWAC, mainUnit]
  );

  // แปลงระดับสต็อกเป็นหน่วยเล็กสุดเพื่อเทียบสถานะและตรวจสอบความถูกต้อง
  const minStockBase = useMemo(() => {
    const qty = parseStockLevelInput(form.minStockText);
    if (qty === null) return null;
    if (!unitsEnabled(product)) return qty;
    return packsToBase([{ unit: form.minStockUnit || mainUnit.unit, qty }], productChain);
  }, [product, form.minStockText, form.minStockUnit, mainUnit.unit, productChain]);

  const reorderPointBase = useMemo(() => {
    const qty = parseStockLevelInput(form.reorderPointText);
    if (qty === null) return null;
    if (!unitsEnabled(product)) return qty;
    return packsToBase([{ unit: form.reorderPointUnit || mainUnit.unit, qty }], productChain);
  }, [product, form.reorderPointText, form.reorderPointUnit, mainUnit.unit, productChain]);

  const maxStockBase = useMemo(() => {
    const qty = parseStockLevelInput(form.maxStockText);
    if (qty === null) return null;
    if (!unitsEnabled(product)) return qty;
    return packsToBase([{ unit: form.maxStockUnit || mainUnit.unit, qty }], productChain);
  }, [product, form.maxStockText, form.maxStockUnit, mainUnit.unit, productChain]);

  const stockLevelErrors = useMemo(() => {
    const errs: { min?: string; reorder?: string; max?: string } = {};
    if (minStockBase === null) errs.min = "กรุณากรอกจำนวนที่ไม่ติดลบ";
    if (reorderPointBase === null) errs.reorder = "กรุณากรอกจำนวนที่ไม่ติดลบ";
    if (maxStockBase === null) errs.max = "กรุณากรอกจำนวนที่ไม่ติดลบ";
    if (minStockBase !== null && reorderPointBase !== null && minStockBase > 0 && reorderPointBase > 0 && minStockBase > reorderPointBase) {
      errs.reorder = "จุดสั่งซื้อต้องไม่ต่ำกว่าขั้นต่ำ";
    }
    if (reorderPointBase !== null && maxStockBase !== null && reorderPointBase > 0 && maxStockBase > 0 && reorderPointBase > maxStockBase) {
      errs.max = "สต็อกสูงสุดต้องไม่ต่ำกว่าจุดสั่งซื้อ";
    } else if (minStockBase !== null && maxStockBase !== null && minStockBase > 0 && maxStockBase > 0 && minStockBase > maxStockBase) {
      errs.max = "สต็อกสูงสุดต้องไม่ต่ำกว่าขั้นต่ำ";
    }
    return errs;
  }, [minStockBase, reorderPointBase, maxStockBase]);

  const onHandSt = useMemo(() => stockText(product, form.onHand, settings.locale), [product, form.onHand, settings.locale]);
  const reservedSt = useMemo(() => stockText(product, form.reserved, settings.locale), [product, form.reserved, settings.locale]);
  const availableSt = useMemo(
    () => stockText(product, Math.max(0, form.onHand - form.reserved), settings.locale),
    [product, form.onHand, form.reserved, settings.locale]
  );
  const minStockDisplayVal = minStockBase ?? 0;
  const reorderDisplayVal = reorderPointBase ?? 0;
  const maxStockDisplayVal = maxStockBase ?? 0;
  const minStockSt = useMemo(() => stockText(product, minStockDisplayVal, settings.locale), [product, minStockDisplayVal, settings.locale]);
  const reorderSt = useMemo(() => stockText(product, reorderDisplayVal, settings.locale), [product, reorderDisplayVal, settings.locale]);
  const maxStockSt = useMemo(() => stockText(product, maxStockDisplayVal, settings.locale), [product, maxStockDisplayVal, settings.locale]);
  const safeMarginSt = useMemo(
    () => stockText(product, Math.max(0, form.onHand - minStockDisplayVal), settings.locale),
    [product, form.onHand, minStockDisplayVal, settings.locale]
  );

  // อัตรากำไรโครงการเทียบในหน่วยเดียวกัน (สินค้าหลายหน่วย = ต่อหน่วยหลักทั้งคู่)
  const margin = useMemo(() => {
    if (!form.priceProject) return 0;
    const profit = form.priceProject - costWACDisplay;
    return Math.round((profit / form.priceProject) * 100);
  }, [form.priceProject, costWACDisplay]);

  // มูลค่าคงคลังคิดจาก onHand × costWAC ต่อหน่วยเล็กสุดเดิมเสมอ
  const totalValue = useMemo(() => form.onHand * form.costWAC, [form.onHand, form.costWAC]);

  const handleSave = async () => {
    if (!user || !companyId || !productId) {
      setToast({ message: "ระบบขัดข้อง: ไม่พบข้อมูลผู้ใช้งานหรือรหัสองค์กร กรุณาเข้าสู่ระบบใหม่", isVisible: true, type: "error" });
      return;
    }
    if (canFull && !form.name.trim()) {
      setToast({ message: "กรุณาระบุชื่อสินค้า", isVisible: true, type: "warning" });
      return;
    }
    if (barcodeConflict) {
      setToast({ message: `บาร์โค้ดซ้ำกับ ${barcodeConflict}`, isVisible: true, type: "warning" });
      return;
    }
    const latestProduct = (companyProducts.find((x: any) => x.id === productId) as Product | undefined) || product;
    const multiUnitNow = unitsEnabled(latestProduct);
    const saveMain = productMainUnit(latestProduct);
    // หน่วยหลักเปลี่ยนระหว่างแก้ไข (เช่น ขด→ลัง): ห้ามส่ง API กันบันทึกตัวเลขคนละหน่วย · อัตราเปลี่ยนแต่ชื่อหน่วยเดิม = บันทึกได้ปกติ
    if (canFull && multiUnitNow && saveMain.unit !== editMainUnitRef.current) {
      if (latestProduct) setForm(formFromProduct(latestProduct));
      editMainUnitRef.current = null;
      setIsEditMode(false);
      setToast({ message: "หน่วยหลักเปลี่ยนแล้ว กรุณาตรวจราคาใหม่", isVisible: true, type: "warning" });
      return;
    }
    // แปลงระดับสต็อกเป็นหน่วยเล็กสุดด้วย packsToBase แล้วเทียบ ขั้นต่ำ <= จุดสั่งซื้อ <= สูงสุด หลังแปลงเท่านั้น (0 = ยังไม่ตั้ง)
    const saveChain = productUnitChain(latestProduct);
    const minQty = parseStockLevelInput(form.minStockText);
    const reorderQty = parseStockLevelInput(form.reorderPointText);
    const maxQty = parseStockLevelInput(form.maxStockText);
    const saveMinStock = minQty === null ? null : multiUnitNow ? packsToBase([{ unit: form.minStockUnit || saveMain.unit, qty: minQty }], saveChain) : minQty;
    const saveReorderPoint = reorderQty === null ? null : multiUnitNow ? packsToBase([{ unit: form.reorderPointUnit || saveMain.unit, qty: reorderQty }], saveChain) : reorderQty;
    const saveMaxStock = maxQty === null ? null : multiUnitNow ? packsToBase([{ unit: form.maxStockUnit || saveMain.unit, qty: maxQty }], saveChain) : maxQty;
    if (canFull && (saveMinStock === null || saveReorderPoint === null || saveMaxStock === null)) {
      setToast({ message: "ค่าระดับสต็อกหรือหน่วยที่เลือกไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง", isVisible: true, type: "warning" });
      return;
    }
    if (canFull && saveMinStock !== null && saveReorderPoint !== null && saveMaxStock !== null) {
      if (saveMinStock > 0 && saveReorderPoint > 0 && saveMinStock > saveReorderPoint) {
        setToast({ message: "จุดสั่งซื้อต้องไม่ต่ำกว่าขั้นต่ำ", isVisible: true, type: "warning" });
        return;
      }
      if (saveReorderPoint > 0 && saveMaxStock > 0 && saveReorderPoint > saveMaxStock) {
        setToast({ message: "สต็อกสูงสุดต้องไม่ต่ำกว่าจุดสั่งซื้อ", isVisible: true, type: "warning" });
        return;
      }
      if (saveMinStock > 0 && saveMaxStock > 0 && saveMinStock > saveMaxStock) {
        setToast({ message: "สต็อกสูงสุดต้องไม่ต่ำกว่าขั้นต่ำ", isVisible: true, type: "warning" });
        return;
      }
    }
    setIsSaving(true);
    try {
      // เครือบริษัทเดียว: แก้ค่ากลางได้เลย / หลายบริษัท: ชื่อ รายละเอียด หมวด เป็นค่าของบริษัท เว้นแต่ผู้ดูแลเครือเลือกบันทึกเป็นค่ากลาง
      // ไม่บันทึก costWAC / stockStatus จากหน้านี้: เปลี่ยนผ่าน stock engine เท่านั้น
      // สินค้าที่เปิดใช้หลายหน่วยแล้ว: ห้ามส่ง unit, unitPrice, pricing.pricePOS (ไม่งั้นทับราคาจากตารางหน่วย)
      const saveProject = multiUnitNow ? priceToBase(form.priceProject, saveMain) : form.priceProject;
      const saveWholesale = multiUnitNow ? priceToBase(form.priceWholesale, saveMain) : form.priceWholesale;
      const scope = canFull && masterCtx && (masterCtx.companyCount <= 1 || saveToGroup) && masterCtx.canEditMaster ? "group" : "company";
      const res = await apiFetch("/api/master-data", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId, action: "update", entity: "products", id: productId, scope,
          changes: canFull ? {
            ...(canSku && form.sku.trim() && form.sku.trim() !== String(product?.sku || "") ? { sku: form.sku.trim(), productCode: form.sku.trim() } : {}),
            name: form.name.trim(), description: form.description, technicalSpecs: form.description,
            category: form.category, subCategory: form.subCategory, brand: form.brand, model: form.model, mainModel: form.model, partNumber: form.partNumber.trim(),
            ...(!multiUnitNow ? { unit: form.unit } : {}),
            barcode: form.barcode.trim(), barcodes: form.barcode.trim() ? [form.barcode.trim()] : [],
            warrantyMonths: Number(form.warrantyMonths) || 0, datasheetUrl: form.datasheetUrl.trim(), lifecycleStatus: form.lifecycleStatus,
            pricing: multiUnitNow
              ? { priceProject: saveProject, priceWholesale: saveWholesale }
              : { pricePOS: form.pricePOS, priceProject: saveProject, priceWholesale: saveWholesale },
            ...(!multiUnitNow ? { unitPrice: form.pricePOS } : {}),
            wholesalePrice: saveWholesale,
            inventoryControl: {
              ...((product as any)?.inventoryControl || {}),
              minStock: saveMinStock ?? 0,
              reorderPoint: saveReorderPoint ?? 0,
              maxStock: saveMaxStock ?? 0,
            },
          } : { description: form.description, technicalSpecs: form.description, datasheetUrl: form.datasheetUrl.trim(), warrantyMonths: Number(form.warrantyMonths) || 0 },
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "บันทึกไม่สำเร็จ");
      setToast({ message: "บันทึกข้อมูลพัสดุเรียบร้อยแล้ว", isVisible: true, type: "success" });
      editMainUnitRef.current = null;
      setIsEditMode(false);
    } catch (err: any) {
      console.error(err);
      setToast({ message: err?.message || "เกิดข้อผิดพลาดในการบันทึกข้อมูล", isVisible: true, type: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    if (product) {
      setForm(formFromProduct(product));
    }
    editMainUnitRef.current = null;
    setIsEditMode(false);
  };

  // งานบริการ/งานติดตั้ง: ไม่มีสต็อกของตัวเอง (ใส่จำนวนในใบเสนอราคาได้เลย) — ซ่อนส่วนควบคุมสต็อก แสดงสูตรคำนวณราคาแทน
  const isService = String((product as any)?.itemType || "").toUpperCase() === "SERVICE";
  const isMultiUnit = unitsEnabled(product);
  const unitLabel = (isMultiUnit ? productBaseUnit(product) : String(form.unit || (product as any)?.unit || "ชิ้น").trim()) || "ชิ้น";
  const tabs = [
    { id: "overview", label: "ข้อมูลสินค้า", icon: <Info size={14} /> },
    { id: "pricing", label: "ราคาและต้นทุน", icon: <DollarSign size={14} /> },
    ...(isService ? [] : [{ id: "stock", label: "ควบคุมสต็อก", icon: <Box size={14} /> }]),
    { id: "history", label: "ความเคลื่อนไหว", icon: <Activity size={14} /> }
  ];

  const isLow = form.onHand <= minStockDisplayVal;
  const isOut = form.onHand === 0;
  const stockStatus = isOut ? "danger" : isLow ? "pending" : "active";
  const stockLabel = isOut ? "สินค้าหมด" : isLow ? "สต็อกต่ำ" : "พร้อมใช้งาน";

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-10 h-10 animate-spin text-nexus-teal" />
          <p className="text-[12px] font-medium text-white/30 uppercase tracking-widest">กำลังโหลดข้อมูลพัสดุ...</p>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <GlassCard className="p-10 text-center space-y-3 max-w-md">
          <AlertTriangle size={40} className="mx-auto text-warning" />
          <h3 className="text-lg font-bold text-white">ไม่พบรายการพัสดุ</h3>
          <p className="text-sm text-white/40">รหัสพัสดุ {productId} ไม่มีอยู่ในระบบหรืออาจถูกลบแล้ว</p>
          <PillButton variant="glass" onClick={() => router.back()} className="mx-auto">
            <ChevronLeft size={16} /> กลับหน้าคลังพัสดุ
          </PillButton>
        </GlassCard>
      </div>
    );
  }

  const headerContent = (
    <DocumentPageHeader
      title={product.name}
      docNumber={product.sku || productId}
      subtitle="รายละเอียดข้อมูลสินค้า สต็อกคงเหลือ ต้นทุน และประวัติการเคลื่อนไหวสินค้าในระบบ"
      actions={
        isEditMode ? (
          <>
            {masterCtx && masterCtx.companyCount > 1 && (
              masterCtx.canEditMaster ? (
                <PillCheckbox
                  label="บันทึกเป็นค่ากลางของเครือ"
                  checked={saveToGroup}
                  onChange={(e) => setSaveToGroup(e.target.checked)}
                />
              ) : (
                <span className="text-[12px] text-white/40" title="SKU บาร์โค้ด ยี่ห้อ หน่วย แก้ได้เฉพาะผู้ดูแลเครือ">ชื่อ/รายละเอียดที่แก้จะใช้เฉพาะบริษัทนี้</span>
              )
            )}
            <PillButton
              variant="glass"
              className="h-9 px-4 text-xs font-bold text-white/60"
              onClick={handleCancel}
              disabled={isSaving}
            >
              ยกเลิก
            </PillButton>
            <PillButton
              variant="save"
              className="h-9 px-5 font-bold text-xs"
              onClick={handleSave}
              disabled={isSaving}
            >
              {isSaving ? <RefreshCw size={14} className="animate-spin mr-1.5" /> : <Save size={14} className="mr-1.5" />}
              บันทึกข้อมูล
            </PillButton>
          </>
        ) : (
          <>
            {canFull && <RecordDeleteButton kind="products" id={productId} name={product.name} record={product} onDeleted={() => router.push("/inventory")} className="h-9 px-4 text-xs" />}
            {(canFull || canSalesInfo) && (
              <PillButton
                variant="confirm"
                className="h-9 px-4 text-xs font-bold flex items-center gap-1.5"
                onClick={() => enterEditMode()}
                data-product-edit
              >
                <Edit3 size={14} /> {canFull ? "แก้ไขข้อมูล" : "แก้ไขรายละเอียด/สเปก"}
              </PillButton>
            )}
          </>
        )
      }
    />
  );

  const leftContent = (
    <div className="flex flex-col overflow-y-auto custom-scrollbar pr-2 pb-10 space-y-6">
      <PillTabs tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab} />
      
      <div className="space-y-4">

        {/* Summary Metrics */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {isService ? (
            <MasterMetricCard
              icon={<Package size={20} />}
              label="ประเภท"
              value="งานบริการ ไม่ใช้สต็อก"
              color="text-nexus-teal"
              neon="shadow-neon-teal"
            />
          ) : (
            <div title={onHandSt.baseText ?? undefined}>
              <MasterMetricCard
                icon={<Package size={20} />}
                label="คงเหลือในคลัง"
                value={onHandSt.text}
                color="text-nexus-teal"
                neon="shadow-neon-teal"
              />
            </div>
          )}
          <MasterMetricCard
            icon={<TrendingUp size={20} />}
            label={`ต้นทุนเฉลี่ย (บาท/${isMultiUnit ? mainUnit.unit : unitLabel})`}
            value={`\u0E3F${costWACDisplay.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            color="text-nexus-blue"
          />
          <MasterMetricCard
            icon={<BarChart3 size={20} />}
            label={isService ? `ราคาขาย (บาท/${unitLabel})` : "มูลค่ารวมในคลัง"}
            value={`\u0E3F${(isService ? form.priceProject : totalValue).toLocaleString(undefined, isService ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`}
            color="text-warning"
          />
        </div>

        {/* Edit Mode Notice */}
        {isEditMode && (
          <div className="flex items-center gap-3 p-4 rounded-2xl bg-nexus-blue/5 border border-nexus-blue/20">
            <Unlock size={16} className="text-nexus-blue shrink-0" />
            <p className="text-[12px] font-medium text-nexus-blue uppercase tracking-widest">
              {canFull ? "โหมดแก้ไข — แก้ได้ทุกช่องยกเว้นค่าที่ระบบสร้าง (รหัสสินค้า สต็อก ต้นทุน Lot) แล้วกด \"บันทึกข้อมูล\"" : "แก้ได้เฉพาะรายละเอียด/สเปก ลิงก์ datasheet และระยะประกัน — ช่องอื่นแก้โดยฝ่ายคลัง/จัดซื้อ"}
            </p>
          </div>
        )}

        {/* Tab: Overview - Product Info */}
        {activeTab === "overview" && (
          <FormCard title="อัตลักษณ์พัสดุ" icon={<Zap size={15} />} accent="blue">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label={canSku ? "รหัสสินค้า (ระบบกำหนด · ผู้ดูแลแก้ได้)" : "รหัสสินค้า (ระบบกำหนด)"}>
                {isEditMode && canSku ? (
                  <PillInput
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder="ระบุรหัส SKU..."
                    className="w-full font-mono text-nexus-blue font-bold"
                  />
                ) : (
                  <ReadonlyFieldValue mono className="text-nexus-blue">{form.sku || "—"}</ReadonlyFieldValue>
                )}
              </FormField>

              <FormField label="บาร์โค้ด (ยิงจากสินค้า หรือว่างไว้ใช้ SKU)" error={barcodeConflict ? `ซ้ำกับ ${barcodeConflict}` : undefined}>
                {ed("barcode") ? (
                  <PillInput
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    placeholder="ยิงบาร์โค้ดที่ตัวสินค้า..."
                    className="w-full font-mono"
                  />
                ) : (
                  <ReadonlyFieldValue mono>{form.barcode || "— (ใช้ SKU)"}</ReadonlyFieldValue>
                )}
              </FormField>

              <FormField label="ชื่อพัสดุ / สินค้า" required>
                {ed("name") ? (
                  <PillInput
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="ชื่อที่แสดงในเอกสาร..."
                    className="w-full"
                  />
                ) : (
                  <ReadonlyFieldValue>{form.name || "—"}</ReadonlyFieldValue>
                )}
              </FormField>

              <FormField label="หมวดหมู่สินค้า">
                {ed("category") ? (
                  <ChoiceInput historyKey="product.category" value={form.category} onChange={(v) => setForm({ ...form, category: v })} options={choices.category} placeholder="เลือกหรือพิมพ์หมวดหมู่" className="w-full" />
                ) : (
                  <ReadonlyFieldValue>{form.category || "—"}</ReadonlyFieldValue>
                )}
              </FormField>

              <FormField label="แบรนด์ / ผู้ผลิต">
                {ed("brand") ? (
                  <PillInput
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    placeholder="เช่น Aruba, Cisco, Dell..."
                    className="w-full"
                  />
                ) : (
                  <ReadonlyFieldValue>{form.brand || "—"}</ReadonlyFieldValue>
                )}
              </FormField>

              <FormField
                label={isMultiUnit ? "หน่วยนับ (หน่วยเล็กสุด · แก้ไม่ได้)" : "หน่วยนับ"}
                hint={isMultiUnit ? "เปิดใช้หลายหน่วยแล้ว · จัดการขั้นบรรจุภัณฑ์ที่แท็บราคาและต้นทุน" : undefined}
              >
                {!isMultiUnit && ed("unit") ? (
                  <ChoiceInput historyKey="product.unit" value={form.unit} onChange={(v) => setForm({ ...form, unit: v })} options={choices.unit} placeholder="เลือกหรือพิมพ์หน่วย" className="w-full" />
                ) : (
                  <ReadonlyFieldValue>{unitLabel || "—"}</ReadonlyFieldValue>
                )}
              </FormField>

              <FormField label="คำอธิบายสินค้า" className="md:col-span-2">
                {ed("description") ? (
                  <FieldHistory k="product.description" value={form.description} onPick={(v) => setForm({ ...form, description: v })}>
                    <PillTextarea
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      placeholder="รายละเอียดสินค้าสำหรับเอกสาร..."
                      rows={4}
                    />
                  </FieldHistory>
                ) : (
                  <div className={cn("px-2.5 py-1.5 text-[14px] border-b border-white/15 min-h-[60px] whitespace-pre-wrap", form.description ? "text-white/85" : "text-white/35")}>
                    {form.description || "ยังไม่มีคำอธิบาย"}
                  </div>
                )}
              </FormField>
              <FormField label="หมวดย่อย">
                {ed("subCategory") ? <ChoiceInput historyKey="product.subCategory" value={form.subCategory} onChange={(v) => setForm({ ...form, subCategory: v })} options={choices.subCategory} placeholder="เลือกหรือพิมพ์หมวดย่อย" className="w-full" /> : <ReadonlyFieldValue>{form.subCategory || "—"}</ReadonlyFieldValue>}
              </FormField>
              <FormField label="รุ่น">
                {ed("model") ? <PillInput value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="รุ่นของผู้ผลิต" className="w-full" /> : <ReadonlyFieldValue>{form.model || "—"}</ReadonlyFieldValue>}
              </FormField>
              <FormField label="รหัสผู้ผลิต">
                {ed("partNumber") ? <PillInput value={form.partNumber} onChange={(e) => setForm({ ...form, partNumber: e.target.value })} placeholder="รหัสสินค้าของผู้ผลิต/แบรนด์" className="w-full font-mono" /> : <ReadonlyFieldValue mono>{form.partNumber || "—"}</ReadonlyFieldValue>}
              </FormField>
              <FormField label="รับประกัน (เดือน)">
                {ed("warrantyMonths") ? <PillInput inputMode="numeric" value={String(form.warrantyMonths || "")} onChange={(e) => setForm({ ...form, warrantyMonths: Number(e.target.value.replace(/[^\d]/g, "")) || 0 })} placeholder="เช่น 12" className="w-full font-mono" /> : <ReadonlyFieldValue>{form.warrantyMonths ? `${form.warrantyMonths} เดือน` : "—"}</ReadonlyFieldValue>}
              </FormField>
              <FormField label="สถานะสินค้า">
                {ed("lifecycleStatus") ? (
                  <PillSelect noUsageSort value={form.lifecycleStatus} onChange={(e) => setForm({ ...form, lifecycleStatus: e.target.value })} className="w-full">
                    {LIFECYCLE.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                  </PillSelect>
                ) : <ReadonlyFieldValue>{LIFECYCLE.find((x) => x.value === form.lifecycleStatus)?.label || form.lifecycleStatus}</ReadonlyFieldValue>}
              </FormField>
              <FormField label="ลิงก์ datasheet">
                {ed("datasheetUrl") ? <PillInput value={form.datasheetUrl} onChange={(e) => setForm({ ...form, datasheetUrl: e.target.value })} placeholder="https://..." className="w-full" /> : (
                  <div className="px-2.5 py-1.5 text-[14px] border-b border-white/15 truncate">
                    {form.datasheetUrl ? <a href={form.datasheetUrl} target="_blank" rel="noreferrer" className="text-nexus-teal hover:underline">เปิด datasheet</a> : <span className="text-white/35">—</span>}
                  </div>
                )}
              </FormField>
            </div>
          </FormCard>
        )}

        {/* คุณลักษณะเฉพาะเป็นข้อ ๆ (AI อ่าน datasheet ได้) — ใช้ในร่าง TOR · คอลัมน์หลักให้เห็นประโยคเต็ม */}
        {activeTab === "overview" && <SpecItemsCard product={product} />}
        {/* สินค้ากลาง (ราคากลาง BOM) ↔ รุ่นที่ซื้อจริง */}
        {activeTab === "overview" && <RealModelsCard product={product} />}

        {/* Tab: Pricing */}
        {activeTab === "pricing" && (
          <>
            <FormCard title="โครงสร้างราคาและต้นทุน" icon={<DollarSign size={15} />} accent="warning">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
                <FormField label={`ราคาเสนอโครงการ (บาท/${isMultiUnit ? mainUnit.unit : unitLabel})`}>
                  {ed("priceProject") ? (
                    <PillInput
                      type="number"
                      value={form.priceProject}
                      onChange={(e) => setForm({ ...form, priceProject: Number(e.target.value) })}
                      className="w-full font-mono mono-numbers"
                    />
                  ) : (
                    <ReadonlyFieldValue mono>฿{form.priceProject.toLocaleString(undefined, { minimumFractionDigits: 2 })}</ReadonlyFieldValue>
                  )}
                </FormField>

                <FormField
                  label={`ราคาขายปลีก (บาท/${isMultiUnit ? mainUnit.unit : unitLabel})`}
                  hint={isMultiUnit ? "แก้ราคาที่ตารางหน่วยด้านล่าง" : undefined}
                >
                  {!isMultiUnit && ed("pricePOS") ? (
                    <PillInput
                      type="number"
                      value={form.pricePOS}
                      onChange={(e) => setForm({ ...form, pricePOS: Number(e.target.value) })}
                      className="w-full font-mono mono-numbers"
                    />
                  ) : (
                    <ReadonlyFieldValue mono>
                      ฿{form.pricePOS.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </ReadonlyFieldValue>
                  )}
                </FormField>

                <FormField label={`ราคาส่ง (บาท/${isMultiUnit ? mainUnit.unit : unitLabel})`}>
                  {ed("priceWholesale") ? (
                    <PillInput inputMode="decimal" value={String(form.priceWholesale || "")} onChange={(e) => setForm({ ...form, priceWholesale: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} className="w-full font-mono mono-numbers" />
                  ) : (
                    <ReadonlyFieldValue mono>฿{form.priceWholesale.toLocaleString(undefined, { minimumFractionDigits: 2 })}</ReadonlyFieldValue>
                  )}
                </FormField>

                {/* ต้นทุนเฉลี่ยคำนวณจากการรับสินค้าเท่านั้น (แก้ตรงจะทำให้มูลค่าสต็อกไม่ตรงบัญชี) */}
                <FormField label={`ต้นทุนเฉลี่ย (บาท/${isMultiUnit ? mainUnit.unit : unitLabel} · คำนวณอัตโนมัติ)`}>
                  <ReadonlyFieldValue mono className="text-nexus-teal">฿{costWACDisplay.toLocaleString(undefined, { minimumFractionDigits: 2 })}</ReadonlyFieldValue>
                </FormField>
                {/* ราคากลาง (BOM) — ใช้คิดต้นทุนงานบริการแบบ BOM ก่อนต้นทุนเฉลี่ย · แก้ที่ คลัง › ราคากลาง */}
                {Number((product as any)?.refCost) > 0 && (() => { const rp = product as any; return (
                  <FormField label={`ราคากลาง BOM (${rp.bomCode || "-"})`} className="md:col-span-2">
                    <Link href="/inventory/ref-prices" className={cn("block px-2.5 py-1 font-mono font-semibold text-[15px] border-b border-white/15 hover:border-nexus-teal/40",
                      rp.refCostStatus === "Y" ? "text-danger" : rp.refCostStatus === "WEB" ? "text-nexus-blue" : "text-white")}
                      title={String(rp.refCostSource || "")} data-product-refcost>
                      ฿{Number(rp.refCost).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      <span className="ml-2 text-[11px] font-normal text-white/50">{rp.refCostStatus === "Y" ? "ประมาณการ ต้องยืนยัน" : rp.refCostStatus === "WEB" ? "ราคาเว็บ" : "ไฟล์บริษัท"}{Number(rp.refCostPer) > 1 ? ` · 1 ${refCostUnitLabel(rp)} = ${rp.refCostPer} ${rp.refCostUnit}` : ""}</span>
                    </Link>
                  </FormField>
                ); })()}
              </div>

              {/* Margin Indicator */}
              <div className="flex flex-col md:flex-row gap-4 pt-2">
                <div className="flex-1 p-5 rounded-2xl bg-nexus-teal/5 border border-nexus-teal/15 flex flex-col items-center justify-center gap-2">
                  <span className="text-[11px] font-semibold text-nexus-teal">อัตรากำไรโครงการ</span>
                  <div className={cn("text-3xl font-bold font-mono", margin >= 20 ? "text-nexus-teal" : margin >= 0 ? "text-warning" : "text-danger")}>
                    {margin}%
                  </div>
                  <span className="text-xs text-white/40 font-bold truncate max-w-full" title={`กำไรต่อ ${isMultiUnit ? mainUnit.unit : unitLabel}: ฿${(form.priceProject - costWACDisplay).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}>
                    กำไรต่อ {isMultiUnit ? mainUnit.unit : unitLabel}: ฿{(form.priceProject - costWACDisplay).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {!isService && <div className="flex-1 p-5 rounded-2xl bg-white/[0.02] border border-white/5 flex flex-col items-center justify-center gap-2">
                  <span className="text-[11px] font-semibold text-white/45">มูลค่าคงคลังรวม</span>
                  <div className="text-2xl font-bold font-mono text-nexus-blue">
                    ฿{totalValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                  </div>
                  <span className="text-xs text-white/40 font-bold truncate max-w-full" title={`${form.onHand.toLocaleString()} ${unitLabel} × ฿${form.costWAC.toLocaleString()}/${unitLabel}`}>
                    {form.onHand.toLocaleString()} {unitLabel} × ฿{form.costWAC.toLocaleString()}/{unitLabel}
                  </span>
                </div>}
              </div>
            </FormCard>

            {/* การ์ดสินค้าหลายหน่วย (ซ่อนระหว่างโหมดแก้ไข กันแปลงหน่วยพร้อมฟอร์มที่ยังไม่ได้บันทึก) */}
            {isEditMode ? (
              !isService && (
                <div className="flex items-center gap-3 p-4 rounded-2xl bg-white/[0.03] border border-white/10 text-white/65">
                  <Lock size={15} className="text-white/45 shrink-0" />
                  <p className="text-[12px] font-medium">บันทึกหรือยกเลิกการแก้ไขก่อน จึงตั้งหน่วยสินค้าได้</p>
                </div>
              )
            ) : (
              <ProductUnitsCard product={product} />
            )}
          </>
        )}

        {/* Tab: Stock Control */}
        {activeTab === "stock" && !isService && (
          <FormCard title="การควบคุมระดับพัสดุ" icon={<Box size={15} />} accent="teal">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              {/* ยอดคงเหลือ/ยอดจองเปลี่ยนผ่านการรับสินค้า เบิก หรือจองตามใบสั่งขายเท่านั้น (ไม่ให้แก้ตรง) */}
              <FormField label="ระดับสต็อกปัจจุบัน" hint={onHandSt.baseText ? `รวม ${onHandSt.baseText}` : undefined}>
                <ReadonlyFieldValue mono className="text-nexus-teal" title={onHandSt.baseText ?? undefined}>
                  {onHandSt.text}
                </ReadonlyFieldValue>
              </FormField>

              <FormField label="ถูกจองใช้งาน" hint={reservedSt.baseText ? `รวม ${reservedSt.baseText}` : undefined}>
                <ReadonlyFieldValue mono className="text-warning" title={reservedSt.baseText ?? undefined}>
                  {reservedSt.text}
                </ReadonlyFieldValue>
              </FormField>

              <FormField label="พร้อมใช้งาน" hint={availableSt.baseText ? `รวม ${availableSt.baseText}` : undefined}>
                <ReadonlyFieldValue mono className="text-nexus-blue" title={availableSt.baseText ?? undefined}>
                  {availableSt.text}
                </ReadonlyFieldValue>
              </FormField>

              <FormField
                label="ระดับแจ้งเตือนขั้นต่ำ"
                unit={!isMultiUnit ? `(${unitLabel})` : undefined}
                error={ed("minStock") ? stockLevelErrors.min : undefined}
                hint={!ed("minStock") && minStockSt.baseText ? `รวม ${minStockSt.baseText}` : undefined}
              >
                {ed("minStock") ? (
                  isMultiUnit ? (
                    <div className="flex items-center gap-2">
                      <PillInput
                        type="text"
                        inputMode="decimal"
                        value={form.minStockText}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const parsed = parseStockLevelInput(raw);
                          setForm({ ...form, minStockText: raw, minStock: parsed ?? 0 });
                        }}
                        placeholder="0"
                        className="flex-1 min-w-0 font-mono mono-numbers"
                        data-stock-level-min-qty
                      />
                      <PillSelect
                        noUsageSort
                        value={form.minStockUnit || mainUnit.unit}
                        onChange={(e) => setForm({ ...form, minStockUnit: e.target.value })}
                        className="w-28 shrink-0"
                        aria-label="หน่วยระดับแจ้งเตือนขั้นต่ำ"
                        data-stock-level-min-unit
                      >
                        {stockLevelUnits.map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </PillSelect>
                    </div>
                  ) : (
                    <PillInput
                      type="text"
                      inputMode="decimal"
                      value={form.minStockText}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = parseStockLevelInput(raw);
                        setForm({ ...form, minStockText: raw, minStock: parsed ?? 0 });
                      }}
                      placeholder="0"
                      className="w-full font-mono mono-numbers"
                    />
                  )
                ) : (
                  <ReadonlyFieldValue mono title={minStockSt.baseText ?? undefined}>
                    {minStockSt.text}
                  </ReadonlyFieldValue>
                )}
              </FormField>

              <FormField
                label="จุดสั่งซื้อ"
                unit={!isMultiUnit ? `(${unitLabel})` : undefined}
                error={ed("reorderPoint") ? stockLevelErrors.reorder : undefined}
                hint={
                  ed("reorderPoint")
                    ? "ใช้กับหน้าสั่งซื้อตามจุดสั่งซื้อ"
                    : reorderDisplayVal && reorderSt.baseText
                      ? `รวม ${reorderSt.baseText}`
                      : "ใช้กับหน้าสั่งซื้อตามจุดสั่งซื้อ"
                }
              >
                {ed("reorderPoint") ? (
                  isMultiUnit ? (
                    <div className="flex items-center gap-2">
                      <PillInput
                        type="text"
                        inputMode="decimal"
                        value={form.reorderPointText}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const parsed = parseStockLevelInput(raw);
                          setForm({ ...form, reorderPointText: raw, reorderPoint: parsed ?? 0 });
                        }}
                        placeholder="0"
                        className="flex-1 min-w-0 font-mono mono-numbers"
                        data-stock-level-reorder-qty
                      />
                      <PillSelect
                        noUsageSort
                        value={form.reorderPointUnit || mainUnit.unit}
                        onChange={(e) => setForm({ ...form, reorderPointUnit: e.target.value })}
                        className="w-28 shrink-0"
                        aria-label="หน่วยจุดสั่งซื้อ"
                        data-stock-level-reorder-unit
                      >
                        {stockLevelUnits.map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </PillSelect>
                    </div>
                  ) : (
                    <PillInput
                      type="text"
                      inputMode="decimal"
                      value={form.reorderPointText}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = parseStockLevelInput(raw);
                        setForm({ ...form, reorderPointText: raw, reorderPoint: parsed ?? 0 });
                      }}
                      placeholder="0"
                      className="w-full font-mono mono-numbers"
                    />
                  )
                ) : (
                  <ReadonlyFieldValue mono tone={reorderDisplayVal ? "default" : "muted"} title={reorderDisplayVal ? (reorderSt.baseText ?? undefined) : undefined}>
                    {reorderDisplayVal ? reorderSt.text : "ยังไม่ตั้ง"}
                  </ReadonlyFieldValue>
                )}
              </FormField>

              <FormField
                label="สต็อกสูงสุด"
                unit={!isMultiUnit ? `(${unitLabel})` : undefined}
                error={ed("maxStock") ? stockLevelErrors.max : undefined}
                hint={
                  ed("maxStock")
                    ? "ระดับที่เติมให้ถึง"
                    : maxStockDisplayVal && maxStockSt.baseText
                      ? `รวม ${maxStockSt.baseText}`
                      : "ระดับที่เติมให้ถึง"
                }
              >
                {ed("maxStock") ? (
                  isMultiUnit ? (
                    <div className="flex items-center gap-2">
                      <PillInput
                        type="text"
                        inputMode="decimal"
                        value={form.maxStockText}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const parsed = parseStockLevelInput(raw);
                          setForm({ ...form, maxStockText: raw, maxStock: parsed ?? 0 });
                        }}
                        placeholder="0"
                        className="flex-1 min-w-0 font-mono mono-numbers"
                        data-stock-level-max-qty
                      />
                      <PillSelect
                        noUsageSort
                        value={form.maxStockUnit || mainUnit.unit}
                        onChange={(e) => setForm({ ...form, maxStockUnit: e.target.value })}
                        className="w-28 shrink-0"
                        aria-label="หน่วยสต็อกสูงสุด"
                        data-stock-level-max-unit
                      >
                        {stockLevelUnits.map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </PillSelect>
                    </div>
                  ) : (
                    <PillInput
                      type="text"
                      inputMode="decimal"
                      value={form.maxStockText}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = parseStockLevelInput(raw);
                        setForm({ ...form, maxStockText: raw, maxStock: parsed ?? 0 });
                      }}
                      placeholder="0"
                      className="w-full font-mono mono-numbers"
                    />
                  )
                ) : (
                  <ReadonlyFieldValue mono tone={maxStockDisplayVal ? "default" : "muted"} title={maxStockDisplayVal ? (maxStockSt.baseText ?? undefined) : undefined}>
                    {maxStockDisplayVal ? maxStockSt.text : "ยังไม่ตั้ง"}
                  </ReadonlyFieldValue>
                )}
              </FormField>
            </div>

            {/* Stock Status Visual */}
            <div className={cn(
              "p-4 rounded-2xl border flex items-center gap-4",
              isOut ? "bg-danger/5 border-danger/20" :
              isLow ? "bg-warning/5 border-warning/20" :
              "bg-nexus-teal/5 border-nexus-teal/20"
            )}>
              {isOut ? <AlertTriangle size={20} className="text-danger shrink-0" /> :
               isLow ? <AlertTriangle size={20} className="text-warning shrink-0" /> :
               <CheckCircle2 size={20} className="text-nexus-teal shrink-0" />}
              <div>
                <p className={cn("text-[12px] font-semibold", isOut ? "text-danger" : isLow ? "text-warning" : "text-nexus-teal")}>
                  {stockLabel}
                </p>
                <p className="text-[11px] text-white/45 font-medium mt-0.5">
                  {isOut ? "สินค้าหมดคลัง กรุณาดำเนินการสั่งซื้อทันที" :
                   isLow ? `ต่ำกว่าระดับขั้นต่ำ (${minStockSt.text}) แนะนำเติมสต็อก` :
                   `อยู่ในระดับปลอดภัย (เกินขั้นต่ำ ${safeMarginSt.text})`}
                </p>
              </div>
            </div>
          </FormCard>
        )}

        {/* Tab: Movement History */}
        {activeTab === "history" && (
          <GlassCard className="p-0 overflow-hidden border-white/5 bg-black/15">
            <div className="p-4 border-b border-white/5 flex items-center gap-3">
              <Activity size={16} className="text-nexus-teal" />
              <h3 className="text-[12px] font-medium text-nexus-teal uppercase tracking-widest">
                ประวัติการเคลื่อนไหว
              </h3>
            </div>
            <NexusTable 
              headers={["เลขที่ธุรกรรม", "ประเภทธุรกรรม", "จำนวน", "เส้นทางจัดส่ง / โอนย้าย", "ผู้บันทึกรายการ"]}
              minWidth="min-w-[600px]"
            >
              {movements.length === 0 ? (
                <NexusTableRow>
                  <NexusTableCell colSpan={5} className="p-16 text-center text-white/20">
                    <span className="text-[12px] font-medium tracking-widest uppercase">ยังไม่มีประวัติการเคลื่อนไหว</span>
                  </NexusTableCell>
                </NexusTableRow>
              ) : (
                movements.map((move) => (
                  <NexusTableRow key={move.id}>
                    <NexusTableCell variant="code">{move.transactionId}</NexusTableCell>
                    <NexusTableCell align="center">
                      <StatusBadge
                        status={move.type === "IN" ? "active" : move.type === "OUT" ? "danger" : "pending"}
                        label={move.type}
                      />
                    </NexusTableCell>
                    {(() => {
                      const mvSt = stockText(product, Number(move.quantity || 0), settings.locale);
                      return (
                        <NexusTableCell mono className="whitespace-nowrap text-right" title={mvSt.baseText ?? undefined}>
                          {mvSt.text}
                        </NexusTableCell>
                      );
                    })()}
                    <NexusTableCell variant="text" className="font-mono text-[11px] text-white/40 uppercase">
                      {move.fromLocation || "EXTERNAL"} &rarr; {move.toLocation || "MAIN-WH"}
                    </NexusTableCell>
                    <NexusTableCell variant="text" className="text-xs font-semibold text-white/50">{move.userId || "System"}</NexusTableCell>
                  </NexusTableRow>
                ))
              )}
            </NexusTable>
          </GlassCard>
        )}
      </div>
    </div>
  );

  const rightSidebar = (
    <div className="space-y-3">
      {/* Quick Stats Card */}
      <FormCard
        title="สรุปข้อมูลสินค้า"
        icon={<ShieldCheck size={15} />}
        headerRight={!isEditMode ? (
          <span className="flex items-center gap-1 text-[11px] text-white/40 font-medium">
            <Lock size={11} /> โหมดดูข้อมูล
          </span>
        ) : undefined}
        cleanForm={false}
      >
        <div className="space-y-2.5">
          <FormField label="รหัส SKU"><ReadonlyFieldValue mono>{form.sku || "—"}</ReadonlyFieldValue></FormField>
          <FormField label="หมวดหมู่"><ReadonlyFieldValue>{form.category || "—"}</ReadonlyFieldValue></FormField>
          <FormField label="แบรนด์"><ReadonlyFieldValue>{form.brand || "—"}</ReadonlyFieldValue></FormField>
          <FormField label="หน่วยนับ"><ReadonlyFieldValue>{isMultiUnit ? `${unitLabel} (หลายหน่วย)` : (unitLabel || "—")}</ReadonlyFieldValue></FormField>
        </div>

        {isService ? (
          <p className="pt-2 border-t border-white/5 text-[12px] text-white/55" data-service-no-stock>งานบริการไม่ต้องมีสต็อก ใส่จำนวนในใบเสนอราคาได้เลย ระบบคิดต้นทุนและตัดวัสดุตามสูตรด้านล่างให้</p>
        ) : <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/5">
          <div className="p-3 rounded-xl bg-nexus-teal/5 border border-nexus-teal/10 text-center min-w-0" title={onHandSt.baseText ?? undefined}>
            <span className="text-[11px] font-semibold text-white/45 block">คงเหลือในคลัง</span>
            <span className="text-base font-bold text-nexus-teal mt-1 block mono-numbers break-words">{onHandSt.text}</span>
            {onHandSt.baseText && (
              <span className="text-[11px] text-white/45 block truncate mono-numbers" title={onHandSt.baseText}>{onHandSt.baseText}</span>
            )}
          </div>
          <div className="p-3 rounded-xl bg-white/10 border border-white/10 text-center min-w-0" title={reservedSt.baseText ?? undefined}>
            <span className="text-[11px] font-semibold text-white/45 block">ถูกจองไว้</span>
            <span className="text-base font-bold text-warning mt-1 block mono-numbers break-words">{reservedSt.text}</span>
            {reservedSt.baseText && (
              <span className="text-[11px] text-white/45 block truncate mono-numbers" title={reservedSt.baseText}>{reservedSt.baseText}</span>
            )}
          </div>
        </div>}
      </FormCard>

      {/* เอกสารประกอบสินค้า (datasheet คู่มือ ใบรับรอง) — ทุกคนที่ดูสินค้าได้เปิดดูได้ แนบ/ลบโดยผู้มีสิทธิ์คลังสินค้า */}
      <FormCard title="เอกสารประกอบสินค้า" icon={<FileText size={15} />} cleanForm={false}>
        <AttachmentPicker ownerType="product" ownerId={productId} hint="Datasheet คู่มือ ใบรับรอง (PDF หรือรูป) · คลิกไฟล์เพื่อเปิดดู" />
      </FormCard>

      {/* ผู้ขายสินค้านี้ (ผูกจากหน้าผู้ขาย › สินค้าที่ขาย) */}
      <ProductSuppliersBox config={(product as any).supplierConfig} product={product} />

      {/* ราคาทุนแต่ละล็อตที่รับเข้า เทียบต้นทุนเฉลี่ย */}
      {companyId && String((product as any).itemType || "").toUpperCase() === "SERVICE"
        ? <div id="service-recipe" className="scroll-mt-4"><ServiceRecipeCard companyId={companyId} product={product} canEdit={can(roles, "inventory:edit")} /></div>
        : companyId && <><ProductLotsCard companyId={companyId} productId={productId} unit={unitLabel} /><ProductCostHistory companyId={companyId} productId={productId} /></>}

      {/* Actions Card */}
      <FormCard title="การดำเนินการด่วน" cleanForm={false}>
        {(canFull || canSalesInfo) && (
          <PillButton
            className="w-full text-xs shadow-neon-teal"
            onClick={() => { setActiveTab("overview"); enterEditMode(); }}
            disabled={isEditMode}
          >
            <Edit3 size={14} /> {canFull ? "แก้ไขข้อมูลสินค้า" : "แก้ไขรายละเอียด/สเปก"}
          </PillButton>
        )}
        <PillButton
          variant="glass"
          className="w-full text-xs border-nexus-blue/20 text-nexus-blue"
          onClick={() => setActiveTab("history")}
        >
          <History size={14} /> ดูประวัติการเคลื่อนไหว
        </PillButton>
        <PillButton
          variant="glass"
          className="w-full text-xs border-white/5"
          onClick={() => router.back()}
        >
          <ChevronLeft size={14} /> กลับหน้าคลังพัสดุ
        </PillButton>
      </FormCard>

      {/* Margin Indicator (when on pricing tab) */}
      {activeTab === "pricing" && (
        <FormCard cleanForm={false} className="text-center space-y-2">
          <span className="text-[11px] font-semibold text-nexus-teal block">อัตรากำไรขั้นต้นโครงการ</span>
          <div className={cn("text-4xl font-bold font-mono", margin >= 20 ? "text-nexus-teal" : margin >= 0 ? "text-warning" : "text-danger")}>
            {margin}%
          </div>
          <span className="text-xs text-white/45 font-medium block truncate" title={`กำไรต่อ ${isMultiUnit ? mainUnit.unit : unitLabel}: ฿${(form.priceProject - costWACDisplay).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}>
            กำไรต่อ {isMultiUnit ? mainUnit.unit : unitLabel}: ฿{(form.priceProject - costWACDisplay).toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </span>
        </FormCard>
      )}
    </div>
  );

  return (
    <>
      <NexusPageLayout
        header={headerContent}
        leftContent={leftContent}
        rightSidebar={rightSidebar}
      />
      <Toast
        message={toast.message}
        isVisible={toast.isVisible}
        type={toast.type}
        onClose={() => setToast((prev) => ({ ...prev, isVisible: false }))}
      />
    </>
  );
}
