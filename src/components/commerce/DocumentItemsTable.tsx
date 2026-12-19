"use client";

import React, { useState, useMemo, useRef, useLayoutEffect, useEffect } from "react";
import { Plus, Trash2, Search, ChevronUp, ChevronDown, CornerDownRight, AlignLeft, Copy, AlertTriangle } from "lucide-react";
import { PillButton, Modal, cn, PillInput, PillSelect } from "@/components/ui/Base";
import { formatCurrency, calculateLineGP } from "@/lib/erp-logic";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useProducts } from "@/hooks/useProducts";
import { normalizeRecipe, recipeCost, recipeDetails } from "@/lib/service-recipe";
import { materialUnitCost } from "@/lib/ref-prices";
import { PriceBasePanel } from "@/components/commerce/PriceBasePanel";
import { useAuth } from "@/context/AuthContext";
import { CatalogMatches } from "@/components/commerce/CatalogMatches";
import { can, canViewCost } from "@/lib/permissions";
import { SupplierPriceSelector } from "@/components/inventory/SupplierPriceSelector";
import { SciFiDropdownPortal } from "@/components/ui/SmartComponents";
import { FieldHistory } from "@/components/ui/FieldHistory";
import { BomCalculator } from "@/components/inventory/BomCalculator";
import { QuoteBomPanel } from "@/components/commerce/QuoteBomPanel";
import { useBom } from "@/hooks/useBom";
import { applyLineInputs, lineInputs, lineSpec, lineWarnings, linePriceByMarkup } from "@/lib/bom-quote";
import { exVat, isAutoPriceApplied, withAutoPrice } from "@/lib/vat-markup";
import { hasLineContent } from "@/lib/item-draft";
import { useNumberText } from "@/hooks/useNumberText";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { THAI_DEFAULTS } from "@/lib/company-settings";
import { lineAmounts, lineDiscountTypeOf, priceBelowStandard } from "@/lib/line-amounts";
import { computeDocTotals } from "@/lib/doc-totals";
import { lineUnitOptions, purchaseLineForUnit, saleLineForUnit, type PurchaseLineOptions } from "@/lib/line-units";
import { productBaseUnit } from "@/lib/product-units";
import { useBump } from "@/hooks/useMicroInteractions";
import { searchMatcher } from "@/lib/search-text";

const PURCHASE_PRICE_SOURCE_LABEL: Record<"SUPPLIER" | "AVERAGE" | "NONE", string> = {
  SUPPLIER: "ราคาล่าสุดของผู้ขาย",
  AVERAGE: "ต้นทุนเฉลี่ย",
  NONE: "ยังไม่มีราคา กรุณากรอก",
};

export interface DocumentItemsTableProps {
  items: any[];
  onChange: (newItems: any[], summary?: { subtotal: number, taxAmount: number, grandTotal: number }) => void;
  isLocked?: boolean;
  taxType?: any;
  /** อัตรา VAT ที่ต้องบวกในราคาต่อหน่วย (เฉพาะใบเสนอราคาโหมดรวม VAT ต่อชิ้น) */
  markupVatRate?: number;
  /** VAT ของใบ: included = ราคาต่อหน่วยรวม VAT แล้ว — กำไรและ markup คิดจากราคาก่อน VAT */
  priceVat?: { rate: number; included: boolean };
  priceDeviationWarningPercent?: number;
  /** ลูกค้าของเอกสาร — ใช้ฐานราคา "ราคาล่าสุดที่ขายลูกค้ารายนี้" */
  customerId?: string;
  /** เลขเอกสาร (เช่น QT-…) — ส่งต่อเป็นที่มาเมื่อสร้างใบขอซื้อจาก BOM ทั้งใบ */
  docRef?: string;
  /** โหมดเลือกหน่วยสินค้า ("sale" = เอกสารขาย, "purchase" = ใบขอซื้อ/ใบสั่งซื้อ) */
  unitMode?: "sale" | "purchase";
  /** ตัวเลือกคำนวณราคาซื้อเริ่มต้นสำหรับ unitMode="purchase" */
  purchaseOptions?: PurchaseLineOptions;
}

/* ---------------------------------------------------------------------------
 * คอลัมน์ปรับตามความกว้างจริงของตาราง (13"-27" และหน้าที่วางตารางในพื้นที่แคบ)
 * - ทุกแถวเป็นบรรทัดเดียว ไม่มี scrollbar แนวนอน
 * - คอลัมน์ที่ไม่พอแสดง ย้ายไปอยู่ในแผง "รายละเอียดเพิ่มเติม" ของแต่ละรายการ (ข้อมูลไม่หาย)
 * ------------------------------------------------------------------------- */
type ColKey = "seq" | "type" | "sku" | "name" | "more" | "qty" | "unit" | "price" | "discount" | "wht" | "amount" | "actions";
type Tier = "full" | "mid" | "small" | "compact";

const COL_LABEL: Record<ColKey, string> = {
  seq: "ที่", type: "ประเภท", sku: "รหัสสินค้า", name: "รายการสินค้า / บริการ", more: "",
  qty: "จำนวน", unit: "หน่วย", price: "ราคา/หน่วย", discount: "ส่วนลด", wht: "WHT %", amount: "จำนวนเงิน", actions: "",
};
const COL_ALIGN: Partial<Record<ColKey, string>> = { name: "text-left", price: "text-right", amount: "text-right" };

// ความกว้างแต่ละคอลัมน์ต่อระดับ (ผลรวม + ช่องว่าง ต้องไม่เกินเกณฑ์ใน pickTier · ราคา/ส่วนลด/จำนวนเงินรองรับ 1,234,567.89 ครบ)
const TIER_COLUMNS: Record<Tier, [ColKey, string][]> = {
  full: [["seq", "26px"], ["type", "70px"], ["sku", "90px"], ["name", "minmax(156px,1fr)"], ["more", "28px"], ["qty", "64px"], ["unit", "72px"], ["price", "110px"], ["discount", "112px"], ["wht", "54px"], ["amount", "112px"], ["actions", "54px"]],
  mid: [["seq", "26px"], ["sku", "88px"], ["name", "minmax(160px,1fr)"], ["more", "28px"], ["qty", "62px"], ["price", "110px"], ["amount", "112px"], ["actions", "54px"]],
  small: [["seq", "26px"], ["name", "minmax(140px,1fr)"], ["more", "28px"], ["qty", "62px"], ["price", "110px"], ["amount", "112px"], ["actions", "54px"]],
  compact: [["seq", "24px"], ["name", "minmax(100px,1fr)"], ["more", "28px"], ["qty", "56px"], ["amount", "108px"]],
};

function pickTier(width: number): Tier {
  if (width >= 1040) return "full";
  if (width >= 710) return "mid";
  if (width >= 590) return "small";
  return "compact";
}

const gridStyle = (tier: Tier): React.CSSProperties => ({
  gridTemplateColumns: TIER_COLUMNS[tier].map(([, w]) => w).join(" "),
});

// คงไว้เพื่อความเข้ากันได้กับโค้ดที่ import ไปใช้
export const ITEM_GRID = "grid items-center gap-x-1.5";

const CompactVerticalStepperInput = ({
  value,
  onChange,
  min = 0,
  isDraft = false,
  inPanel = false,
}: {
  value: number;
  onChange: (val: number) => void;
  min?: number;
  isDraft?: boolean;
  inPanel?: boolean;
}) => {
  const field = useNumberText({ value, min, onType: onChange, onRevert: onChange });
  const bumped = useBump(value);
  return (
    <div
      className={cn(
        "nexus-input relative flex items-center border rounded-full h-[var(--control-h-sm)] w-full group/stepper transition-colors focus-within:border-nexus-teal focus-within:bg-white/[0.04]",
        inPanel
          ? "bg-black/20 border-white/20 hover:border-white/30"
          : cn(
              isDraft ? "bg-white/[0.02] border-white/15" : "bg-transparent border-transparent",
              "group-hover/row:border-white/15 group-hover/row:bg-white/[0.02]",
              "group-focus-within/row:border-white/15 group-focus-within/row:bg-white/[0.02]",
              "hover:border-white/30"
            )
      )}
    >
      <PillInput
        {...field}
        placeholder="1"
        className={cn(
          "flex-1 w-full h-full bg-transparent border-0 backdrop-blur-none text-center font-mono text-[12px] font-black text-white px-1 focus:outline-none focus:border-0 focus:bg-transparent rounded-full not-italic",
          bumped && "mi-num-bump"
        )}
      />
      <div className="absolute right-1 top-1 bottom-1 flex flex-col items-center justify-between w-4 opacity-0 group-hover/stepper:opacity-100 group-focus-within/stepper:opacity-100 transition-opacity bg-black/40 rounded-full overflow-hidden border border-white/10">
        <button
          type="button"
          tabIndex={-1}
          aria-label="เพิ่มจำนวน"
          onClick={() => onChange(value + 1)}
          className="mi-press mi-focus w-full h-1/2 flex items-center justify-center text-nexus-teal hover:text-white hover:bg-nexus-teal/20"
        >
          <ChevronUp size={9} strokeWidth={3} />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="ลดจำนวน"
          onClick={() => onChange(Math.max(min, value - 1))}
          className="mi-press mi-focus w-full h-1/2 flex items-center justify-center text-nexus-teal hover:text-white hover:bg-nexus-teal/20"
        >
          <ChevronDown size={9} strokeWidth={3} />
        </button>
      </div>
    </div>
  );
};

const ProductPickerList = ({ products, onPick }: { products: any[], onPick: (p: any) => void }) => (
  <>
    <div className="sticky top-0 z-10 px-3 py-2 bg-surface-2/95 backdrop-blur-md border-b border-white/10 text-[12px] font-bold text-nexus-teal tracking-wider flex items-center justify-between gap-2">
      <span>เลือกรายการสินค้า</span>
      <span className="text-[12px] text-white/60 font-mono shrink-0">{products.length} รายการ</span>
    </div>
    <div className="max-h-[280px] overflow-y-auto custom-scrollbar divide-y divide-white/10">
      {products.length > 0 ? (
        products.map((p: any) => {
          const displaySku = p.sku || p.productCode || p.code || "";
          const displayName = p.name || p.productName || "ไม่ระบุชื่อสินค้า";
          const displayPrice = p.price ?? p.unitPrice ?? p.retailPrice ?? p.pricing?.pricePOS ?? p.pricing?.priceProject ?? 0;
          const displayStock = p.currentStock ?? p.stock ?? p.quantity;
          const isService = String(p.itemType || "").toUpperCase() === "SERVICE";
          const spec = String(p.details || p.description || "").replace(/\s+/g, " ").trim();
          return (
            <button
              key={p.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onPick(p);
              }}
              className="w-full text-left px-3 py-2 text-[12px] hover:bg-nexus-teal/15 focus:bg-nexus-teal/15 focus:outline-none flex flex-col gap-1 transition-colors cursor-pointer group/item"
            >
              {/* บรรทัด 1: ชื่อสินค้า (ตัวหนา ตัดบรรทัดได้) + ราคาชิดขวาคอลัมน์กว้างคงที่ */}
              <div className="flex items-start justify-between gap-3 w-full min-w-0">
                <span className="flex-1 min-w-0 font-bold text-white group-hover/item:text-nexus-teal break-words leading-snug">
                  {displayName}
                </span>
                <span className="w-[108px] shrink-0 text-right font-mono text-[12px] font-bold text-white/90 whitespace-nowrap">
                  {formatCurrency(displayPrice)}
                </span>
              </div>
              {/* บรรทัด 2: รหัส SKU (mono สี teal) + ป้ายคลัง/งานบริการ + สเปกย่อ 1 บรรทัด */}
              <div className="flex items-center gap-2 w-full min-w-0 text-[11px]">
                <span className="font-mono text-nexus-teal font-bold shrink-0 max-w-[180px] truncate" title={displaySku || undefined}>
                  {displaySku || "-"}
                </span>
                {isService ? (
                  <span className="text-[11px] font-medium border px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 leading-tight text-amber-300 bg-amber-400/10 border-amber-400/30">
                    {p.recipe?.materials?.length ? `งานบริการ · วัสดุ ${p.recipe.materials.length}` : "งานบริการ"}
                  </span>
                ) : displayStock !== undefined && (
                  <span
                    className={cn(
                      "text-[11px] font-medium border px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 leading-tight",
                      displayStock === 0
                        ? "text-danger bg-danger/10 border-danger/30 font-bold"
                        : "text-nexus-teal/80 bg-nexus-teal/10 border-nexus-teal/20"
                    )}
                  >
                    {displayStock === 0 ? "สินค้าหมดคลัง" : `คลัง: ${displayStock}`}
                  </span>
                )}
                {spec && spec !== displayName && (
                  <span className="flex-1 min-w-0 text-[11px] font-normal text-white/55 line-clamp-1 leading-snug" title={spec}>
                    {spec}
                  </span>
                )}
              </div>
            </button>
          );
        })
      ) : (
        <div className="p-4 text-center text-[12px] text-nexus-teal/50 font-mono">ไม่พบข้อมูลสินค้าในฐานข้อมูล</div>
      )}
    </div>
  </>
);

const InlineRow = ({
  item,
  index,
  tier,
  isDraft = false,
  updateItem,
  updateItemFields,
  onProductSelected,
  removeItem,
  duplicateItem,
  isLocked,
  availableProducts,
  priceDeviationWarningPercent = 10,
  customerId,
  bom,
  markupVatRate,
  includedVatRate = 0,
  whtRates = THAI_DEFAULTS.whtRates,
  unitMode,
  purchaseOptions
}: any) => {
  const { role, roles, checkPermission } = useAuth();
  const canEditProduct = checkPermission ? checkPermission("inventory:edit") : can(roles, "inventory:edit");
  const canSeeCost = canViewCost(roles);
  const [activeSearchField, setActiveSearchField] = useState<'sku' | 'name' | null>(null);
  const [searchTerm, setSearchTerm] = useState(item.productId ? item.name : "");
  const [isExpanded, setIsExpanded] = useState(false);
  const [unitChangeWarning, setUnitChangeWarning] = useState<string | null>(null);
  const unitOnFocus = useRef("");
  const priceManualOnFocus = useRef(false);

  const matchedProduct = useMemo(() => {
    if (!item.productId && !item.sku) return null;
    return availableProducts.find((p: any) => p.id === item.productId || (item.sku && (p.sku === item.sku || p.code === item.sku)));
  }, [availableProducts, item.productId, item.sku]);

  // หน่วยสินค้าหลายขนาด (เอกสารขาย unitMode="sale" หรือเอกสารซื้อ unitMode="purchase" สำหรับสินค้าปกติที่ไม่ใช่ BOM)
  const rawProduct = matchedProduct?.raw ?? matchedProduct ?? null;
  const isSaleMode = unitMode === "sale";
  const isPurchaseMode = unitMode === "purchase";
  const isUnitManagedRow = (isSaleMode || isPurchaseMode) && item.itemType === "PRODUCT" && !lineSpec(item);
  const unitOptions = useMemo(
    () => (isUnitManagedRow && rawProduct ? lineUnitOptions(rawProduct) : []),
    [isUnitManagedRow, rawProduct]
  );
  const isMultiUnit = unitOptions.length > 0;
  const baseUnit = rawProduct ? productBaseUnit(rawProduct) : (item.unit || "ชิ้น");
  const stockUnit = (isSaleMode || isPurchaseMode) ? baseUnit : (item.unit || "ชิ้น");
  const currentUnit = String(item.unit || "").trim();
  const unitSale = useMemo(
    () => (isSaleMode && isMultiUnit && rawProduct ? saleLineForUnit(rawProduct, currentUnit) : null),
    [isSaleMode, isMultiUnit, rawProduct, currentUnit]
  );
  const unitPurchase = useMemo(
    () => (isPurchaseMode && isMultiUnit && rawProduct ? purchaseLineForUnit(rawProduct, currentUnit, purchaseOptions) : null),
    [isPurchaseMode, isMultiUnit, rawProduct, currentUnit, purchaseOptions]
  );
  const isUnitInvalid = isMultiUnit && (isPurchaseMode ? unitPurchase === null : unitSale === null);

  const purchasePriceManual =
    isPurchaseMode &&
    item.autoPrice !== undefined &&
    item.autoPrice !== null &&
    Number(item.price || 0) !== Number(item.autoPrice || 0);
  const purchaseSourceKey: "SUPPLIER" | "AVERAGE" | "NONE" | null =
    isPurchaseMode && (item.priceSource === "SUPPLIER" || item.priceSource === "AVERAGE" || item.priceSource === "NONE")
      ? item.priceSource
      : null;
  const purchaseSourceText = purchaseSourceKey
    ? (purchasePriceManual ? "แก้ราคาเอง" : PURCHASE_PRICE_SOURCE_LABEL[purchaseSourceKey])
    : null;
  const isPurchasePriceMissing = isPurchaseMode && purchaseSourceKey === "NONE" && !Number(item.price || 0);

  const standardPrice = isPurchaseMode
    ? 0
    : isMultiUnit
      ? (unitSale ? Number(unitSale.price || 0) : 0)
      : matchedProduct ? Number(matchedProduct.price || 0) : 0;
  // งาน BOM มีตัวแปร: ราคาตามระยะของบรรทัด ไม่เทียบราคามาตรฐาน (ใช้เตือน markup แทน)
  // เทียบราคามาตรฐาน/ต้นทุนด้วยราคาก่อน VAT
  const netPrice = exVat(item.price, includedVatRate);
  const { below, percent: deviationPercent } = priceBelowStandard(netPrice, standardPrice, priceDeviationWarningPercent || 10);
  const isBelowStandard = !isPurchaseMode && !lineSpec(item) && below;

  const handleUnitChange = (nextUnit: string) => {
    if (isLocked || !rawProduct) return;
    if (isPurchaseMode) {
      const next = purchaseLineForUnit(rawProduct, nextUnit, purchaseOptions);
      if (!next) {
        setUnitChangeWarning(`หน่วย "${nextUnit || "-"}" ไม่อยู่ในสายหน่วยของสินค้านี้`);
        return;
      }
      setUnitChangeWarning(null);
      updateItemFields(item.id, {
        unit: next.unit,
        price: next.price,
        autoPrice: next.autoPrice,
        priceSource: next.priceSource,
        priceBase: undefined,
        vatMarkup: undefined,
      });
      return;
    }
    const next = saleLineForUnit(rawProduct, nextUnit);
    if (!next) return;
    setUnitChangeWarning(null);
    updateItemFields(
      item.id,
      withAutoPrice(
        {
          unit: next.unit,
          price: next.price,
          cost: next.cost,
          costPrice: next.costPrice,
          priceBase: undefined,
          vatMarkup: undefined,
        },
        markupVatRate,
        includedVatRate
      )
    );
  };

  const filteredProducts = useMemo(() => {
    if (!searchTerm || !searchTerm.trim()) return availableProducts;
    const lower = searchTerm.trim().toLowerCase();
    if (item.productId && (lower === (item.name || "").toLowerCase() || lower === (item.sku || "").toLowerCase())) {
      return availableProducts;
    }
    const hit = searchMatcher(searchTerm);
    return availableProducts.filter((p: any) =>
      hit(
        p.sku || p.productCode || p.code,
        p.name || p.productName,
        p.brand || p.raw?.brand,
        p.model || p.raw?.model
      )
    );
  }, [availableProducts, searchTerm, item.productId, item.name, item.sku]);

  const handleSelectProduct = (product: any) => {
    const pId = product.id;
    const pSku = product.sku || product.productCode || product.code || "";
    const pName = product.name || product.productName || "ไม่ระบุชื่อสินค้า";
    const pItemType = product.itemType || "PRODUCT";
    const raw = product.raw ?? product;
    const pStock = product.currentStock ?? product.stock ?? product.quantity ?? 0;

    setUnitChangeWarning(null);
    if (isPurchaseMode) {
      const purch = purchaseLineForUnit(raw, undefined, purchaseOptions);
      const pUnit = purch ? purch.unit : (product.unit || product.productUnit || "ชิ้น");
      const pPrice = purch ? purch.price : 0;
      const pCost = product.cost ?? product.costPrice ?? product.costWAC ?? product.pricing?.costWAC ?? 0;
      const selectedObj = {
        productId: pId,
        sku: pSku,
        name: pName,
        unit: pUnit,
        price: pPrice,
        autoPrice: purch ? purch.autoPrice : 0,
        priceSource: purch ? purch.priceSource : "NONE",
        cost: pCost,
        costPrice: pCost,
        currentStock: pStock,
        itemType: pItemType,
        whtRate: pItemType === 'SERVICE' || pItemType === 'LABOR' ? 3 : 0,
        details: product.details || product.description || "",
        datasheetUrl: product.datasheetUrl || "",
        recipe: product.recipe || null,
        priceBase: undefined,
        vatMarkup: undefined,
      };
      // เอกสารซื้อห้ามผ่าน withAutoPrice (withAutoPrice ใช้กับราคาขายเท่านั้น)
      if (onProductSelected) {
        onProductSelected(item.id, selectedObj);
      } else {
        updateItemFields(item.id, selectedObj);
      }
      setSearchTerm(pName);
      setActiveSearchField(null);
      return;
    }

    const baseSale = unitMode === "sale" && pItemType === "PRODUCT" && lineUnitOptions(raw).length > 0
      ? saleLineForUnit(raw, productBaseUnit(raw))
      : null;
    const pUnit = baseSale ? baseSale.unit : (product.unit || product.productUnit || "ชิ้น");
    const pPrice = baseSale ? baseSale.price : (product.price ?? product.unitPrice ?? product.retailPrice ?? product.pricing?.pricePOS ?? product.pricing?.priceProject ?? 0);
    const pCost = baseSale ? baseSale.cost : (product.cost ?? product.costPrice ?? product.costWAC ?? product.pricing?.costWAC ?? 0);

    const selectedObj = {
      productId: pId,
      sku: pSku,
      name: pName,
      unit: pUnit,
      price: pPrice,
      cost: pCost,
      costPrice: pCost,
      currentStock: pStock,
      itemType: pItemType,
      whtRate: pItemType === 'SERVICE' || pItemType === 'LABOR' ? 3 : 0,
      details: product.details || product.description || "",
      datasheetUrl: product.datasheetUrl || "",
      // สูตรงานบริการ (วัสดุต่อหน่วย + ค่าแรง) — ใช้ตัดวัสดุตอนส่งของ/เบิกงาน · ไม่มีสูตร = ล้างของเดิม
      recipe: product.recipe || null,
      priceBase: undefined,
      vatMarkup: undefined,
    };

    if (onProductSelected) {
      onProductSelected(item.id, withAutoPrice(selectedObj, markupVatRate, includedVatRate));
    } else {
      updateItemFields(item.id, withAutoPrice(selectedObj, markupVatRate, includedVatRate));
    }
    setSearchTerm(pName);
    setActiveSearchField(null);
  };

  const isGroupHeader = item.itemType === 'GROUP_HEADER';
  const hasDetails = !!(item.details || item.datasheetUrl);
  const isOutOfStock = item.itemType === 'PRODUCT' && item.currentStock !== undefined && Number(item.currentStock) === 0;

  // ยอดบรรทัดจากสูตรกลาง (src/lib/line-amounts.ts) ตรงกับยอดที่ server บันทึก
  const lineFinalAmount = lineAmounts(item).net;
  const lineGP = calculateLineGP(netPrice, item.cost ?? item.costPrice ?? 0);
  // งานบริการแบบสูตร BOM มีตัวแปร: กรอกระยะต่อบรรทัด + เตือนกำไรต่ำกว่า markup / ราคาประมาณการ
  const spec = bom ? lineSpec(item) : null;
  const bomWarn = spec ? lineWarnings(item, bom.settings, bom.resolve, includedVatRate) : [];
  const lowMarkup = bomWarn.find((w: any) => w.kind === "lowMarkup");
  const setPrice = (v: number) => (spec ? updateItemFields(item.id, { price: v, priceManual: true }) : updateItem(item.id, "price", v));

  const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const priceField = useNumberText({
    value: item.price, format: money, onType: setPrice,
    onRevert: (v) => updateItemFields(item.id, spec ? { price: v, priceManual: priceManualOnFocus.current } : { price: v }),
  });
  // ส่วนลดไม่ได้ดึงมาจากข้อมูลสินค้า: ลบจนว่าง = ไม่มีส่วนลด
  const discountField = useNumberText({
    value: item.discountValue,
    onType: (v) => updateItem(item.id, "discountValue", v),
    onRevert: () => updateItem(item.id, "discountValue", 0),
  });

  const handleItemTypeChange = (newType: string) => {
    let defaultWht = item.whtRate;
    if (newType === 'PRODUCT') defaultWht = 0;
    else if (newType === 'SERVICE' || newType === 'LABOR') defaultWht = 3;
    else if (newType === 'GROUP_HEADER') defaultWht = 0;

    updateItemFields(item.id, {
      itemType: newType,
      whtRate: defaultWht,
      ...(newType === 'GROUP_HEADER' ? { qty: 0, price: 0 } : {})
    });
  };

  if (isGroupHeader) {
    return (
      <div className="px-3 py-2 bg-nexus-teal/10 border-b border-nexus-teal/20 border-l-4 border-l-nexus-teal flex items-center justify-between gap-3 my-1">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <span className="text-[12px] font-bold text-nexus-teal tracking-widest px-2.5 py-0.5 rounded-full bg-nexus-teal/20 border border-nexus-teal/30 whitespace-nowrap">
            หัวข้อกลุ่ม
          </span>
          <input
            type="text"
            value={item.name || ""}
            onChange={(e) => updateItem(item.id, "name", e.target.value)}
            disabled={isLocked}
            placeholder="ระบุชื่อหัวข้อกลุ่ม (เช่น: หมวดหมู่อุปกรณ์เครือข่าย)..."
            className="flex-1 min-w-0 h-7 bg-transparent text-[12px] font-bold text-white focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1">
          {!isLocked && (
            <>
              <button type="button" onClick={() => duplicateItem(item.id)} className="p-1 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors" title="ทำซ้ำแถว">
                <Copy size={13} />
              </button>
              <button type="button" onClick={() => removeItem(item.id)} className="p-1 rounded-full text-danger/60 hover:text-danger hover:bg-danger/10 transition-colors" title="ลบแถว">
                <Trash2 size={13} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  /* ---------- ตัวแก้ไขแต่ละช่อง (ใช้ได้ทั้งในแถวและในแผงรายละเอียด) ---------- */

  const rowInputSurface = (inPanel = false) =>
    inPanel
      ? "bg-black/20 border-white/20 hover:border-white/30 focus:bg-white/[0.04] focus:border-nexus-teal"
      : cn(
          "backdrop-blur-none",
          isDraft ? "bg-white/[0.02] border-white/15" : "bg-transparent border-transparent",
          "group-hover/row:border-white/15 group-hover/row:bg-white/[0.02]",
          "group-focus-within/row:border-white/15 group-focus-within/row:bg-white/[0.02]",
          "hover:border-white/30 focus:border-nexus-teal focus:bg-white/[0.04]"
        );

  const rowTriggerSurface = (active: boolean, inPanel = false) =>
    active
      ? "border-nexus-teal ring-1 ring-nexus-teal/50 bg-black/50"
      : inPanel
        ? "bg-black/30 border-white/15 hover:border-nexus-teal/40 hover:bg-white/[0.04]"
        : cn(
            isDraft ? "bg-white/[0.02] border-white/15" : "bg-transparent border-transparent",
            "group-hover/row:border-white/15 group-hover/row:bg-white/[0.02]",
            "group-focus-within/row:border-white/15 group-focus-within/row:bg-white/[0.02]",
            "hover:border-nexus-teal/40 hover:bg-white/[0.04]"
          );

  const renderType = (inPanel = false) => !isLocked ? (
    <PillSelect
      value={item.itemType || 'PRODUCT'}
      onChange={(e) => handleItemTypeChange(e.target.value)}
      className={inPanel ? "h-8 px-2 pr-7 text-[12px] text-nexus-teal" : "h-8 px-1.5 text-[12px] text-nexus-teal"}
      aria-label="ประเภทรายการ"
    >
      <option value="PRODUCT">สินค้า</option>
      <option value="SERVICE">บริการ</option>
      <option value="LABOR">ค่าแรง</option>
      <option value="GROUP_HEADER">หัวข้อกลุ่ม</option>
    </PillSelect>
  ) : (
    <span className="text-[12px] font-bold text-white/70">
      {item.itemType === 'SERVICE' ? 'บริการ' : item.itemType === 'LABOR' ? 'ค่าแรง' : 'สินค้า'}
    </span>
  );

  const renderSku = (inPanel = false) => !isLocked ? (
    <SciFiDropdownPortal
      isOpen={activeSearchField === 'sku'}
      onClose={() => {
        setActiveSearchField(null);
        if (!item.productId && searchTerm && searchTerm.trim() !== "") {
          updateItem(item.id, "sku", searchTerm.trim());
        }
      }}
      align="left"
      className="w-[640px] max-w-[92vw] p-0 bg-surface-2/95 backdrop-blur-xl border border-nexus-teal/30 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.95),0_0_20px_rgba(0,255,255,0.2)]"
      trigger={
        <div
          onClick={() => {
            setSearchTerm(item.sku || "");
            setActiveSearchField('sku');
          }}
          title={item.sku || undefined}
          className={cn(
            "w-full h-[max(var(--control-h-sm),30px)] px-1.5 rounded-full border flex items-center transition-colors cursor-pointer group/trigger",
            rowTriggerSurface(activeSearchField === 'sku', inPanel)
          )}
        >
          <input
            type="text"
            placeholder="รหัส..."
            value={activeSearchField === 'sku' ? searchTerm : (item.sku || "")}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              if (activeSearchField !== 'sku') setActiveSearchField('sku');
            }}
            onFocus={() => {
              setSearchTerm(item.sku || "");
              setActiveSearchField('sku');
            }}
            className="w-full min-w-0 h-full bg-transparent text-center font-mono text-[12px] text-nexus-teal font-bold focus:outline-none cursor-text"
          />
        </div>
      }
    >
      <ProductPickerList products={filteredProducts} onPick={handleSelectProduct} />
      {activeSearchField && !(item.productId && searchTerm === (activeSearchField === 'sku' ? item.sku : item.name)) && <CatalogMatches q={searchTerm} onPick={handleSelectProduct} />}
    </SciFiDropdownPortal>
  ) : (
    <p className="font-mono text-[12px] text-nexus-teal px-1 not-italic break-all">{item.sku || "-"}</p>
  );

  const nameDisplayValue = activeSearchField === 'name' ? searchTerm : (item.name || "");
  const renderName = (inPanel = false) => !isLocked ? (
    <SciFiDropdownPortal
      isOpen={activeSearchField === 'name'}
      onClose={() => {
        setActiveSearchField(null);
        if (!item.productId && searchTerm && searchTerm.trim() !== "") {
          updateItem(item.id, "name", searchTerm.trim());
        }
      }}
      align="left"
      className="w-[640px] max-w-[92vw] p-0 bg-surface-2/95 backdrop-blur-xl border border-nexus-teal/30 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.95),0_0_20px_rgba(0,255,255,0.2)]"
      trigger={
        <div
          onClick={() => {
            setSearchTerm(item.name || "");
            setActiveSearchField('name');
          }}
          title={item.name || undefined}
          className={cn(
            "relative w-full h-[max(var(--control-h-sm),30px)] px-2 rounded-full border flex items-center transition-colors cursor-pointer group/trigger",
            rowTriggerSurface(activeSearchField === 'name', inPanel)
          )}
        >
          <input
            type="text"
            placeholder="เลือก/ค้นหาชื่อสินค้า..."
            value={nameDisplayValue}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              if (activeSearchField !== 'name') setActiveSearchField('name');
            }}
            onFocus={() => {
              setSearchTerm(item.name || "");
              setActiveSearchField('name');
            }}
            className="w-full min-w-0 h-full bg-transparent text-[12px] text-white font-bold focus:outline-none cursor-text"
          />
          <div
            className={cn(
              "absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 px-1 py-0.5 rounded-full bg-surface-1/85 pointer-events-none transition-opacity",
              activeSearchField === 'name'
                ? "opacity-100"
                : "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 group-hover/trigger:opacity-100 group-focus-within/trigger:opacity-100"
            )}
          >
            {!nameDisplayValue && <Search size={12} className="text-nexus-teal/70 shrink-0" />}
            <ChevronDown size={12} className={cn("text-nexus-teal/70 shrink-0 transition-transform duration-200", activeSearchField === 'name' && "rotate-180 text-nexus-teal")} />
          </div>
        </div>
      }
    >
      <ProductPickerList products={filteredProducts} onPick={handleSelectProduct} />
      {activeSearchField && !(item.productId && searchTerm === (activeSearchField === 'sku' ? item.sku : item.name)) && <CatalogMatches q={searchTerm} onPick={handleSelectProduct} />}
    </SciFiDropdownPortal>
  ) : (
    <p className="font-bold text-[12px] text-white px-2 break-words leading-snug">{item.name}</p>
  );

  const renderQty = (inPanel = false) => !isLocked ? (
    <CompactVerticalStepperInput value={item.qty} onChange={(val) => updateItem(item.id, "qty", val)} min={1} isDraft={isDraft} inPanel={inPanel} />
  ) : (
    <div className="text-center"><span className="font-mono text-[12px] text-white/80 not-italic">{item.qty}</span></div>
  );

  const renderUnit = (inPanel = false) => {
    if (isLocked) {
      return (
        <div className={cn("min-w-0", !inPanel && "text-center")}>
          <p className="font-bold text-[12px] text-white/60 not-italic truncate" title={item.unit || "ชิ้น"}>
            {item.unit || "ชิ้น"}
          </p>
        </div>
      );
    }
    if (isMultiUnit) {
      return (
        <div
          className="min-w-0 w-full"
          title={isUnitInvalid ? `หน่วย "${currentUnit || "-"}" ไม่อยู่ในสายหน่วยของสินค้า กรุณาเลือกหน่วยใหม่` : undefined}
          data-unit-invalid={isUnitInvalid ? "1" : undefined}
        >
          <PillSelect
            noUsageSort
            value={currentUnit}
            placeholder={currentUnit || "เลือกหน่วย"}
            onChange={(e) => handleUnitChange(e.target.value)}
            aria-label="หน่วยสินค้า"
            className={cn(
              inPanel ? "h-8 pl-2.5 pr-6 text-[12px]" : "h-8 pl-2 pr-6 text-[12px]",
              isUnitInvalid
                ? "border-warning/60 text-warning bg-warning/[0.06] font-bold hover:border-warning"
                : "text-white/90 font-bold"
            )}
          >
            {unitOptions.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </PillSelect>
        </div>
      );
    }
    return (
      <PillInput
        type="text"
        placeholder="หน่วย"
        value={item.unit || ""}
        onChange={(e) => updateItem(item.id, "unit", e.target.value)}
        onFocus={() => { unitOnFocus.current = item.unit || ""; }}
        onBlur={() => { if (!String(item.unit || "").trim() && unitOnFocus.current) updateItem(item.id, "unit", unitOnFocus.current); }}
        className={cn(
          "w-full h-8 px-1 rounded-full border text-center font-bold text-[12px] text-white/80 focus:outline-none transition-colors not-italic",
          rowInputSurface(inPanel)
        )}
      />
    );
  };

  const priceText = item.price ? Number(item.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
  const hasPriceWarning = isBelowStandard || isPurchasePriceMissing || (lowMarkup && canSeeCost);
  const renderPrice = (inPanel = false) => !isLocked ? (
    <PillInput
      {...priceField}
      placeholder="0.00"
      onFocus={(e) => { priceManualOnFocus.current = !!item.priceManual; priceField.onFocus(e); }}
      title={
        purchaseSourceText
          ? purchaseSourceText
          : lowMarkup && canSeeCost
            ? lowMarkup.text
            : isBelowStandard
              ? `ต่ำกว่าราคามาตรฐาน ${deviationPercent}%`
              : undefined
      }
      data-low-markup={lowMarkup && canSeeCost ? "1" : undefined}
      data-price-source={purchaseSourceKey || undefined}
      className={cn(
        "w-full h-8 px-1.5 rounded-full border text-right font-mono text-[12px] focus:outline-none transition-colors not-italic",
        hasPriceWarning
          ? "border-warning/60 text-warning bg-warning/[0.04] hover:border-warning focus:border-nexus-teal focus:bg-white/[0.04]"
          : cn("text-white/80", rowInputSurface(inPanel))
      )}
    />
  ) : (
    <div className="text-right"><p className="font-mono text-[12px] text-white/80 not-italic">{priceText || "0.00"}</p></div>
  );

  const renderDiscount = (inPanel = false) => !isLocked ? (
    <div
      className={cn(
        "nexus-input flex items-center w-full h-[var(--control-h-sm)] border rounded-full p-0.5 transition-colors focus-within:border-nexus-teal focus-within:bg-white/[0.04]",
        inPanel
          ? "bg-black/20 border-white/20 hover:border-white/30"
          : cn(
              isDraft ? "bg-white/[0.02] border-white/15" : "bg-transparent border-transparent",
              "group-hover/row:border-white/15 group-hover/row:bg-white/[0.02]",
              "group-focus-within/row:border-white/15 group-focus-within/row:bg-white/[0.02]",
              "hover:border-white/30"
            )
      )}
    >
      <button
        type="button"
        onClick={() => updateItem(item.id, "discountType", lineDiscountTypeOf(item.discountType) === 'AMOUNT' ? 'PERCENT' : 'AMOUNT')}
        className={cn(
          "w-5 h-6 rounded-full text-[12px] font-black flex items-center justify-center transition-colors shrink-0",
          inPanel
            ? "bg-nexus-teal/20 hover:bg-nexus-teal/30 text-nexus-teal"
            : cn(
                "bg-transparent group-hover/row:bg-nexus-teal/15 group-hover/row:text-nexus-teal group-focus-within/row:bg-nexus-teal/20 group-focus-within/row:text-nexus-teal hover:bg-nexus-teal/30",
                item.discountValue ? "text-nexus-teal/80" : "text-white/35"
              )
        )}
        title="สลับประเภทส่วนลด (% หรือ บาท)"
      >
        {lineDiscountTypeOf(item.discountType) === 'AMOUNT' ? '฿' : '%'}
      </button>
      <input
        {...discountField}
        placeholder="0"
        className="w-full min-w-0 h-full bg-transparent text-right font-mono text-[12px] text-white px-1 focus:outline-none"
      />
    </div>
  ) : (
    <div className="text-center font-mono text-[12px] text-white/60">
      {item.discountValue ? `${item.discountValue}${lineDiscountTypeOf(item.discountType) === 'AMOUNT' ? '฿' : '%'}` : '-'}
    </div>
  );

  const renderWht = (inPanel = false) => !isLocked ? (
    <PillSelect
      noUsageSort
      value={String(item.whtRate || 0)}
      onChange={(e) => updateItem(item.id, "whtRate", Number(e.target.value) || 0)}
      className={
        inPanel
          ? "h-8 px-2 pr-7 font-mono text-[12px]"
          : cn("h-8 px-1.5 font-mono text-[12px]", item.whtRate ? "text-nexus-teal" : "text-white/60")
      }
      aria-label="หัก ณ ที่จ่าย"
    >
      {(whtRates as number[]).map((r) => <option key={r} value={String(r)}>{`${r}%`}</option>)}
    </PillSelect>
  ) : (
    <div className="text-center"><p className="font-mono text-[12px] text-white/60">{item.whtRate || 0}%</p></div>
  );

  const renderAmount = () => (
    <p className="text-right font-mono text-[12px] font-black text-nexus-teal not-italic whitespace-nowrap">
      {lineFinalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </p>
  );

  const renderActions = () => !isLocked ? (
    <div className="flex justify-center items-center gap-1">
      <button type="button" onClick={() => duplicateItem(item.id)} className="w-6 h-6 flex items-center justify-center rounded-full bg-nexus-teal/10 text-nexus-teal/70 hover:text-nexus-teal hover:bg-nexus-teal/20 transition-all" title="ทำซ้ำรายการ">
        <Copy size={12} />
      </button>
      <button type="button" onClick={() => removeItem(item.id)} className="w-6 h-6 flex items-center justify-center rounded-full bg-danger/10 text-danger/70 hover:text-danger hover:bg-danger/20 transition-all" title="ลบรายการ">
        <Trash2 size={12} />
      </button>
    </div>
  ) : null;

  // ปุ่มรายละเอียด: จุดสีบอกว่ามีเรื่องต้องดูในแผง (หมดคลัง > หน่วยนอกสาย / ราคาต่ำกว่ามาตรฐาน > มีรายละเอียด)
  const alerts = [
    isOutOfStock && "สินค้าหมดคลัง",
    isUnitInvalid && !isLocked && `หน่วย "${currentUnit || "-"}" ไม่อยู่ในสายหน่วยสินค้า กรุณาเลือกหน่วยใหม่`,
    isBelowStandard && `ต่ำกว่าราคามาตรฐาน ${deviationPercent}%`,
  ].filter(Boolean) as string[];
  const dotClass = isOutOfStock ? "bg-danger shadow-[0_0_8px_rgba(255,59,48,0.9)]"
    : (isUnitInvalid && !isLocked) || isBelowStandard ? "bg-warning shadow-[0_0_8px_rgba(255,204,0,0.9)]"
    : hasDetails ? "bg-nexus-teal shadow-[0_0_8px_rgba(34,211,238,0.9)]" : "";
  const renderMore = () => (
    <div className="flex justify-center items-center">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setIsExpanded(!isExpanded); }}
        className={cn("relative p-1.5 rounded-full transition-colors", isExpanded ? "bg-nexus-teal/20 text-nexus-teal" : "text-nexus-teal/50 hover:text-nexus-teal hover:bg-nexus-teal/10")}
        title={["รายละเอียดเพิ่มเติม", ...alerts].join(" • ")}
      >
        <AlignLeft size={14} />
        {dotClass && <span className={cn("absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full", dotClass)} />}
      </button>
    </div>
  );

  const seqCell = (
    <div className="text-center font-mono text-[12px] text-white/60 flex items-center justify-center gap-1">
      {item.isSubItem ? <CornerDownRight size={12} className="text-nexus-teal/50" /> : (index + 1)}
    </div>
  );

  const cellFor: Record<ColKey, () => React.ReactNode> = {
    seq: () => seqCell,
    type: () => <div className="text-center">{renderType()}</div>,
    sku: () => <div className="text-center relative min-w-0">{renderSku()}</div>,
    name: () => <div className="relative min-w-0">{renderName()}</div>,
    more: renderMore,
    qty: () => <div className="flex justify-center items-center">{renderQty()}</div>,
    unit: () => <div className="min-w-0">{renderUnit()}</div>,
    price: () => <div className="min-w-0">{renderPrice()}</div>,
    discount: () => <div className="flex justify-center items-center">{renderDiscount()}</div>,
    wht: () => <div className="flex justify-center items-center">{renderWht()}</div>,
    amount: renderAmount,
    actions: () => renderActions(),
  };

  const visible = TIER_COLUMNS[tier as Tier].map(([k]) => k);
  // ช่องที่ไม่ได้แสดงในแถว -> แสดงในแผงรายละเอียดแทน (ใช้กรอบฟอร์มปกติ)
  const hiddenFields: { key: ColKey; label: string; render: () => React.ReactNode }[] = ([
    ["type", () => renderType(true)],
    ["sku", () => renderSku(true)],
    ["unit", () => renderUnit(true)],
    ["price", () => renderPrice(true)],
    ["discount", () => renderDiscount(true)],
    ["wht", () => renderWht(true)],
    ["actions", renderActions],
  ] as [ColKey, () => React.ReactNode][])
    .filter(([k]) => !visible.includes(k) && !(k === "actions" && isLocked))
    .map(([k, render]) => ({ key: k, label: k === "actions" ? "จัดการรายการ" : COL_LABEL[k], render }));

  const narrowPanel = tier === "compact" || tier === "small";

  return (
    <>
      <div
        data-item-row=""
        data-draft={isDraft ? "true" : undefined}
        className={cn(
          ITEM_GRID,
          "group/row px-2 py-[3px] min-h-[40px] hover:bg-white/[0.02] border-b border-white/5 transition-colors",
          item.isSubItem ? "pl-6 bg-white/[0.01]" : ""
        )}
        style={gridStyle(tier)}
      >
        {visible.map((k) => <React.Fragment key={k}>{cellFor[k]()}</React.Fragment>)}
      </div>

      {(isUnitInvalid || unitChangeWarning) && !isLocked && (
        <div
          data-unit-invalid-warning=""
          className="px-3 py-1.5 bg-warning/10 border-b border-warning/30 text-[12px] font-bold text-warning flex items-center gap-1.5"
        >
          <AlertTriangle size={13} className="shrink-0" />
          <span className="min-w-0 break-words">
            {unitChangeWarning || `หน่วย "${currentUnit || "-"}" ไม่อยู่ในสายหน่วยของสินค้านี้ กรุณาเลือกหน่วยใหม่จากรายการ`}
          </span>
        </div>
      )}

      {isPurchaseMode && !isDraft && item.productId && purchaseSourceText && (
        <div
          data-purchase-price-source={purchaseSourceKey || undefined}
          className={cn(
            "px-3 py-1 border-b border-white/5 text-[11px] flex items-center justify-end gap-1.5",
            isPurchasePriceMissing
              ? "bg-warning/10 text-warning font-bold"
              : purchaseSourceKey === "SUPPLIER" && !purchasePriceManual
                ? "text-nexus-teal/90 font-semibold"
                : "text-white/55 font-medium"
          )}
        >
          {isPurchasePriceMissing && <AlertTriangle size={12} className="shrink-0" />}
          <span>ที่มาของราคา: {purchaseSourceText}</span>
        </div>
      )}

      {/* แผงรายละเอียดเพิ่มเติมของรายการ */}
      {isExpanded && (
        <div className={cn("px-4 py-4 bg-black/40 border-b border-white/5 gap-4 relative z-0 shadow-inner grid", narrowPanel ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_240px]")}>

          {tier !== "full" && item.name && (
            <p className={cn("text-[12px] font-bold text-white leading-snug break-words", !narrowPanel && "col-span-3")}>{item.name}</p>
          )}

          {spec && (
            <div className={cn("space-y-2 min-w-0 rounded-xl border border-nexus-teal/20 bg-nexus-teal/[0.03] p-3", !narrowPanel && "col-span-3")} data-line-bom>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-[12px] text-nexus-teal font-semibold tracking-wider">ระยะและขนาดท่อต่อ 1 {item.unit || "จุด"} (คิดต้นทุน/ราคาใหม่ทันที)</label>
                {item.priceManual && !isLocked && (
                  <PillButton type="button" variant="glass" className="h-8 px-3 text-[12px]" data-reset-bom-price
                    onClick={() => updateItemFields(item.id, withAutoPrice({ price: linePriceByMarkup(item, bom.settings, bom.resolve), priceManual: false }, markupVatRate, includedVatRate))}>
                    คืนราคาตามสูตร (markup {Math.round(bom.settings.markup * 1000) / 10}%)
                  </PillButton>
                )}
              </div>
              <BomCalculator spec={spec} inputs={lineInputs(item, bom.settings)} settings={bom.settings} resolve={bom.resolve} unit={item.unit || "จุด"}
                disabled={isLocked} showCost={canSeeCost} onInputs={(v) => updateItemFields(item.id, withAutoPrice(applyLineInputs(item, v, bom.settings, bom.resolve), markupVatRate, includedVatRate))} />
              {canSeeCost && lowMarkup && <p className="flex gap-2 text-[12px] text-warning" data-line-warning><AlertTriangle size={14} className="shrink-0 mt-0.5" />{lowMarkup.text} (ราคาต่อ{item.unit || "จุด"}หลังส่วนลด)</p>}
            </div>
          )}

          {hiddenFields.length > 0 && (
            <div className={cn("grid gap-3", narrowPanel ? "grid-cols-2" : "col-span-3 grid-cols-4")}>
              {hiddenFields.map((f) => (
                <div key={f.key} className="space-y-1 min-w-0">
                  <label className="text-[12px] text-white/60 font-semibold">{f.label}</label>
                  <div className="min-w-0">{f.render()}</div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2 min-w-0">
            <label className="text-[12px] text-nexus-teal font-semibold tracking-wider flex items-center gap-1">
              <AlignLeft size={12} /> รายละเอียดสินค้าเพิ่มเติม
            </label>
            <FieldHistory k="item.details" value={item.details || ""} onPick={(v) => updateItem(item.id, "details", v)}>
              <textarea
                value={item.details || ""}
                onChange={(e) => updateItem(item.id, "details", e.target.value)}
                disabled={isLocked}
                className="w-full bg-white/[0.02] border border-white/10 rounded-xl p-3 text-[12px] text-white/80 focus:outline-none focus:border-nexus-teal/50 transition-colors custom-scrollbar"
                rows={3}
                placeholder="ระบุสเปก, รุ่น, สี, ขนาด หรือรายละเอียดอื่นๆ..."
              />
            </FieldHistory>
          </div>

          <div className="space-y-2 min-w-0">
            <label className="text-[12px] text-nexus-teal font-semibold tracking-wider flex items-center gap-1">
              ลิงก์เอกสารอ้างอิง
            </label>
            <PillInput
              type="url"
              value={item.datasheetUrl || ""}
              onChange={(e) => updateItem(item.id, "datasheetUrl", e.target.value)}
              disabled={isLocked}
              className="w-full bg-white/[0.02] border border-white/10 rounded-full px-4 h-8 text-[12px] text-white/80 focus:outline-none focus:border-nexus-teal/50 transition-colors"
              placeholder="https://..."
            />
            {canEditProduct && (
              <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap">
                <label className="flex items-center gap-2 cursor-pointer text-[12px] font-bold text-white/70 hover:text-white transition-colors">
                  <input
                    type="checkbox"
                    checked={!!item.saveToProductMaster}
                    disabled={isLocked}
                    onChange={(e) => updateItem(item.id, "saveToProductMaster", e.target.checked)}
                    className="w-4 h-4 rounded border-white/20 text-nexus-teal focus:ring-nexus-teal/50 bg-black/40 disabled:opacity-40 disabled:cursor-not-allowed"
                  />
                  <span>บันทึกกลับไปยังสินค้า</span>
                </label>
                <span className="text-[12px] text-white/60">
                  {item.saveToProductMaster ? "*จะบันทึกกลับไปยังฐานข้อมูลสินค้า" : "*เฉพาะเอกสารนี้ (ค่าเริ่มต้น)"}
                </span>
              </div>
            )}

            {/* ราคาเปรียบเทียบจากผู้จำหน่าย ต่อหน่วยของบรรทัด · เป็นราคาทุน เอกสารขายแสดงเฉพาะผู้ดูต้นทุนได้ */}
            {!isLocked && item.productId && !isUnitInvalid && (isPurchaseMode || canSeeCost) && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <label className="block text-[12px] text-nexus-teal font-semibold tracking-wider">ราคาเปรียบเทียบจากผู้จำหน่าย</label>
                <SupplierPriceSelector
                  productId={item.productId}
                  unit={currentUnit}
                  exchangeRate={isPurchaseMode ? purchaseOptions?.exchangeRate : undefined}
                  vatInclusive={isPurchaseMode && purchaseOptions?.vatInclusiveRate !== undefined}
                  onSelectPrice={(price) => updateItemFields(item.id, isPurchaseMode ? { price } : withAutoPrice({ price }, markupVatRate, includedVatRate))}
                  emptyText="ยังไม่มีประวัติราคาจากผู้จำหน่ายสำหรับสินค้านี้"
                />
              </div>
            )}
          </div>

          {/* ข้อมูลเชิงลึก: คลัง / ต้นทุน / GP / ราคามาตรฐาน (เดิมเป็น badge ซ้อนใต้ชื่อสินค้า) */}
          <div className="min-w-0 bg-white/[0.01] border border-white/5 rounded-xl p-3 space-y-2 h-max">
            <label className="text-[12px] text-white/50 font-semibold tracking-wider flex items-center gap-1 border-b border-white/5 pb-2 mb-2">
              ข้อมูลเชิงลึก
            </label>

            {item.itemType === 'PRODUCT' && (
              <div className="flex justify-between items-center gap-2">
                <span className="text-[12px] text-white/60 shrink-0">คงเหลือในคลัง:</span>
                <span
                  className={cn("text-[12px] font-mono font-bold text-right truncate min-w-0", (item.currentStock || 0) > 0 ? "text-nexus-teal" : "text-danger")}
                  title={isOutOfStock ? "สินค้าหมดคลัง" : `${item.currentStock || 0} ${stockUnit}`}
                >
                  {isOutOfStock ? "สินค้าหมดคลัง" : `${item.currentStock || 0} ${stockUnit}`}
                </span>
              </div>
            )}

            {standardPrice > 0 && (
              <div className="flex justify-between items-center gap-2">
                <span className="text-[12px] text-white/60 shrink-0">ราคามาตรฐาน:</span>
                <span className="text-[12px] font-mono font-bold text-white/80 text-right truncate min-w-0">{formatCurrency(standardPrice)}</span>
              </div>
            )}
            {isBelowStandard && (
              <div className="text-[12px] font-bold text-warning bg-warning/10 border border-warning/30 rounded-xl px-2 py-1 flex items-center gap-1">
                <AlertTriangle size={12} className="shrink-0" /> ต่ำกว่าราคามาตรฐาน {deviationPercent}%
              </div>
            )}

            {isPurchaseMode && purchaseSourceText && (
              <div className="flex justify-between items-center gap-2">
                <span className="text-[12px] text-white/60 shrink-0">ที่มาของราคา:</span>
                <span
                  className={cn(
                    "text-[12px] font-bold text-right truncate min-w-0",
                    isPurchasePriceMissing
                      ? "text-warning"
                      : purchaseSourceKey === "SUPPLIER" && !purchasePriceManual
                        ? "text-nexus-teal"
                        : "text-white/80"
                  )}
                >
                  {purchaseSourceText}
                </span>
              </div>
            )}

            {!isPurchaseMode && item.productId && item.itemType === "PRODUCT" && !isUnitInvalid && (
              <PriceBasePanel productId={item.productId} qty={Number(item.qty) || 1} unit={currentUnit} customerId={customerId} currentPrice={netPrice} currentBase={item.priceBase}
                isApplied={(p) => isAutoPriceApplied(item.price, p, markupVatRate, includedVatRate)}
                disabled={isLocked} onApply={(v) => updateItemFields(item.id, withAutoPrice({ price: v.price, priceBase: v.priceBase, ...(v.cost !== undefined ? { cost: v.cost, costPrice: v.cost } : {}) }, markupVatRate, includedVatRate))} />
            )}
            {canSeeCost && (
              <>
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[12px] text-white/60 shrink-0">ต้นทุนเฉลี่ย:</span>
                  <span
                    className="text-[12px] font-mono font-bold text-white/80 text-right truncate min-w-0"
                    title={
                      unitMode === "sale"
                        ? `${formatCurrency(item.cost ?? item.costPrice ?? 0)} บาท/${currentUnit || baseUnit}`
                        : isPurchaseMode && isMultiUnit
                          ? `${formatCurrency(item.cost ?? item.costPrice ?? 0)} บาท/${baseUnit}`
                          : undefined
                    }
                  >
                    {formatCurrency(item.cost ?? item.costPrice ?? 0)}{" "}
                    {unitMode === "sale"
                      ? `บาท/${currentUnit || baseUnit}`
                      : isPurchaseMode && isMultiUnit
                        ? `บาท/${baseUnit}`
                        : "บาท"}
                  </span>
                </div>
                {!isPurchaseMode && (
                  <div className="flex justify-between items-center gap-2 pt-2 border-t border-white/5 mt-1">
                    <span className="text-[12px] text-white/60">กำไรคาดการณ์ (GP):</span>
                    <span className={cn("text-[12px] font-mono font-black", lineGP >= 0 ? "text-nexus-blue" : "text-danger")}>
                      {netPrice > 0 ? `${lineGP.toFixed(2)}%` : "-"}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export function DocumentItemsTable({
  items = [],
  onChange,
  isLocked = false,
  priceDeviationWarningPercent = 10,
  customerId,
  docRef,
  markupVatRate,
  priceVat,
  unitMode,
  purchaseOptions
}: DocumentItemsTableProps) {
  const [isConfirmingClear, setIsConfirmingClear] = useState(false);
  // แถวร่าง: เห็นบนจอแต่ยังไม่อยู่ในเอกสาร จนกว่าจะมีชื่อ/รหัสสินค้า (จึงไม่ถูกบันทึกเป็นแถวว่าง)
  const [draft, setDraft] = useState<any | null>(null);
  const draftOpen = !!draft && !isLocked;

  // วัดความกว้างจริงของตารางเพื่อเลือกชุดคอลัมน์ที่พอดี (ไม่ใช้ scrollbar แนวนอน)
  const containerRef = useRef<HTMLDivElement>(null);
  const [tier, setTier] = useState<Tier>("full");
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setTier(pickTier(el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // สินค้าจริงของบริษัท (ไม่มีรายการจำลอง: ถ้ายังไม่มีสินค้า ให้ค้นแล้วไม่พบ)
  const { data: companyProducts = [] } = useProducts();
  const { settings: bomSettings, resolve: bomResolve } = useBom();
  const bom = useMemo(() => ({ settings: bomSettings, resolve: bomResolve }), [bomSettings, bomResolve]);

  const availableProducts = useMemo(() => {
    const map = new Map<string, any>();
    // งานบริการที่มีสูตร: ต้นทุน = วัสดุ (ต้นทุนเฉลี่ยล่าสุด) + ค่าแรง · เก็บสำเนาสูตรพร้อมทุนวัสดุ ณ ตอนเลือก
    const costById = new Map<string, number>(companyProducts.map((p: any) => [p.id, Number(p.cost ?? p.costPrice ?? p.costWAC ?? p.pricing?.costWAC ?? 0) || 0]));
    const productById = new Map<string, any>(companyProducts.map((p: any) => [p.id, p]));
    const recipeOf = (p: any) => {
      const r = String(p.itemType || "").toUpperCase() === "SERVICE" ? normalizeRecipe(p.serviceRecipe) : null;
      if (!r) return null;
      // วัสดุในสูตรงานบริการ (BOM): ราคากลางก่อน ไม่มี → ต้นทุนเฉลี่ยจริง
      const matCost = (id: string, unit?: string) => { const p = productById.get(id); return p ? materialUnitCost(p, unit) : costById.get(id) || 0; };
      const c = recipeCost(r, matCost);
      return { recipe: { ...r, materials: r.materials.map((m) => ({ ...m, cost: matCost(m.productId, m.unit) })) }, cost: c.total, details: recipeDetails(r) };
    };
    companyProducts.forEach((p) => {
      if (p && p.id && !map.has(p.id)) {
        map.set(p.id, {
          id: p.id,
          sku: p.sku || p.productCode || p.code || "",
          name: p.name || p.productName || "ไม่ระบุชื่อสินค้า",
          brand: p.brand || "",
          model: p.model || "",
          unit: p.unit || p.productUnit || "ชิ้น",
          price: p.price ?? p.unitPrice ?? p.retailPrice ?? p.pricing?.pricePOS ?? p.pricing?.priceProject ?? 0,
          cost: p.cost ?? p.costPrice ?? p.costWAC ?? p.pricing?.costWAC ?? 0,
          currentStock: p.stockStatus?.available ?? p.stockStatus?.onHand ?? p.currentStock ?? p.stock ?? p.quantity ?? 0,
          itemType: p.itemType || "PRODUCT",
          details: p.details || p.description || "",
          datasheetUrl: p.datasheetUrl || "",
          raw: p,
          ...(() => { const r = recipeOf(p); return r ? { cost: r.cost, recipe: r.recipe, details: [r.details, p.details || p.description || ""].filter(Boolean).join("\n"), unit: r.recipe.unit || p.unit || "งาน" } : {}; })(),
        });
      }
    });

    return Array.from(map.values());
  }, [companyProducts]);

  const { vatRate: taxRate, whtRates } = useCompanySettings();

  // ยอดสรุปส่งให้หน้าที่ต้องการ (สูตรเดียวกับ server: doc-totals) · grandTotal = ยอดสุทธิหลังหัก ณ ที่จ่ายรายบรรทัด
  const notifyChange = (newItems: any[]) => {
    const t = computeDocTotals(newItems.filter((it) => it.itemType !== 'GROUP_HEADER'), "exclusive", "lines", 0, taxRate);
    onChange(newItems, { subtotal: t.afterDiscount, taxAmount: t.vatAmount, grandTotal: t.netPayable });
  };

  const newLine = (itemType: string = 'PRODUCT') => ({
    id: Date.now() + Math.random(),
    productId: null,
    sku: "",
    name: "",
    qty: itemType === 'GROUP_HEADER' ? 0 : 1,
    unit: "ชิ้น",
    price: 0,
    cost: 0,
    costPrice: 0,
    itemType: itemType,
    whtRate: itemType === 'SERVICE' || itemType === 'LABOR' ? 3 : 0,
    discountType: 'PERCENT',
    discountValue: 0
  });

  const addItem = (itemType: string = 'PRODUCT') => {
    if (isLocked) return;
    if (itemType === 'GROUP_HEADER') {
      setDraft(null);
      notifyChange([...items, newLine(itemType)]);
    } else if (!draft) {
      setDraft(newLine());
    }
  };

  // คลิกนอกตาราง (ไม่นับเมนูลอยของตาราง) = ปิดแถวร่าง
  // หน่วงหนึ่งจังหวะให้ช่องค้นหาส่งชื่อที่พิมพ์ค้างเข้าเอกสารก่อน
  useEffect(() => {
    if (!draftOpen) return;
    const close = (e: MouseEvent) => {
      const target = e.target as Element;
      if (containerRef.current?.contains(target) || target.closest?.("[data-floating-layer]")) return;
      setTimeout(() => setDraft(null), 0);
    };
    document.addEventListener("mousedown", close, true);
    return () => document.removeEventListener("mousedown", close, true);
  }, [draftOpen]);

  const duplicateItem = (id: number) => {
    if (isLocked) return;
    const targetIndex = items.findIndex(i => i.id === id);
    if (targetIndex === -1) return;
    const target = items[targetIndex];
    const newItem = {
      ...target,
      id: Date.now() + Math.random(),
      name: target.name ? `${target.name} (สำเนา)` : ""
    };
    const newItems = [...items];
    newItems.splice(targetIndex + 1, 0, newItem);
    notifyChange(newItems);
  };

  const addSubItem = (parentId: number) => {
    if (isLocked) return;
    const parentIndex = items.findIndex(i => i.id === parentId);
    const newItems = [...items];
    newItems.splice(parentIndex + 1, 0, {
      id: Date.now(),
      parentId: parentId,
      isSubItem: true,
      productId: null,
      sku: "",
      name: "",
      qty: 1,
      unit: "ชิ้น",
      price: 0,
      cost: 0,
      costPrice: 0,
      itemType: "PRODUCT",
      whtRate: 0,
      discountType: 'PERCENT',
      discountValue: 0
    });
    notifyChange(newItems);
  };

  const removeItem = (id: number) => {
    if (isLocked) return;
    if (draft?.id === id) { setDraft(null); return; }
    notifyChange(items.filter(i => i.id !== id && i.parentId !== id));
  };

  const onProductSelected = (id: number, product: any) => {
    if (isLocked) return;
    updateItemFields(id, product);
  };

  const updateItemFields = (id: number, fields: any) => {
    if (isLocked) return;
    if (draft?.id === id) {
      const next = { ...draft, ...fields };
      if (hasLineContent(next)) {
        notifyChange([...items, next]);
        setDraft(newLine());
      } else {
        setDraft(next);
      }
      return;
    }
    notifyChange(items.map(i => i.id === id ? { ...i, ...fields } : i));
  };

  const updateItem = (id: number, field: string, value: any) => updateItemFields(id, { [field]: value });

  const showVatNote = (markupVatRate !== undefined || Boolean(priceVat?.included)) && !isLocked;

  return (
    <div ref={containerRef} className="nexus-items-table border border-white/10 rounded-xl bg-white/[0.01] shadow-2xl">
      {showVatNote && (
        <div role="note" className="flex items-start gap-2 px-3 py-2 rounded-t-xl border-b border-warning/30 bg-warning/10 text-[12px] font-bold text-warning leading-snug">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span className="min-w-0">{markupVatRate !== undefined ? "โหมดรวม VAT ต่อชิ้น: ราคาที่ระบบใส่ให้บวก VAT และปัดขึ้นเป็นบาทเต็มแล้ว" : "โหมดรวม VAT: ราคาที่ระบบใส่ให้บวก VAT แล้ว"} · ราคาที่พิมพ์เองถือว่ารวม VAT แล้ว ระบบไม่บวกให้</span>
        </div>
      )}
      {/* Header Row */}
      <div
        className={cn(ITEM_GRID, "text-[12px] font-bold text-white/60 tracking-wide px-2 py-2 border-b border-white/10 bg-white/[0.03]", !showVatNote && "rounded-t-xl")}
        style={gridStyle(tier)}
      >
        {TIER_COLUMNS[tier].map(([k]) => (
          <div key={k} className={cn("whitespace-nowrap", COL_ALIGN[k] || "text-center")}>
            {COL_LABEL[k]}
          </div>
        ))}
      </div>

      {/* Body Rows */}
      <div className="flex flex-col">
        {(draftOpen ? [...items, draft] : items).map((item, index) => (
          <InlineRow
            key={item.id}
            item={item}
            index={index}
            tier={tier}
            isDraft={draft?.id === item.id}
            updateItem={updateItem}
            updateItemFields={updateItemFields}
            onProductSelected={onProductSelected}
            removeItem={removeItem}
            duplicateItem={duplicateItem}
            addSubItem={addSubItem}
            isLocked={isLocked}
            availableProducts={availableProducts}
            priceDeviationWarningPercent={priceDeviationWarningPercent}
            customerId={customerId}
            bom={bom}
            markupVatRate={markupVatRate}
            includedVatRate={priceVat?.included ? priceVat.rate : 0}
            whtRates={whtRates}
            unitMode={unitMode}
            purchaseOptions={purchaseOptions}
          />
        ))}
        {items.length === 0 && !draftOpen && (
          <div
            className={cn("min-h-[40px] px-2 py-[3px] flex items-center justify-center text-center border-b border-white/5", !isLocked && "cursor-pointer hover:bg-white/[0.03]")}
            {...(isLocked ? {} : {
              role: "button",
              tabIndex: 0,
              onClick: () => addItem(),
              onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); addItem(); } },
            })}
          >
            <p className="text-white/70 font-semibold text-[12px]">{isLocked ? "ไม่มีรายการสินค้า" : "ไม่มีรายการสินค้า · คลิกเพื่อเพิ่ม"}</p>
          </div>
        )}
      </div>

      {/* Add Item Row & Summary */}
      {!isLocked && (
        <div className="px-4 py-3 border-t border-white/5 bg-white/[0.02] flex items-center justify-between gap-3 flex-wrap rounded-b-xl">
          <div className="flex items-center gap-3 flex-wrap">
            <PillButton
              type="button"
              variant="primary"
              onClick={() => addItem('PRODUCT')}
              className="text-[12px] font-bold h-8 px-3"
            >
              <Plus size={13} strokeWidth={3} className="mr-1" /> เพิ่มรายการสินค้า
            </PillButton>
            <PillButton
              type="button"
              variant="glass"
              onClick={() => addItem('GROUP_HEADER')}
              className="text-[12px] font-bold h-8 px-3 text-nexus-teal border-nexus-teal/30 hover:bg-nexus-teal/20"
            >
              <Plus size={13} strokeWidth={3} className="mr-1" /> เพิ่มหัวข้อกลุ่ม
            </PillButton>
            <span className="text-[12px] text-white/60 font-semibold tracking-wider border-l border-white/10 pl-4">
              รวม {items.filter(i => i.itemType !== 'GROUP_HEADER').length} รายการ / {items.reduce((sum, item) => sum + (item.itemType === 'GROUP_HEADER' ? 0 : Number(item.qty || 0)), 0)} ชิ้น
            </span>
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setIsConfirmingClear(true)}
              className="text-[12px] font-bold text-danger/80 hover:text-danger hover:underline transition-colors whitespace-nowrap"
              title="ล้างรายการทั้งหมด"
            >
              ล้างทั้งหมด
            </button>
          )}
        </div>
      )}

      {/* BOM รวมทั้งใบ (เฉพาะผู้ดูต้นทุนได้) */}
      <QuoteBomPanel priceVat={priceVat} docRef={docRef} items={items} settings={bomSettings} resolve={bomResolve} products={companyProducts} isLocked={isLocked}
        onUpsertRounding={(raw) => { const line = withAutoPrice(raw, markupVatRate, priceVat?.included ? priceVat.rate : 0); const ex = items.find((i) => i.bomRounding); notifyChange(ex ? items.map((i) => (i.bomRounding ? { ...i, ...line } : i)) : [...items, { id: Date.now(), productId: null, sku: "", ...line }]); }} />

      {/* Clear All Confirmation Modal */}
      {isConfirmingClear && (
        <Modal
          isOpen={true}
          onClose={() => setIsConfirmingClear(false)}
          title="ยืนยันล้างรายการทั้งหมด"
        >
          <div className="p-6 space-y-6 text-center">
            <div className="w-12 h-12 bg-danger/20 rounded-full flex items-center justify-center mx-auto text-danger">
              <AlertTriangle size={24} />
            </div>
            <h4 className="text-lg font-bold text-white">คุณต้องการล้างรายการสินค้าทั้งหมดใช่หรือไม่?</h4>
            <p className="text-sm text-white/60">การกระทำนี้จะลบรายการสินค้าทุกบรรทัดในเอกสารนี้ และไม่สามารถยกเลิกได้</p>
            <div className="flex justify-center gap-3 pt-2">
              <PillButton
                variant="glass"
                onClick={() => setIsConfirmingClear(false)}
                className="h-9"
              >
                ยกเลิก
              </PillButton>
              <PillButton
                variant="confirm"
                onClick={() => {
                  onChange([]);
                  setIsConfirmingClear(false);
                }}
                className="h-9 bg-danger/20 text-danger border-danger/40 hover:bg-danger/30 font-bold"
              >
                ยืนยันล้างทั้งหมด
              </PillButton>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
