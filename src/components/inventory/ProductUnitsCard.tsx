"use client";

/**
 * การ์ดและตัวแก้ไข "สินค้าหลายหน่วย" (เช่น สายขด → เมตร, หัว RJ45 ลัง → กล่อง → แพ็ค → หัว)
 *
 * - แยก `ProductUnitsEditor` ออกมาเพื่อใช้ซ้ำได้ทั้งในหน้าสินค้า (`ProductUnitsCard`) และหน้าสร้างสินค้าใหม่ (PR 3)
 * - การคำนวณสายหน่วย ต้นทุน และราคาขายทุกหน่วย เรียกผ่าน `src/lib/product-units.ts` เท่านั้น (ห้ามหารหรือปัดเงินเอง)
 * - สินค้าที่ยังไม่เปิดใช้หลายหน่วย: เปิดใช้และแปลงสต็อกเดิมผ่าน `/api/inventory/unit-convert` (`preview` → `apply`) เท่านั้น
 * - สินค้าที่เปิดใช้แล้ว: แก้ราคาและเพิ่มขั้นบรรจุภัณฑ์ผ่าน `/api/master-data` (ล็อกหน่วยเล็กสุดและอัตราขั้นเดิม)
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { GlassCard, Modal, PillButton, PillInput, PillSelect, cn } from "@/components/ui/Base";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { useAuth } from "@/context/AuthContext";
import { useSystemDialog } from "@/context/DialogContext";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { apiFetch } from "@/lib/api-client";
import { formatAmount } from "@/lib/company-settings";
import { can } from "@/lib/permissions";
import { isStockItem } from "@/lib/product-kind";
import {
  DEFAULT_RETAIL_MARKUP_PCT,
  normalizeConversions,
  normalizeUnitPricing,
  productBaseUnit,
  productUnitChain,
  rateOf,
  resolveUnitChain,
  unitPrice,
  unitPriceTable,
  unitsEnabled,
  type UnitLevel,
  type UnitPricingInput,
} from "@/lib/product-units";
import { packsText } from "@/lib/stock-packs";

const BASE_UNIT_CHOICES = [
  "ชิ้น",
  "เมตร",
  "หัว",
  "ตัว",
  "อัน",
  "เส้น",
  "ชุด",
  "คู่",
  "แผ่น",
  "ใบ",
  "แพ็ค",
  "กล่อง",
  "ม้วน",
  "ขด",
  "ถุง",
  "ลัง",
  "พาเลท",
];

const PACKAGE_UNIT_CHOICES = [
  "แพ็ค",
  "กล่อง",
  "ลัง",
  "ม้วน",
  "ขด",
  "ถุง",
  "พาเลท",
  "ชุด",
  "มัด",
];

export interface UnitTierDraft {
  id: string;
  toUnit: string;
  relativeRate: string;
  relativeToUnit: string;
  barcode?: string;
  weightKg?: number;
  dimensions?: { w: number; l: number; h: number };
  /** ขั้นที่มีอยู่แล้วหลังเปิดใช้หลายหน่วย — ล็อกชื่อ อัตรา และหน่วยเทียบ */
  locked?: boolean;
}

export interface ProductUnitsDraft {
  baseUnit: string;
  tiers: UnitTierDraft[];
  mainUnit: string;
  /** ผู้ใช้เลือกบรรจุภัณฑ์หลักเองแล้ว (หรือมีค่าที่บันทึกไว้แล้ว) — ห้ามระบบเปลี่ยนให้อัตโนมัติ */
  mainUnitPicked?: boolean;
  mainCostText: string;
  mainPriceText: string;
  retailMarkupText: string;
  overrides: Record<string, { costText?: string; priceText?: string }>;
}

interface ConvertSnapshot {
  onHand: number;
  reserved: number;
  available: number;
  costWAC: number;
  value: number;
}

interface ConvertPreviewResponse {
  ok: boolean;
  blockers: Array<{ doc: string; reason: string }>;
  warnings: string[];
  factor: number;
  fromUnit: string;
  toUnit: string;
  before: ConvertSnapshot;
  after: ConvertSnapshot;
  units: Array<{ unit: string; rateToBase: number; cost: number | null; price: number | null }>;
  unitPricing: UnitPricingInput;
  lots: number;
  locations: number;
  documents: string[];
  expect: { onHand: number; reserved: number; factor: number };
}

interface ConvertRequestPayload {
  companyId: string;
  productId: string;
  baseUnit: string;
  conversions: Record<string, any>[];
  stockUnit: string;
  unitPricing: UnitPricingInput;
}

let tierSeq = 1;
const nextTierId = () => `tier-${tierSeq++}`;

const cleanText = (v: unknown) => String(v ?? "").trim();

const DECIMAL_RE = /^\d+(\.\d+)?$/;

/** ตรวจข้อความตัวเลขที่ไม่ติดลบ (ช่องว่างถือว่าผ่าน — ใช้เมื่อเว้นว่างเพื่อใช้ค่าคำนวณ/ค่าเดิม) */
function isValidNonNegDecimal(raw: string | undefined): boolean {
  const s = cleanText(raw).replace(/,/g, "");
  if (!s) return true;
  if (!DECIMAL_RE.test(s)) return false;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0;
}

function parseNonNegNumber(raw: string | undefined): number | null {
  const s = cleanText(raw).replace(/,/g, "");
  if (!s || !DECIMAL_RE.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parsePosNumber(raw: string | undefined): number {
  const s = cleanText(raw).replace(/,/g, "");
  if (!s || !DECIMAL_RE.test(s)) return 0;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** ตรวจช่องตัวเลขทั้งหมดที่ผู้ใช้กรอกแล้วอ่านไม่ได้หรือติดลบ (ห้ามตกไปใช้ null/ค่าเดิมเงียบ ๆ) */
export function findInvalidNumbers(draft: ProductUnitsDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isValidNonNegDecimal(draft.mainCostText)) {
    errors.mainCost = "กรุณากรอกตัวเลขที่ไม่ติดลบ";
  }
  if (!isValidNonNegDecimal(draft.mainPriceText)) {
    errors.mainPrice = "กรุณากรอกตัวเลขที่ไม่ติดลบ";
  }
  const markupRaw = cleanText(draft.retailMarkupText).replace(/,/g, "");
  if (markupRaw !== "") {
    if (!isValidNonNegDecimal(markupRaw) || Number(markupRaw) > 1000) {
      errors.retailMarkup = "กรุณากรอกตัวเลข 0–1000";
    }
  }
  for (const [unit, o] of Object.entries(draft.overrides || {})) {
    if (o?.costText !== undefined && !isValidNonNegDecimal(o.costText)) {
      errors[`override:${unit}:cost`] = "กรุณากรอกตัวเลขที่ไม่ติดลบ";
    }
    if (o?.priceText !== undefined && !isValidNonNegDecimal(o.priceText)) {
      errors[`override:${unit}:price`] = "กรุณากรอกตัวเลขที่ไม่ติดลบ";
    }
  }
  return errors;
}

/** แปลง draft เป็นโครง conversions ที่สะอาดและสะสม rateToBase ถูกต้อง */
export function draftToConversions(draft: ProductUnitsDraft): Record<string, any>[] {
  const base = cleanText(draft.baseUnit) || "ชิ้น";
  const raw = draft.tiers.map((t) => ({
    toUnit: cleanText(t.toUnit),
    relativeRate: parsePosNumber(t.relativeRate),
    relativeToUnit: cleanText(t.relativeToUnit) || base,
    barcode: cleanText(t.barcode),
    ...(t.weightKg ? { weightKg: t.weightKg } : {}),
    ...(t.dimensions ? { dimensions: t.dimensions } : {}),
  }));
  return normalizeConversions(base, raw);
}

/**
 * เลือกบรรจุภัณฑ์หลักที่ใช้จริงในสายหน่วย:
 * - ถ้าผู้ใช้เลือกเองแล้ว (`mainUnitPicked`) หรือสินค้าเปิดใช้แล้ว → ยึดหน่วยนั้นถ้ายังอยู่ในสายหน่วย ห้ามเปลี่ยนให้
 * - ถ้ายังไม่ได้เลือกเอง (สินค้าที่ยังไม่เปิดใช้) → ใช้ `defaultMainUnit` (เช่น `stockUnit`) เมื่ออยู่ในสายหน่วย
 * - กรณีอื่น → ใช้ `draft.mainUnit` ถ้าอยู่ในสายหน่วย ไม่งั้น fallback เป็นหน่วยใหญ่สุดในสายหน่วย
 */
export function resolveDraftMainUnit(
  draft: ProductUnitsDraft,
  chain: UnitLevel[],
  defaultMainUnit?: string
): string {
  const inChain = (u: string) => Boolean(u) && chain.some((l) => l.unit === u);
  const current = cleanText(draft.mainUnit);
  const preferred = cleanText(defaultMainUnit);
  if (draft.mainUnitPicked) {
    if (inChain(current)) return current;
  } else if (inChain(preferred)) {
    return preferred;
  } else if (inChain(current)) {
    return current;
  }
  return chain[chain.length - 1]?.unit || cleanText(draft.baseUnit) || "ชิ้น";
}

/** แปลง draft เป็นโครง UnitPricingInput (ช่องที่ไม่กรอกส่ง null) */
export function draftToUnitPricing(
  draft: ProductUnitsDraft,
  chain: UnitLevel[],
  defaultMainUnit?: string
): UnitPricingInput {
  const overrides: NonNullable<UnitPricingInput["overrides"]> = {};
  for (const [unit, o] of Object.entries(draft.overrides || {})) {
    const cost = parseNonNegNumber(o?.costText);
    const price = parseNonNegNumber(o?.priceText);
    if (cost !== null || price !== null) {
      overrides[unit] = {
        ...(cost !== null ? { cost } : {}),
        ...(price !== null ? { price } : {}),
      };
    }
  }
  const markupRaw = cleanText(draft.retailMarkupText).replace(/,/g, "");
  const retailMarkupPct = markupRaw === "" ? null : parseNonNegNumber(markupRaw);
  return normalizeUnitPricing(
    {
      mainUnit: resolveDraftMainUnit(draft, chain, defaultMainUnit),
      mainCost: parseNonNegNumber(draft.mainCostText),
      mainPrice: parseNonNegNumber(draft.mainPriceText),
      retailMarkupPct,
      overrides,
    },
    chain
  );
}

/** สร้าง draft ตั้งต้นจากเอกสารสินค้า */
export function productToUnitsDraft(product: Record<string, any> | null | undefined, lockExisting: boolean): ProductUnitsDraft {
  const base = productBaseUnit(product);
  const rawConversions = Array.isArray(product?.conversions) ? product.conversions : [];
  const tiers: UnitTierDraft[] = rawConversions
    .filter((t: any) => t && typeof t === "object" && cleanText(t.toUnit))
    .map((t: any) => ({
      id: nextTierId(),
      toUnit: cleanText(t.toUnit),
      relativeRate: String(t.relativeRate ?? t.rateToBase ?? ""),
      relativeToUnit: cleanText(t.relativeToUnit) || base,
      barcode: cleanText(t.barcode),
      ...(t.weightKg ? { weightKg: Number(t.weightKg) } : {}),
      ...(t.dimensions && typeof t.dimensions === "object" ? { dimensions: t.dimensions } : {}),
      locked: lockExisting,
    }));

  const up = product?.unitPricing && typeof product.unitPricing === "object" ? product.unitPricing : null;
  const overrides: ProductUnitsDraft["overrides"] = {};
  if (up?.overrides && typeof up.overrides === "object") {
    for (const [unit, o] of Object.entries(up.overrides as Record<string, any>)) {
      if (!o || typeof o !== "object") continue;
      const costText = o.cost !== null && o.cost !== undefined ? String(o.cost) : undefined;
      const priceText = o.price !== null && o.price !== undefined ? String(o.price) : undefined;
      if (costText !== undefined || priceText !== undefined) {
        overrides[unit] = { ...(costText !== undefined ? { costText } : {}), ...(priceText !== undefined ? { priceText } : {}) };
      }
    }
  }

  const initChain = resolveUnitChain(
    base,
    normalizeConversions(
      base,
      tiers.map((t) => ({ toUnit: t.toUnit, relativeRate: parsePosNumber(t.relativeRate), relativeToUnit: t.relativeToUnit }))
    )
  );
  const pinnedMain = cleanText(up?.mainUnit);
  const stockUnitInit = cleanText(product?.unit || product?.baseUnit) || base;
  const initialMainUnit =
    pinnedMain && initChain.some((l) => l.unit === pinnedMain)
      ? pinnedMain
      : !lockExisting && initChain.some((l) => l.unit === stockUnitInit)
        ? stockUnitInit
        : initChain[initChain.length - 1]?.unit || base;

  return {
    baseUnit: base,
    tiers,
    mainUnit: initialMainUnit,
    mainUnitPicked: lockExisting || Boolean(pinnedMain),
    mainCostText: up?.mainCost !== null && up?.mainCost !== undefined ? String(up.mainCost) : "",
    mainPriceText: up?.mainPrice !== null && up?.mainPrice !== undefined ? String(up.mainPrice) : "",
    retailMarkupText:
      up?.retailMarkupPct !== null && up?.retailMarkupPct !== undefined
        ? String(up.retailMarkupPct)
        : String(DEFAULT_RETAIL_MARKUP_PCT),
    overrides,
  };
}

/** ตรวจขั้นบรรจุภัณฑ์ที่กรอกไม่สมบูรณ์หรือต่อสายไม่ได้ */
export function findInvalidTiers(draft: ProductUnitsDraft, chain: UnitLevel[]): Array<{ id: string; reason: string }> {
  const base = cleanText(draft.baseUnit) || "ชิ้น";
  const inChain = new Set(chain.map((l) => l.unit));
  const seen = new Set<string>([base]);
  const out: Array<{ id: string; reason: string }> = [];
  for (const t of draft.tiers) {
    const unit = cleanText(t.toUnit);
    const rate = parsePosNumber(t.relativeRate);
    if (!unit) {
      out.push({ id: t.id, reason: "กรุณาระบุชื่อหน่วยบรรจุภัณฑ์" });
      continue;
    }
    if (unit === base) {
      out.push({ id: t.id, reason: `ชื่อหน่วยซ้ำกับหน่วยเล็กสุด "${base}"` });
      continue;
    }
    if (seen.has(unit)) {
      out.push({ id: t.id, reason: `ชื่อหน่วย "${unit}" ซ้ำกับขั้นอื่น` });
      continue;
    }
    seen.add(unit);
    if (!rate) {
      out.push({ id: t.id, reason: "อัตราบรรจุต้องมากกว่า 0" });
      continue;
    }
    if (rate === 1 && cleanText(t.relativeToUnit || base) === base) {
      out.push({ id: t.id, reason: "อัตราเทียบกับหน่วยเล็กสุดต้องไม่เท่ากับ 1" });
      continue;
    }
    if (!inChain.has(unit)) {
      out.push({ id: t.id, reason: `เชื่อมกับหน่วย "${cleanText(t.relativeToUnit) || base}" ไม่ได้ (ตรวจลำดับขั้นหรือการอ้างวนซ้ำ)` });
    }
  }
  return out;
}

export interface ProductUnitsEditorProps {
  draft: ProductUnitsDraft;
  onChange: (next: ProductUnitsDraft) => void;
  /** ล็อกหน่วยเล็กสุด (ใช้กับสินค้าที่เปิดใช้หลายหน่วยแล้ว) */
  baseUnitLocked?: boolean;
  /** ปิดการแก้ไขทั้งหมด (ผู้ไม่มีสิทธิ์ inventory:edit) */
  readOnly?: boolean;
  /** หน่วยเริ่มต้นของบรรจุภัณฑ์หลักเมื่อผู้ใช้ยังไม่ได้เลือกเอง (เช่น stockUnit ของสินค้าที่ยังไม่เปิดใช้) */
  defaultMainUnit?: string;
  /** ช่องเสริมต่อจากหน่วยเล็กสุด (เช่น หน่วยสต็อกปัจจุบันในโหมดแปลงหน่วย) */
  baseUnitSlot?: React.ReactNode;
  /** คำใบ้ใต้ช่องต้นทุน/ราคาขายหลัก (เช่น เว้นว่างให้ระบบคำนวณจากค่าเดิม) */
  blankMainHint?: { cost?: string; price?: string };
}

/**
 * ตัวแก้ไขโครงสร้างหน่วยและตารางราคาทุกหน่วย — ใช้ร่วมกันระหว่างหน้าสินค้าและหน้าสร้างสินค้าใหม่
 */
export function ProductUnitsEditor({
  draft,
  onChange,
  baseUnitLocked = false,
  readOnly = false,
  defaultMainUnit,
  baseUnitSlot,
  blankMainHint,
}: ProductUnitsEditorProps) {
  const settings = useCompanySettings();
  const [editingCell, setEditingCell] = useState<{ key: string; value: string } | null>(null);

  const baseUnit = cleanText(draft.baseUnit) || "ชิ้น";
  const conversions = useMemo(() => draftToConversions(draft), [draft]);
  const chain = useMemo(() => resolveUnitChain(baseUnit, conversions), [baseUnit, conversions]);
  const pricing = useMemo(() => draftToUnitPricing(draft, chain, defaultMainUnit), [draft, chain, defaultMainUnit]);
  const rows = useMemo(() => unitPriceTable(chain, pricing), [chain, pricing]);
  // ตารางค่าคำนวณล้วน (ไม่ใส่ overrides) เพื่อแสดงค่าที่คำนวณไว้ข้างต้นทุนที่แก้เองโดยไม่หารเอง
  const autoRows = useMemo(() => unitPriceTable(chain, { ...pricing, overrides: {} }), [chain, pricing]);
  const autoCostByUnit = useMemo(() => new Map(autoRows.map((r) => [r.unit, r.cost])), [autoRows]);
  const invalidTiers = useMemo(() => findInvalidTiers(draft, chain), [draft, chain]);
  const invalidMap = useMemo(() => new Map(invalidTiers.map((x) => [x.id, x.reason])), [invalidTiers]);
  const invalidNumbers = useMemo(() => findInvalidNumbers(draft), [draft]);

  // แสดงจากหน่วยใหญ่ → หน่วยเล็ก (เช่น ลัง → กล่อง → แพ็ค → หัว)
  const displayRows = useMemo(() => [...rows].reverse(), [rows]);
  const effectiveMainUnit = resolveDraftMainUnit(draft, chain, defaultMainUnit);
  const markupDisplay = pricing.retailMarkupPct ?? DEFAULT_RETAIL_MARKUP_PCT;

  const fmtMoney = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "-" : formatAmount(v, settings.locale));
  const fmtRate = (v: number) => Number(v).toLocaleString(settings.locale, { maximumFractionDigits: 4 });

  const updateField = <K extends keyof ProductUnitsDraft>(key: K, value: ProductUnitsDraft[K]) => {
    if (key === "mainUnit") {
      onChange({ ...draft, mainUnit: String(value ?? ""), mainUnitPicked: true });
      return;
    }
    // ตรึงบรรจุภัณฑ์หลักเมื่อผู้ใช้กรอกต้นทุน/ราคาหลักเอง เพื่อไม่ให้หน่วยที่กรอกไว้เปลี่ยนตามภายหลัง
    if ((key === "mainCostText" || key === "mainPriceText") && cleanText(value) !== "") {
      onChange({ ...draft, mainUnit: effectiveMainUnit, mainUnitPicked: true, [key]: value });
      return;
    }
    onChange({ ...draft, [key]: value });
  };

  const handleBaseUnitChange = (nextBase: string) => {
    const oldBase = baseUnit;
    const trimmed = nextBase;
    const nextBaseClean = cleanText(trimmed) || "ชิ้น";
    // อัปเดตขั้นที่อ้างหน่วยเล็กสุดเดิมให้ชี้มาหน่วยเล็กสุดใหม่โดยอัตโนมัติ (เฉพาะขั้นที่ไม่ล็อก)
    const nextTiers = draft.tiers.map((t) =>
      !t.locked && cleanText(t.relativeToUnit) === oldBase ? { ...t, relativeToUnit: nextBaseClean } : t
    );
    // ห้ามเปลี่ยน mainUnit ตามหน่วยเล็กสุดใหม่เมื่อยังไม่ได้เลือกเองในโหมดมี stockUnit (defaultMainUnit)
    // หรือเมื่อ mainUnit ที่เลือก/ตรึงไว้คือ stockUnit เดิม (เช่น กรอกทุนต่อกล่องก่อนแล้วค่อยเปลี่ยนหน่วยเล็กสุดเป็นเมตร)
    const shouldFollowBase =
      cleanText(draft.mainUnit) === oldBase &&
      (draft.mainUnitPicked
        ? cleanText(draft.mainUnit) !== cleanText(defaultMainUnit)
        : !cleanText(defaultMainUnit));
    const nextMain = shouldFollowBase ? nextBaseClean : draft.mainUnit;
    onChange({ ...draft, baseUnit: trimmed, tiers: nextTiers, mainUnit: nextMain });
  };

  const handleAddTier = () => {
    const largest = chain[chain.length - 1]?.unit || baseUnit;
    const existing = new Set([baseUnit, ...draft.tiers.map((t) => cleanText(t.toUnit)).filter(Boolean)]);
    const preferred = cleanText(defaultMainUnit);
    const suggested =
      preferred && !existing.has(preferred)
        ? preferred
        : PACKAGE_UNIT_CHOICES.find((u) => !existing.has(u)) || "";
    const newTier: UnitTierDraft = {
      id: nextTierId(),
      toUnit: suggested,
      relativeRate: "",
      relativeToUnit: largest,
      barcode: "",
      locked: false,
    };
    // ห้ามทำให้หน่วยหลักกระโดดเมื่อเพิ่มขั้นใหม่ (คง mainUnitPicked และปล่อยให้ resolveDraftMainUnit ยึด stockUnit หรือค่าที่เลือกไว้)
    const nextMain = cleanText(draft.mainUnit) || (!preferred ? effectiveMainUnit : "");
    onChange({ ...draft, mainUnit: nextMain, tiers: [...draft.tiers, newTier] });
  };

  const handleUpdateTier = (id: string, patch: Partial<UnitTierDraft>) => {
    const prev = draft.tiers.find((t) => t.id === id);
    const oldName = cleanText(prev?.toUnit);
    const newName = patch.toUnit !== undefined ? cleanText(patch.toUnit) : oldName;
    const nextTiers = draft.tiers.map((t) => {
      if (t.id === id) return { ...t, ...patch };
      // ถ้าเปลี่ยนชื่อหน่วยของขั้นนี้ ให้ขั้นอื่นที่อ้างชื่อเดิมตามเปลี่ยนไปด้วย
      if (oldName && newName && oldName !== newName && !t.locked && cleanText(t.relativeToUnit) === oldName) {
        return { ...t, relativeToUnit: newName };
      }
      return t;
    });
    const nextOverrides = { ...draft.overrides };
    if (oldName && newName && oldName !== newName && nextOverrides[oldName]) {
      nextOverrides[newName] = nextOverrides[oldName];
      delete nextOverrides[oldName];
    }
    const nextMain =
      draft.mainUnitPicked && oldName && newName && oldName !== newName && draft.mainUnit === oldName
        ? newName
        : draft.mainUnit;
    onChange({ ...draft, tiers: nextTiers, overrides: nextOverrides, mainUnit: nextMain });
  };

  const handleRemoveTier = (id: string) => {
    const removed = draft.tiers.find((t) => t.id === id);
    const removedUnit = cleanText(removed?.toUnit);
    const nextTiers = draft.tiers.filter((t) => t.id !== id);
    const nextOverrides = { ...draft.overrides };
    if (removedUnit) delete nextOverrides[removedUnit];
    const nextDraft = { ...draft, tiers: nextTiers, overrides: nextOverrides };
    const nextChain = resolveUnitChain(baseUnit, draftToConversions(nextDraft));
    if (draft.mainUnitPicked && removedUnit && cleanText(draft.mainUnit) === removedUnit) {
      const nextMain = resolveDraftMainUnit({ ...nextDraft, mainUnit: "", mainUnitPicked: false }, nextChain, defaultMainUnit);
      onChange({ ...nextDraft, mainUnit: nextMain, mainUnitPicked: baseUnitLocked });
      return;
    }
    onChange(nextDraft);
  };

  const handleOverrideChange = (unit: string, field: "costText" | "priceText", raw: string) => {
    const nextOverrides = { ...draft.overrides };
    const cur = { ...(nextOverrides[unit] || {}) };
    if (cleanText(raw) === "") {
      delete cur[field];
    } else {
      cur[field] = raw;
    }
    if (cur.costText === undefined && cur.priceText === undefined) {
      delete nextOverrides[unit];
    } else {
      nextOverrides[unit] = cur;
    }
    onChange({ ...draft, overrides: nextOverrides });
  };

  const handleResetOverride = (unit: string, field: "costText" | "priceText") => {
    setEditingCell(null);
    handleOverrideChange(unit, field, "");
  };

  // รายชื่อหน่วยที่ขั้นหนึ่งสามารถอ้างเป็นหน่วยแม่ได้ (หน่วยเล็กสุด + ขั้นอื่นที่ไม่ใช่ตัวเอง)
  const parentOptionsFor = (tier: UnitTierDraft) => {
    const self = cleanText(tier.toUnit);
    const set = new Set<string>([baseUnit]);
    for (const t of draft.tiers) {
      const u = cleanText(t.toUnit);
      if (u && u !== self) set.add(u);
    }
    const curParent = cleanText(tier.relativeToUnit);
    if (curParent && curParent !== self) set.add(curParent);
    return Array.from(set);
  };

  return (
    <div className="space-y-4">
      {/* ส่วนที่ 1: หน่วยเล็กสุด + ช่องเสริม (ถ้ามี) */}
      <div className={cn("grid grid-cols-1 gap-3", baseUnitSlot ? "md:grid-cols-2" : "md:grid-cols-2")}>
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-bold text-white/60 truncate">หน่วยเล็กสุด</label>
            {baseUnitLocked && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[11px] font-semibold text-white/50 shrink-0">
                <Lock size={11} /> แก้ไม่ได้
              </span>
            )}
          </div>
          {baseUnitLocked || readOnly ? (
            <div
              className="h-9 px-4 rounded-full bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2 text-[14px] font-bold text-white/80 min-w-0"
              title={baseUnit}
            >
              <span className="truncate min-w-0">{baseUnit}</span>
              {baseUnitLocked && <Lock size={13} className="text-white/30 shrink-0" />}
            </div>
          ) : (
            <ChoiceInput
              value={draft.baseUnit}
              onChange={handleBaseUnitChange}
              options={BASE_UNIT_CHOICES}
              placeholder="เช่น เมตร, หัว, ชิ้น"
              inputClassName="h-9 text-[14px]"
            />
          )}
          <p className="text-[11px] text-white/40 truncate" title="ยอดคงเหลือ ล็อต และต้นทุนสต็อกจะนับเป็นหน่วยเล็กสุดนี้">
            ยอดคงเหลือ ล็อต และต้นทุนสต็อกจะนับเป็นหน่วยเล็กสุดนี้
          </p>
        </div>

        {baseUnitSlot && <div className="min-w-0">{baseUnitSlot}</div>}
      </div>

      {/* ส่วนที่ 2: ขั้นบรรจุภัณฑ์ */}
      <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-bold text-white truncate">ขั้นบรรจุภัณฑ์</p>
            <p className="text-[11px] text-white/45 truncate">
              กำหนดความสัมพันธ์ทีละขั้น เช่น 1 กล่อง = 305 เมตร หรือ 1 แพ็ค = 10 หัว → 1 กล่อง = 10 แพ็ค → 1 ลัง = 20 กล่อง
            </p>
          </div>
          {!readOnly && (
            <PillButton
              type="button"
              variant="glass"
              className="h-8 px-3.5 text-[12px] text-nexus-teal border-nexus-teal/30 hover:bg-nexus-teal/15"
              onClick={handleAddTier}
              data-add-unit-tier
            >
              <Plus size={13} /> เพิ่มขั้นบรรจุภัณฑ์
            </PillButton>
          )}
        </div>

        {draft.tiers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 px-4 py-3 text-center">
            <p className="text-[12px] text-white/45">
              ยังไม่มีขั้นบรรจุภัณฑ์เพิ่มเติม (มีเฉพาะหน่วยเล็กสุด{" "}
              <span className="text-white font-semibold">{baseUnit}</span>)
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {draft.tiers.map((tier) => {
              const tierDisabled = readOnly || !!tier.locked;
              const tierErr = invalidMap.get(tier.id);
              const cumRate = cleanText(tier.toUnit) ? rateOf(tier.toUnit, chain) : 0;
              const parentOptions = parentOptionsFor(tier);
              return (
                <div
                  key={tier.id}
                  data-unit-tier-row
                  className={cn(
                    "rounded-xl border p-2.5 space-y-1.5 transition-colors",
                    tierErr ? "border-danger/40 bg-danger/5" : "border-white/10 bg-black/20"
                  )}
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                    {/* 1 [toUnit] */}
                    <div className="md:col-span-4 flex items-center gap-2 min-w-0">
                      <span className="text-[12px] font-bold text-white/50 shrink-0 w-4 text-center">1</span>
                      <div className="min-w-0 flex-1">
                        {tierDisabled ? (
                          <div
                            className="h-9 px-3.5 rounded-full bg-white/[0.03] border border-white/10 flex items-center text-[14px] font-bold text-white/80 min-w-0"
                            title={tier.toUnit}
                          >
                            <span className="truncate">{tier.toUnit}</span>
                          </div>
                        ) : (
                          <ChoiceInput
                            value={tier.toUnit}
                            onChange={(val) => handleUpdateTier(tier.id, { toUnit: val })}
                            options={PACKAGE_UNIT_CHOICES}
                            placeholder="หน่วยบรรจุ เช่น กล่อง"
                            inputClassName="h-9 text-[14px]"
                          />
                        )}
                      </div>
                    </div>

                    {/* = [relativeRate] */}
                    <div className="md:col-span-3 flex items-center gap-2 min-w-0">
                      <span className="text-[12px] font-bold text-white/50 shrink-0">=</span>
                      <div className="min-w-0 flex-1">
                        <PillInput
                          type="text"
                          inputMode="decimal"
                          value={tier.relativeRate}
                          disabled={readOnly}
                          onChange={(e) => handleUpdateTier(tier.id, { relativeRate: e.target.value })}
                          placeholder="จำนวน"
                          aria-label={`อัตราบรรจุของ ${tier.toUnit || "หน่วยบรรจุ"}`}
                          className="h-9 px-3.5 text-right mono-numbers font-bold"
                        />
                      </div>
                    </div>

                    {/* [relativeToUnit] */}
                    <div className="md:col-span-4 min-w-0">
                      <PillSelect
                        noUsageSort
                        value={tier.relativeToUnit || baseUnit}
                        disabled={tierDisabled}
                        onChange={(e) => handleUpdateTier(tier.id, { relativeToUnit: e.target.value })}
                        aria-label={`หน่วยเทียบของ ${tier.toUnit || "หน่วยบรรจุ"}`}
                        className="h-9"
                      >
                        {parentOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </PillSelect>
                    </div>

                    {/* ล็อก หรือ ลบ */}
                    <div className="md:col-span-1 flex items-center justify-end gap-1 shrink-0">
                      {tier.locked ? (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] text-white/45 shrink-0"
                          title="ขั้นเดิมที่บันทึกไว้แล้ว ล็อกชื่อหน่วย (ปรับอัตราบรรจุได้)"
                        >
                          <Lock size={11} />
                        </span>
                      ) : !readOnly ? (
                        <PillButton
                          type="button"
                          variant="ghost"
                          className="h-8 w-8 p-0 text-danger/80 hover:text-danger hover:bg-danger/10"
                          onClick={() => handleRemoveTier(tier.id)}
                          title="ลบขั้นบรรจุภัณฑ์นี้"
                          aria-label="ลบขั้นบรรจุภัณฑ์นี้"
                        >
                          <Trash2 size={14} />
                        </PillButton>
                      ) : null}
                    </div>
                  </div>

                  {/* แถวสถานะต่อสาย */}
                  {tierErr ? (
                    <p className="text-[11px] text-danger font-medium flex items-center gap-1.5 pl-6">
                      <AlertTriangle size={12} className="shrink-0" />
                      <span className="truncate" title={tierErr}>{tierErr}</span>
                    </p>
                  ) : cumRate > 0 ? (
                    <p
                      className="text-[11px] text-white/45 pl-6 truncate"
                      title={`1 ${cleanText(tier.toUnit)} = ${fmtRate(cumRate)} ${baseUnit}`}
                    >
                      1 {cleanText(tier.toUnit)} ={" "}
                      <span className="text-nexus-teal font-semibold mono-numbers">{fmtRate(cumRate)}</span> {baseUnit}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ส่วนที่ 3: ตั้งค่าราคาจากบรรจุภัณฑ์หลัก */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="space-y-1.5 min-w-0">
          <label className="text-[11px] font-bold text-white/60 block truncate">บรรจุภัณฑ์หลัก</label>
          <PillSelect
            noUsageSort
            value={effectiveMainUnit}
            disabled={readOnly}
            onChange={(e) => updateField("mainUnit", e.target.value)}
            aria-label="บรรจุภัณฑ์หลัก"
            className="h-9"
          >
            {[...chain].reverse().map((l) => (
              <option key={l.unit} value={l.unit}>
                {l.unit}
              </option>
            ))}
          </PillSelect>
          <p className="text-[11px] text-white/40 truncate">หน่วยอื่นคำนวณสัดส่วนจากหน่วยนี้</p>
        </div>

        <div className="space-y-1.5 min-w-0">
          <label className="text-[11px] font-bold text-white/60 block truncate" title={`ต้นทุนต่อ ${effectiveMainUnit} (บาท)`}>
            ต้นทุนต่อ {effectiveMainUnit} (บาท)
          </label>
          <PillInput
            type="text"
            inputMode="decimal"
            value={draft.mainCostText}
            disabled={readOnly}
            onChange={(e) => updateField("mainCostText", e.target.value)}
            placeholder={blankMainHint?.cost ? "เว้นว่างเพื่อใช้ค่าเดิม" : "เช่น 6450.75"}
            className={cn(
              "h-9 px-4 text-right mono-numbers font-bold",
              invalidNumbers.mainCost && "border-danger/60 bg-danger/5 text-danger"
            )}
            data-main-cost-input
          />
          {invalidNumbers.mainCost ? (
            <p className="text-[11px] text-danger font-medium truncate" title={invalidNumbers.mainCost}>
              {invalidNumbers.mainCost}
            </p>
          ) : blankMainHint?.cost ? (
            <p className="text-[11px] text-white/40 truncate" title={blankMainHint.cost}>
              {blankMainHint.cost}
            </p>
          ) : (
            <p className="text-[11px] text-white/40 truncate">ต้นทุนตั้งต้นต่อ 1 {effectiveMainUnit}</p>
          )}
        </div>

        <div className="space-y-1.5 min-w-0">
          <label className="text-[11px] font-bold text-white/60 block truncate" title={`ราคาขายต่อ ${effectiveMainUnit} (บาท)`}>
            ราคาขายต่อ {effectiveMainUnit} (บาท)
          </label>
          <PillInput
            type="text"
            inputMode="decimal"
            value={draft.mainPriceText}
            disabled={readOnly}
            onChange={(e) => updateField("mainPriceText", e.target.value)}
            placeholder={blankMainHint?.price ? "เว้นว่างเพื่อใช้ค่าเดิม" : "เช่น 7500"}
            className={cn(
              "h-9 px-4 text-right mono-numbers font-bold",
              invalidNumbers.mainPrice ? "border-danger/60 bg-danger/5 text-danger" : "text-nexus-teal"
            )}
            data-main-price-input
          />
          {invalidNumbers.mainPrice ? (
            <p className="text-[11px] text-danger font-medium truncate" title={invalidNumbers.mainPrice}>
              {invalidNumbers.mainPrice}
            </p>
          ) : blankMainHint?.price ? (
            <p className="text-[11px] text-white/40 truncate" title={blankMainHint.price}>
              {blankMainHint.price}
            </p>
          ) : (
            <p className="text-[11px] text-white/40 truncate">ราคาขายก่อน VAT ต่อ 1 {effectiveMainUnit}</p>
          )}
        </div>

        <div className="space-y-1.5 min-w-0">
          <label className="text-[11px] font-bold text-white/60 block truncate">% บวกปลีก</label>
          <PillInput
            type="text"
            inputMode="decimal"
            value={draft.retailMarkupText}
            disabled={readOnly}
            onChange={(e) => updateField("retailMarkupText", e.target.value)}
            placeholder={String(DEFAULT_RETAIL_MARKUP_PCT)}
            className={cn(
              "h-9 px-4 text-right mono-numbers font-bold",
              invalidNumbers.retailMarkup && "border-danger/60 bg-danger/5 text-danger"
            )}
            data-retail-markup-input
          />
          {invalidNumbers.retailMarkup ? (
            <p className="text-[11px] text-danger font-medium truncate" title={invalidNumbers.retailMarkup}>
              {invalidNumbers.retailMarkup}
            </p>
          ) : (
            <p className="text-[11px] text-white/40 truncate">บวกเพิ่มให้หน่วยเล็กสุด (ค่าเริ่มต้น 10%)</p>
          )}
        </div>
      </div>

      {/* ข้อความแจ้งนโยบายราคาและต้นทุน */}
      <div className="rounded-xl border border-nexus-teal/20 bg-nexus-teal/5 px-3.5 py-2.5 flex items-start gap-2.5">
        <Layers size={14} className="text-nexus-teal shrink-0 mt-0.5" />
        <p className="text-[12px] text-white/75 leading-relaxed">
          ราคาขายเป็น<span className="text-white font-semibold">ราคาก่อน VAT</span> · ต้นทุนที่ปัดขึ้นเป็นบาทใช้แสดงและตั้งราคาเท่านั้น สต็อก ต้นทุนขาย และบัญชีใช้ต้นทุนจริงของล็อต
        </p>
      </div>

      {/* ส่วนที่ 4: ตารางหน่วย ต้นทุน ราคาขาย */}
      <div className="rounded-xl border border-white/10 bg-black/25 overflow-hidden">
        <table className="w-full table-fixed border-collapse" data-unit-price-table>
          <colgroup>
            <col className="w-[32%]" />
            <col className="w-[22%]" />
            <col className="w-[23%]" />
            <col className="w-[23%]" />
          </colgroup>
          <thead>
            <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold text-white/55">
              <th className="px-3.5 py-2.5 text-left truncate" title="หน่วย">หน่วย</th>
              <th className="px-3.5 py-2.5 text-right truncate" title="เท่ากับกี่หน่วยเล็กสุด">เท่ากับกี่หน่วยเล็กสุด</th>
              <th className="px-3.5 py-2.5 text-right truncate" title="ต้นทุน (บาท)">ต้นทุน (บาท)</th>
              <th className="px-3.5 py-2.5 text-right truncate" title="ราคาขาย (บาท)">ราคาขาย (บาท)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5 text-[12px]">
            {displayRows.map((row) => {
              const autoCost = autoCostByUnit.get(row.unit) ?? null;
              const costCellKey = `${row.unit}::cost`;
              const priceCellKey = `${row.unit}::price`;
              const costErr = invalidNumbers[`override:${row.unit}:cost`];
              const priceErr = invalidNumbers[`override:${row.unit}:price`];
              const costEditing = editingCell?.key === costCellKey;
              const priceEditing = editingCell?.key === priceCellKey;
              const costDisplay = costEditing
                ? editingCell.value
                : costErr
                  ? (draft.overrides[row.unit]?.costText ?? "")
                  : row.cost !== null
                    ? fmtMoney(row.cost)
                    : "";
              const priceDisplay = priceEditing
                ? editingCell.value
                : priceErr
                  ? (draft.overrides[row.unit]?.priceText ?? "")
                  : row.price !== null
                    ? fmtMoney(row.price)
                    : "";

              return (
                <tr key={row.unit} className="hover:bg-white/[0.02] align-top" data-unit-row={row.unit}>
                  {/* คอลัมน์ 1: หน่วย + ป้ายสถานะ */}
                  <td className="px-3.5 py-3 min-w-0">
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="text-[14px] font-bold text-white truncate" title={row.unit}>
                        {row.unit}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {row.isMain && (
                          <span className="px-2 py-0.5 rounded-full bg-nexus-teal/15 border border-nexus-teal/30 text-nexus-teal text-[11px] font-bold shrink-0">
                            บรรจุภัณฑ์หลัก
                          </span>
                        )}
                        {row.isSmallest && (
                          <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-white/75 text-[11px] font-semibold shrink-0">
                            หน่วยเล็กสุด
                          </span>
                        )}
                        {row.retailMarkup && (
                          <span className="px-2 py-0.5 rounded-full bg-warning/15 border border-warning/30 text-warning text-[11px] font-semibold shrink-0">
                            บวกปลีก +{fmtRate(markupDisplay)}%
                          </span>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* คอลัมน์ 2: เท่ากับกี่หน่วยเล็กสุด */}
                  <td className="px-3.5 py-3 text-right min-w-0">
                    <div
                      className="inline-flex items-baseline justify-end gap-1 max-w-full"
                      title={`${fmtRate(row.rateToBase)} ${baseUnit}`}
                    >
                      <span className="font-bold text-white mono-numbers shrink-0">{fmtRate(row.rateToBase)}</span>
                      <span className="text-white/55 truncate min-w-0">{baseUnit}</span>
                    </div>
                  </td>

                  {/* คอลัมน์ 3: ต้นทุน */}
                  <td className="px-3.5 py-2.5 text-right min-w-0">
                    <div className="space-y-1">
                      {readOnly ? (
                        <div className="h-8 flex items-center justify-end font-bold text-white mono-numbers">
                          {fmtMoney(row.cost)}
                        </div>
                      ) : (
                        <PillInput
                          type="text"
                          inputMode="decimal"
                          value={costDisplay}
                          placeholder="-"
                          aria-label={`ต้นทุนต่อ ${row.unit}`}
                          onFocus={(e) => {
                            const init = row.costManual
                              ? draft.overrides[row.unit]?.costText ?? (row.cost !== null ? String(row.cost) : "")
                              : row.cost !== null
                                ? String(row.cost)
                                : "";
                            setEditingCell({ key: costCellKey, value: init });
                            requestAnimationFrame(() => e.target.select());
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditingCell({ key: costCellKey, value: val });
                            handleOverrideChange(row.unit, "costText", val);
                          }}
                          onBlur={() => setEditingCell((cur) => (cur?.key === costCellKey ? null : cur))}
                          className={cn(
                            "h-8 px-3 text-right mono-numbers text-[12px] font-bold",
                            costErr
                              ? "border-danger/60 bg-danger/5 text-danger"
                              : row.costManual
                                ? "border-warning/40 bg-warning/5 text-warning"
                                : "text-white"
                          )}
                        />
                      )}

                      {costErr ? (
                        <p className="text-[11px] text-danger font-medium truncate" title={costErr}>
                          {costErr}
                        </p>
                      ) : row.costManual ? (
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-warning/15 text-warning text-[11px] font-bold shrink-0">
                            แก้เอง
                          </span>
                          {autoCost !== null && (
                            <span
                              className="text-[11px] text-white/45 mono-numbers truncate"
                              title={`ค่าคำนวณ ${fmtMoney(autoCost)}`}
                            >
                              คำนวณ {fmtMoney(autoCost)}
                            </span>
                          )}
                          {!readOnly && (
                            <PillButton
                              type="button"
                              variant="ghost"
                              className="h-8 px-2 text-[11px] text-white/65 hover:text-nexus-teal"
                              onClick={() => handleResetOverride(row.unit, "costText")}
                              title="กลับไปใช้ค่าคำนวณ"
                            >
                              <RotateCcw size={11} /> ใช้ค่าคำนวณ
                            </PillButton>
                          )}
                        </div>
                      ) : row.costExact !== null && row.cost !== null && row.costExact !== row.cost ? (
                        <p
                          className="text-[11px] text-white/40 mono-numbers truncate"
                          title={`ต้นทุนตามสัดส่วนก่อนปัด ${fmtMoney(row.costExact)} บาท`}
                        >
                          ตามสัดส่วน {fmtMoney(row.costExact)}
                        </p>
                      ) : null}
                    </div>
                  </td>

                  {/* คอลัมน์ 4: ราคาขาย */}
                  <td className="px-3.5 py-2.5 text-right min-w-0">
                    <div className="space-y-1">
                      {readOnly ? (
                        <div className="h-8 flex items-center justify-end font-bold text-nexus-teal mono-numbers">
                          {fmtMoney(row.price)}
                        </div>
                      ) : (
                        <PillInput
                          type="text"
                          inputMode="decimal"
                          value={priceDisplay}
                          placeholder="-"
                          aria-label={`ราคาขายต่อ ${row.unit}`}
                          onFocus={(e) => {
                            const init = row.priceManual
                              ? draft.overrides[row.unit]?.priceText ?? (row.price !== null ? String(row.price) : "")
                              : row.price !== null
                                ? String(row.price)
                                : "";
                            setEditingCell({ key: priceCellKey, value: init });
                            requestAnimationFrame(() => e.target.select());
                          }}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditingCell({ key: priceCellKey, value: val });
                            handleOverrideChange(row.unit, "priceText", val);
                          }}
                          onBlur={() => setEditingCell((cur) => (cur?.key === priceCellKey ? null : cur))}
                          className={cn(
                            "h-8 px-3 text-right mono-numbers text-[12px] font-bold",
                            priceErr
                              ? "border-danger/60 bg-danger/5 text-danger"
                              : row.priceManual
                                ? "border-warning/40 bg-warning/5 text-warning"
                                : "text-nexus-teal"
                          )}
                        />
                      )}

                      {priceErr ? (
                        <p className="text-[11px] text-danger font-medium truncate" title={priceErr}>
                          {priceErr}
                        </p>
                      ) : row.priceManual && (
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-warning/15 text-warning text-[11px] font-bold shrink-0">
                            แก้เอง
                          </span>
                          {row.priceAuto !== null && (
                            <span
                              className="text-[11px] text-white/45 mono-numbers truncate"
                              title={`ค่าคำนวณ ${fmtMoney(row.priceAuto)}`}
                            >
                              คำนวณ {fmtMoney(row.priceAuto)}
                            </span>
                          )}
                          {!readOnly && (
                            <PillButton
                              type="button"
                              variant="ghost"
                              className="h-8 px-2 text-[11px] text-white/65 hover:text-nexus-teal"
                              onClick={() => handleResetOverride(row.unit, "priceText")}
                              title="กลับไปใช้ค่าคำนวณ"
                            >
                              <RotateCcw size={11} /> ใช้ค่าคำนวณ
                            </PillButton>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * การ์ดสินค้าหลายหน่วยสำหรับหน้าสินค้า (`/inventory/[id]`)
 * - แสดงเฉพาะสินค้าที่นับสต็อก (`isStockItem`)
 * - ยังไม่เปิดใช้: แปลงหน่วยสต็อกผ่าน `/api/inventory/unit-convert` (`preview` → ยืนยัน `apply`)
 * - เปิดใช้แล้ว: แก้ราคาและเพิ่มขั้นบรรจุภัณฑ์ผ่าน `/api/master-data`
 */
export function ProductUnitsCard({
  product,
  onSaved,
}: {
  product: Record<string, any> | null | undefined;
  onSaved?: () => void;
}) {
  const { companyId, roles } = useAuth();
  const { showAlert, showConfirm } = useSystemDialog();
  const settings = useCompanySettings();

  const canEdit = can(roles, "inventory:edit");
  const enabled = unitsEnabled(product);
  const currentStockUnit = cleanText(product?.unit || product?.baseUnit) || "ชิ้น";

  // ใช้ลายเซ็นของข้อมูลฝั่งเซิร์ฟเวอร์เพื่อรีเซ็ต draft เมื่อสินค้าเปลี่ยนหรือบันทึกสำเร็จ
  const serverSig = useMemo(
    () =>
      JSON.stringify({
        id: product?.id || "",
        enabled,
        baseUnit: productBaseUnit(product),
        unit: product?.unit || "",
        conversions: product?.conversions || [],
        unitPricing: product?.unitPricing || null,
      }),
    [product, enabled]
  );

  const [draft, setDraft] = useState<ProductUnitsDraft>(() => productToUnitsDraft(product, enabled));
  const [stockUnit, setStockUnit] = useState<string>(currentStockUnit);
  const [preview, setPreview] = useState<ConvertPreviewResponse | null>(null);
  const [previewPayload, setPreviewPayload] = useState<ConvertRequestPayload | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState<"preview" | "apply" | "save" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(productToUnitsDraft(product, enabled));
    setStockUnit(cleanText(product?.unit || product?.baseUnit) || "ชิ้น");
    setPreview(null);
    setPreviewPayload(null);
    setConfirmOpen(false);
    setErrorMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ซิงก์เฉพาะเมื่อข้อมูลสินค้าฝั่งเซิร์ฟเวอร์เปลี่ยน
  }, [serverSig]);

  // คำนวณสายหน่วยและตารางปัจจุบัน (เรียกจาก product-units.ts เท่านั้น)
  const baseUnit = cleanText(draft.baseUnit) || "ชิ้น";
  const defaultMainUnit = !enabled ? cleanText(stockUnit) || currentStockUnit : undefined;
  const cleanConversions = useMemo(() => draftToConversions(draft), [draft]);
  const chain = useMemo(() => resolveUnitChain(baseUnit, cleanConversions), [baseUnit, cleanConversions]);
  const cleanPricing = useMemo(() => draftToUnitPricing(draft, chain, defaultMainUnit), [draft, chain, defaultMainUnit]);
  const invalidTiers = useMemo(() => findInvalidTiers(draft, chain), [draft, chain]);
  const invalidNumbers = useMemo(() => findInvalidNumbers(draft), [draft]);
  const hasInvalidNumbers = Object.keys(invalidNumbers).length > 0;
  const formLocked = !canEdit || busy !== null;

  // ตรวจว่าข้อมูลมีการแก้ไขจากค่าที่บันทึกไว้หรือไม่ (สำหรับโหมดเปิดใช้แล้ว)
  const savedComparable = useMemo(() => {
    if (!enabled) return "";
    const savedBase = productBaseUnit(product);
    const savedConv = normalizeConversions(savedBase, product?.conversions);
    const savedChain = resolveUnitChain(savedBase, savedConv);
    const savedPricing = normalizeUnitPricing(product?.unitPricing, savedChain);
    return JSON.stringify({ conversions: savedConv, unitPricing: savedPricing });
  }, [enabled, product]);

  const currentComparable = useMemo(
    () => JSON.stringify({ conversions: cleanConversions, unitPricing: cleanPricing }),
    [cleanConversions, cleanPricing]
  );
  const isDirty = enabled && currentComparable !== savedComparable;

  // ตรวจว่ามีการแก้อัตราบรรจุของขั้นเดิมหรือไม่ เพื่อแจ้งผลต่อการแสดงสต็อกก่อนบันทึก
  const savedChain = useMemo(() => (enabled ? productUnitChain(product) : []), [enabled, product]);
  const packRateChanged = useMemo(() => {
    if (!enabled || invalidTiers.length > 0) return false;
    const savedRateByUnit = new Map(savedChain.map((l) => [l.unit, l.rateToBase]));
    for (const level of chain) {
      if (level.unit === baseUnit) continue;
      const prevRate = savedRateByUnit.get(level.unit);
      if (prevRate !== undefined && Math.abs(prevRate - level.rateToBase) > 1e-9) return true;
    }
    return false;
  }, [enabled, invalidTiers.length, savedChain, chain, baseUnit]);

  const onHandBase = Number(product?.stockStatus?.onHand || 0);
  const repackStockNotice = useMemo(() => {
    if (!enabled || !packRateChanged || onHandBase === 0 || invalidTiers.length > 0) return null;
    const formattedBase = onHandBase.toLocaleString(settings.locale, { maximumFractionDigits: 4 });
    const nextDisplay = packsText(onHandBase, chain, cleanPricing.mainUnit, settings.locale);
    return `ยอดสต็อกจริง ${formattedBase} ${baseUnit}ไม่เปลี่ยน จะแสดงเป็น ${nextDisplay} ถ้านับจริงไม่ตรงให้ตรวจนับ`;
  }, [enabled, packRateChanged, onHandBase, invalidTiers.length, settings.locale, chain, cleanPricing.mainUnit, baseUnit]);

  // แสดงเฉพาะสินค้าที่นับสต็อก
  if (!product || !isStockItem(product)) return null;

  const fmtMoney = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "-" : formatAmount(v, settings.locale));
  const fmtQty = (v: number | null | undefined) =>
    v == null || !Number.isFinite(v) ? "-" : Number(v).toLocaleString(settings.locale, { maximumFractionDigits: 4 });
  const fmtCost = (v: number | null | undefined) => {
    if (v == null || !Number.isFinite(v)) return "-";
    const hasSubSatang = Math.abs(Math.round(v * 100) - v * 100) > 1e-6;
    return hasSubSatang
      ? Number(v).toLocaleString(settings.locale, { minimumFractionDigits: 2, maximumFractionDigits: 6 })
      : formatAmount(v, settings.locale);
  };

  // แก้ช่องใดหลังดูตัวอย่าง = ล้างผลตัวอย่างทันที ต้องดูตัวอย่างใหม่ก่อนยืนยัน (ล็อกระหว่างส่งคำขอ)
  const handleDraftChange = (next: ProductUnitsDraft) => {
    if (busy !== null) return;
    setDraft(next);
    if (preview) {
      setPreview(null);
      setPreviewPayload(null);
    }
    setErrorMsg(null);
  };

  const handleStockUnitChange = (next: string) => {
    if (busy !== null) return;
    setStockUnit(next);
    if (preview) {
      setPreview(null);
      setPreviewPayload(null);
    }
    setErrorMsg(null);
  };

  // ข้อมูลต้นทุนและราคาเดิมเพื่อแสดงเป็นคำใบ้ตอนยังไม่เปิดใช้
  const existingWac = Number(product?.pricing?.costWAC ?? product?.costPrice ?? 0);
  const existingPrice = Number(product?.pricing?.pricePOS ?? product?.unitPrice ?? product?.price ?? 0);
  const blankMainHint = !enabled
    ? {
        cost:
          existingWac > 0
            ? `ค่าเดิม ${fmtCost(existingWac)} บาท/${currentStockUnit} · เว้นว่างให้ระบบคำนวณ`
            : "เว้นว่างเพื่อให้ระบบคำนวณจากต้นทุนเดิม",
        price:
          existingPrice > 0
            ? `ค่าเดิม ${fmtMoney(existingPrice)} บาท/${currentStockUnit} · เว้นว่างให้ระบบคำนวณ`
            : "เว้นว่างเพื่อให้ระบบคำนวณจากราคาเดิม",
      }
    : undefined;

  const stockUnitChoices = Array.from(new Set([currentStockUnit, ...chain.map((l) => l.unit), ...BASE_UNIT_CHOICES]));

  // ---- ข) สินค้าที่ยังไม่เปิดใช้: ดูตัวอย่างก่อนแปลง ----
  const handlePreviewConvert = async () => {
    if (!companyId || !product?.id) return;
    if (!cleanText(draft.baseUnit)) {
      setErrorMsg("กรุณาระบุหน่วยเล็กสุด");
      return;
    }
    if (invalidTiers.length > 0) {
      setErrorMsg("กรุณาแก้ไขขั้นบรรจุภัณฑ์ที่ไม่ถูกต้องก่อนดูตัวอย่าง");
      return;
    }
    if (hasInvalidNumbers) {
      setErrorMsg("กรุณาแก้ไขช่องตัวเลขที่ไม่ถูกต้องก่อนดูตัวอย่าง");
      return;
    }

    const payload: ConvertRequestPayload = {
      companyId,
      productId: String(product.id),
      baseUnit,
      conversions: cleanConversions,
      stockUnit: cleanText(stockUnit) || currentStockUnit,
      unitPricing: cleanPricing,
    };

    setBusy("preview");
    setErrorMsg(null);
    setPreview(null);
    setPreviewPayload(null);
    try {
      const res = await apiFetch("/api/inventory/unit-convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, action: "preview" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || "ดูตัวอย่างการแปลงหน่วยไม่สำเร็จ");
      }
      setPreview(data as ConvertPreviewResponse);
      setPreviewPayload(payload);
    } catch (e: any) {
      setErrorMsg(e?.message || "ดูตัวอย่างการแปลงหน่วยไม่สำเร็จ");
    } finally {
      setBusy(null);
    }
  };

  // ---- ข) สินค้าที่ยังไม่เปิดใช้: ยืนยันแปลงจริง ----
  const handleApplyConvert = async () => {
    if (!preview || !previewPayload || !preview.ok) return;
    setBusy("apply");
    setErrorMsg(null);
    try {
      const res = await apiFetch("/api/inventory/unit-convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...previewPayload,
          action: "apply",
          expect: preview.expect,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        // 409: แสดงข้อความจากเซิร์ฟเวอร์และล้างผลตัวอย่างให้ดูใหม่ ห้ามยิงซ้ำเอง
        const msg = data.error || "ข้อมูลสต็อกเปลี่ยนไปจากตอนดูตัวอย่าง กรุณากดดูตัวอย่างใหม่อีกครั้ง";
        setConfirmOpen(false);
        setPreview(null);
        setPreviewPayload(null);
        setErrorMsg(msg);
        await showAlert(msg);
        return;
      }
      if (!res.ok || data.success === false) {
        throw new Error(data.error || "แปลงหน่วยสต็อกไม่สำเร็จ");
      }
      setConfirmOpen(false);
      setPreview(null);
      setPreviewPayload(null);
      await showAlert("แปลงหน่วยสต็อกและเปิดใช้สินค้าหลายหน่วยเรียบร้อยแล้ว");
      onSaved?.();
    } catch (e: any) {
      const msg = e?.message || "แปลงหน่วยสต็อกไม่สำเร็จ";
      setConfirmOpen(false);
      setErrorMsg(msg);
      await showAlert(msg);
    } finally {
      setBusy(null);
    }
  };

  // ---- ค) สินค้าที่เปิดใช้แล้ว: บันทึกราคาและขั้นบรรจุภัณฑ์ที่เพิ่มใหม่ ----
  const handleSaveEnabled = async () => {
    if (!companyId || !product?.id) return;
    if (invalidTiers.length > 0) {
      setErrorMsg("กรุณาแก้ไขขั้นบรรจุภัณฑ์ที่ไม่ถูกต้องก่อนบันทึก");
      return;
    }
    if (hasInvalidNumbers) {
      setErrorMsg("กรุณาแก้ไขช่องตัวเลขที่ไม่ถูกต้องก่อนบันทึก");
      return;
    }

    if (repackStockNotice) {
      const ok = await showConfirm(repackStockNotice, "ยืนยันการแก้อัตราบรรจุ");
      if (!ok) return;
    }

    const baseRetailPrice = unitPrice(chain, cleanPricing, baseUnit);
    // ห้ามส่ง supplierConfig / priceProject / priceWholesale / minimumFloorPrice มาพร้อม conversions (server ปรับให้เอง)
    const changes: Record<string, any> = {
      conversions: cleanConversions,
      unitPricing: cleanPricing,
    };
    // ต้องส่ง pricing.pricePOS และ unitPrice คู่กัน เพราะเอกสารและหน้าจออื่นอ่านจากฟิลด์เหล่านี้
    if (baseRetailPrice !== null) {
      changes.pricing = { pricePOS: baseRetailPrice };
      changes.unitPrice = baseRetailPrice;
    }

    setBusy("save");
    setErrorMsg(null);
    try {
      const res = await apiFetch("/api/master-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          action: "update",
          entity: "products",
          id: product.id,
          scope: "company",
          changes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || "บันทึกตารางหน่วยและราคาไม่สำเร็จ");
      }
      await showAlert("บันทึกตารางหน่วยและราคาเรียบร้อยแล้ว");
      onSaved?.();
    } catch (e: any) {
      const msg = e?.message || "บันทึกตารางหน่วยและราคาไม่สำเร็จ";
      setErrorMsg(msg);
      await showAlert(msg);
    } finally {
      setBusy(null);
    }
  };

  const beforeAfterRows = preview
    ? [
        { label: "คงเหลือ", before: `${fmtQty(preview.before.onHand)} ${preview.fromUnit}`, after: `${fmtQty(preview.after.onHand)} ${preview.toUnit}` },
        { label: "จอง", before: `${fmtQty(preview.before.reserved)} ${preview.fromUnit}`, after: `${fmtQty(preview.after.reserved)} ${preview.toUnit}` },
        { label: "พร้อมใช้", before: `${fmtQty(preview.before.available)} ${preview.fromUnit}`, after: `${fmtQty(preview.after.available)} ${preview.toUnit}` },
        {
          label: "ต้นทุนเฉลี่ย",
          before: `${fmtCost(preview.before.costWAC)} บาท/${preview.fromUnit}`,
          after: `${fmtCost(preview.after.costWAC)} บาท/${preview.toUnit}`,
        },
        {
          label: "มูลค่าสต็อก",
          before: `${fmtMoney(preview.before.value)} บาท`,
          after: `${fmtMoney(preview.after.value)} บาท`,
        },
      ]
    : [];

  return (
    <div data-product-units-card>
      <GlassCard className="p-4 sm:p-5 border-white/10 bg-black/20 space-y-4">
        {/* ส่วนหัวการ์ด */}
        <div className="flex items-center justify-between gap-3 flex-wrap border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 rounded-xl bg-nexus-teal/15 border border-nexus-teal/30 flex items-center justify-center text-nexus-teal shrink-0">
              <Layers size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-[14px] font-bold text-white truncate">หน่วยสินค้าหลายขนาดและตารางราคา</h3>
                {enabled ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold shrink-0">
                    <CheckCircle2 size={11} /> เปิดใช้แล้ว
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white/65 text-[11px] font-semibold shrink-0">
                    ยังไม่เปิดใช้หลายหน่วย
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/45 truncate">
                {enabled
                  ? `สต็อกนับเป็นหน่วยเล็กสุด "${baseUnit}" · ปรับราคา แก้อัตราบรรจุ หรือเพิ่มขั้นบรรจุภัณฑ์ใหม่ได้`
                  : `ตั้งหน่วยเล็กสุดและขั้นบรรจุภัณฑ์ แล้วดูตัวอย่างก่อนแปลงสต็อกเดิมจาก "${currentStockUnit}"`}
              </p>
            </div>
          </div>

          {canEdit && enabled && (
            <PillButton
              type="button"
              variant="save"
              className="h-9 px-4 text-[12px]"
              disabled={!isDirty || busy !== null || invalidTiers.length > 0 || hasInvalidNumbers}
              onClick={handleSaveEnabled}
              data-save-product-units
            >
              <Save size={14} /> {busy === "save" ? "กำลังบันทึก..." : "บันทึกตารางหน่วยและราคา"}
            </PillButton>
          )}
        </div>

        {/* ตัวแก้ไขตารางหน่วย (ใช้ทั้งสองสถานะ · ล็อกช่องทั้งหมดระหว่างดูตัวอย่าง/บันทึก) */}
        <ProductUnitsEditor
          draft={draft}
          onChange={handleDraftChange}
          baseUnitLocked={enabled}
          readOnly={formLocked}
          defaultMainUnit={defaultMainUnit}
          blankMainHint={blankMainHint}
          baseUnitSlot={
            !enabled ? (
              <div className="space-y-1.5 min-w-0">
                <label className="text-[11px] font-bold text-white/60 block truncate">
                  หน่วยที่ยอดคงเหลือตอนนี้นับอยู่
                </label>
                {!formLocked ? (
                  <ChoiceInput
                    value={stockUnit}
                    onChange={handleStockUnitChange}
                    options={stockUnitChoices}
                    placeholder={currentStockUnit}
                    inputClassName="h-9 text-[14px]"
                  />
                ) : (
                  <div className="h-9 px-4 rounded-full bg-white/[0.03] border border-white/10 flex items-center text-[14px] font-bold text-white/80 truncate">
                    {stockUnit}
                  </div>
                )}
                <p className="text-[11px] text-white/40 truncate" title={`ค่าเริ่มต้นจากหน่วยเดิมของสินค้า (${currentStockUnit})`}>
                  ค่าเริ่มต้นจากหน่วยเดิมของสินค้า ({currentStockUnit})
                </p>
              </div>
            ) : undefined
          }
        />

        {/* แจ้งเตือนก่อนบันทึกเมื่อแก้อัตราบรรจุของสินค้าที่มีสต็อก */}
        {repackStockNotice && (
          <div
            role="status"
            className="rounded-xl border border-warning/35 bg-warning/10 px-4 py-3 flex items-start gap-2.5 text-warning"
            data-repack-stock-notice
          >
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <p className="text-[12px] font-medium leading-relaxed break-words min-w-0 flex-1">{repackStockNotice}</p>
          </div>
        )}

        {/* ข้อผิดพลาดจากฝั่งเซิร์ฟเวอร์หรือการตรวจสอบ */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-danger/35 bg-danger/10 px-4 py-3 flex items-start gap-2.5 text-danger"
            data-units-error
          >
            <ShieldAlert size={16} className="shrink-0 mt-0.5" />
            <p className="text-[12px] font-medium leading-relaxed break-words min-w-0 flex-1">{errorMsg}</p>
          </div>
        )}

        {/* ส่วนแปลงหน่วยสต็อก (เฉพาะสินค้าที่ยังไม่เปิดใช้หลายหน่วย) */}
        {!enabled && (
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-bold text-white">แปลงหน่วยสต็อกเพื่อเปิดใช้หลายหน่วย</p>
                <p className="text-[11px] text-white/45">
                  ตรวจสอบผลกระทบต่อยอดคงเหลือ ล็อต ตำแหน่งคลัง และเอกสารที่ยังเปิดอยู่ก่อนยืนยัน (ใช้ขั้นตอนนี้แม้สต็อกนับเป็นหน่วยเล็กสุดอยู่แล้ว)
                </p>
              </div>
              {canEdit && (
                <PillButton
                  type="button"
                  variant="primary"
                  className="h-9 px-4 text-[12px]"
                  disabled={busy !== null || invalidTiers.length > 0 || hasInvalidNumbers || !cleanText(draft.baseUnit)}
                  onClick={handlePreviewConvert}
                  data-preview-unit-convert
                >
                  <Eye size={14} /> {busy === "preview" ? "กำลังตรวจสอบ..." : "ดูตัวอย่างก่อนแปลง"}
                </PillButton>
              )}
            </div>

            {/* ผลตัวอย่างก่อนแปลง */}
            {preview && (
              <div className="rounded-xl border border-white/15 bg-black/35 p-4 space-y-4" data-unit-convert-preview>
                <div className="flex items-center justify-between gap-3 flex-wrap border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span className="text-[12px] font-bold text-white">ผลการตรวจสอบก่อนแปลงหน่วย</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-nexus-teal/15 border border-nexus-teal/30 text-nexus-teal text-[11px] font-bold max-w-full">
                      <span className="truncate max-w-[140px]" title={preview.fromUnit}>1 {preview.fromUnit}</span>
                      <ArrowRight size={11} className="shrink-0" />
                      <span className="mono-numbers shrink-0">{fmtQty(preview.factor)}</span>
                      <span className="truncate max-w-[140px]" title={preview.toUnit}>{preview.toUnit}</span>
                    </span>
                  </div>
                  <span
                    className={cn(
                      "px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0",
                      preview.ok
                        ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-400"
                        : "bg-danger/15 border border-danger/30 text-danger"
                    )}
                  >
                    {preview.ok ? "พร้อมแปลงหน่วย" : "ต้องแก้ไขก่อนแปลง"}
                  </span>
                </div>

                {/* รายการที่ติดขัด (blockers) */}
                {preview.blockers.length > 0 && (
                  <div className="rounded-xl border border-danger/35 bg-danger/10 p-3.5 space-y-2" data-convert-blockers>
                    <div className="flex items-center gap-2 text-danger">
                      <ShieldAlert size={15} className="shrink-0" />
                      <p className="text-[12px] font-bold">
                        พบเงื่อนไขที่ยังไม่สามารถแปลงได้ ({preview.blockers.length} รายการ) — ปิดปุ่มยืนยันจนกว่าจะแก้ไข
                      </p>
                    </div>
                    <ul className="space-y-1.5 text-[12px] text-white/85 pl-5 list-disc">
                      {preview.blockers.map((b, i) => (
                        <li key={i} className="break-words">
                          <span className="font-bold text-danger mr-1.5">{b.doc}:</span>
                          <span>{b.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* ข้อควรตรวจ (warnings) */}
                {preview.warnings.length > 0 && (
                  <div className="rounded-xl border border-warning/35 bg-warning/10 p-3.5 space-y-2" data-convert-warnings>
                    <div className="flex items-center gap-2 text-warning">
                      <AlertTriangle size={15} className="shrink-0" />
                      <p className="text-[12px] font-bold">ข้อควรตรวจสอบ ({preview.warnings.length} รายการ)</p>
                    </div>
                    <ul className="space-y-1 text-[12px] text-white/85 pl-5 list-disc">
                      {preview.warnings.map((w, i) => (
                        <li key={i} className="break-words">
                          {w}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* ตารางเทียบก่อน / หลัง */}
                <div className="rounded-xl border border-white/10 bg-white/[0.02] overflow-hidden">
                  <table className="w-full table-fixed border-collapse">
                    <colgroup>
                      <col className="w-[30%]" />
                      <col className="w-[35%]" />
                      <col className="w-[35%]" />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold text-white/55">
                        <th className="px-3.5 py-2 text-left">รายการ</th>
                        <th className="px-3.5 py-2 text-right">ก่อนแปลง</th>
                        <th className="px-3.5 py-2 text-right text-nexus-teal">หลังแปลง</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-[12px]">
                      {beforeAfterRows.map((r) => (
                        <tr key={r.label}>
                          <td className="px-3.5 py-2 text-white/70 font-medium truncate">{r.label}</td>
                          <td className="px-3.5 py-2 text-right text-white/75 mono-numbers truncate" title={r.before}>
                            {r.before}
                          </td>
                          <td className="px-3.5 py-2 text-right text-white font-bold mono-numbers truncate" title={r.after}>
                            {r.after}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* สรุปล็อต ตำแหน่ง และเอกสารที่จะถูกปรับ */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[12px]">
                  <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-white/55 truncate">ล็อตสต็อกที่จะปรับ</span>
                    <span className="font-bold text-white mono-numbers shrink-0">{fmtQty(preview.lots)} ล็อต</span>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-white/55 truncate">ตำแหน่งคลังที่จะปรับ</span>
                    <span className="font-bold text-white mono-numbers shrink-0">{fmtQty(preview.locations)} ตำแหน่ง</span>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-white/55 truncate">เอกสารค้างที่จะปรับ</span>
                    <span className="font-bold text-white mono-numbers shrink-0">{fmtQty(preview.documents.length)} ใบ</span>
                  </div>
                </div>

                {preview.documents.length > 0 && (
                  <div className="rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 space-y-1.5">
                    <p className="text-[11px] font-bold text-white/55">เอกสารที่จะถูกปรับตัวแปลงหน่วย</p>
                    <div className="flex flex-wrap gap-1.5">
                      {preview.documents.map((docNo) => (
                        <span
                          key={docNo}
                          className="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-[11px] font-mono text-white/85"
                        >
                          {docNo}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* ตารางราคาที่เซิร์ฟเวอร์คำนวณให้ (สำคัญเมื่อผู้ใช้เว้นว่างต้นทุน/ราคาขายหลัก) */}
                {preview.units.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold text-white/55">ตารางหน่วยและราคาที่จะบันทึก</p>
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] overflow-hidden">
                      <table className="w-full table-fixed border-collapse">
                        <colgroup>
                          <col className="w-[34%]" />
                          <col className="w-[22%]" />
                          <col className="w-[22%]" />
                          <col className="w-[22%]" />
                        </colgroup>
                        <thead>
                          <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold text-white/55">
                            <th className="px-3.5 py-2 text-left truncate" title="หน่วย">หน่วย</th>
                            <th className="px-3.5 py-2 text-right truncate" title={`เท่ากับกี่${preview.toUnit}`}>เท่ากับกี่{preview.toUnit}</th>
                            <th className="px-3.5 py-2 text-right truncate" title="ต้นทุน (บาท)">ต้นทุน (บาท)</th>
                            <th className="px-3.5 py-2 text-right truncate" title="ราคาขาย (บาท)">ราคาขาย (บาท)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 text-[12px]">
                          {[...preview.units].reverse().map((u) => (
                            <tr key={u.unit}>
                              <td className="px-3.5 py-2 font-bold text-white truncate" title={u.unit}>
                                {u.unit}
                              </td>
                              <td className="px-3.5 py-2 text-right text-white/75 mono-numbers">{fmtQty(u.rateToBase)}</td>
                              <td className="px-3.5 py-2 text-right text-white/85 mono-numbers">{fmtMoney(u.cost)}</td>
                              <td className="px-3.5 py-2 text-right text-nexus-teal font-bold mono-numbers">{fmtMoney(u.price)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* ปุ่มยืนยันแปลงหน่วย */}
                {canEdit && (
                  <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10 flex-wrap">
                    <PillButton
                      type="button"
                      variant="glass"
                      className="h-9 px-4 text-[12px]"
                      onClick={() => {
                        setPreview(null);
                        setPreviewPayload(null);
                      }}
                    >
                      ปิดตัวอย่าง
                    </PillButton>
                    <PillButton
                      type="button"
                      variant="warning"
                      className="h-9 px-5 text-[12px]"
                      disabled={!preview.ok || busy !== null}
                      onClick={() => setConfirmOpen(true)}
                      data-open-apply-modal
                    >
                      ยืนยันแปลงหน่วยสต็อก
                    </PillButton>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </GlassCard>

      {/* หน้าต่างยืนยันการแปลงหน่วยสต็อก */}
      <Modal
        isOpen={confirmOpen && !!preview}
        onClose={() => {
          if (busy !== "apply") setConfirmOpen(false);
        }}
        title="ยืนยันการแปลงหน่วยสต็อก"
        maxWidth="max-w-2xl"
      >
        {preview && (
          <div className="p-6 space-y-5">
            <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 flex items-start gap-3">
              <AlertTriangle size={20} className="text-danger shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="text-[14px] font-bold text-danger">แปลงได้ครั้งเดียว ย้อนกลับไม่ได้</p>
                <p className="text-[12px] text-white/85 leading-relaxed break-words">
                  ระบบจะเปลี่ยนหน่วยสต็อกของสินค้านี้จาก{" "}
                  <span className="font-bold text-white">{preview.fromUnit}</span> เป็น{" "}
                  <span className="font-bold text-nexus-teal">{preview.toUnit}</span> (อัตรา 1 {preview.fromUnit} ={" "}
                  {fmtQty(preview.factor)} {preview.toUnit}) พร้อมปรับล็อตสต็อก ตำแหน่งคลัง และเอกสารค้างทั้งหมดตามตารางด้านล่าง
                  หลังแปลงแล้วจะไม่สามารถเปลี่ยนหน่วยเล็กสุดหรือย้อนกลับได้อีก
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/30 overflow-hidden">
              <table className="w-full table-fixed border-collapse">
                <colgroup>
                  <col className="w-[30%]" />
                  <col className="w-[35%]" />
                  <col className="w-[35%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold text-white/55">
                    <th className="px-3.5 py-2.5 text-left">รายการ</th>
                    <th className="px-3.5 py-2.5 text-right">ก่อนแปลง</th>
                    <th className="px-3.5 py-2.5 text-right text-nexus-teal">หลังแปลง</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-[12px]">
                  {beforeAfterRows.map((r) => (
                    <tr key={r.label}>
                      <td className="px-3.5 py-2.5 text-white/70 font-medium truncate">{r.label}</td>
                      <td className="px-3.5 py-2.5 text-right text-white/75 mono-numbers truncate" title={r.before}>
                        {r.before}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-white font-bold mono-numbers truncate" title={r.after}>
                        {r.after}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap gap-3 text-[12px] text-white/70">
              <span>
                ล็อตที่ปรับ: <strong className="text-white mono-numbers">{fmtQty(preview.lots)}</strong>
              </span>
              <span>·</span>
              <span>
                ตำแหน่งคลัง: <strong className="text-white mono-numbers">{fmtQty(preview.locations)}</strong>
              </span>
              <span>·</span>
              <span>
                เอกสารที่ปรับ: <strong className="text-white mono-numbers">{fmtQty(preview.documents.length)}</strong>
              </span>
            </div>

            {preview.warnings.length > 0 && (
              <div className="rounded-xl border border-warning/35 bg-warning/10 p-3.5 space-y-1.5">
                <p className="text-[12px] font-bold text-warning">ข้อควรตรวจสอบ</p>
                <ul className="space-y-1 text-[12px] text-white/85 pl-5 list-disc">
                  {preview.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10">
              <PillButton
                type="button"
                variant="glass"
                className="h-9 px-5 text-[12px]"
                disabled={busy === "apply"}
                onClick={() => setConfirmOpen(false)}
              >
                ยกเลิก
              </PillButton>
              <PillButton
                type="button"
                variant="danger"
                className="h-9 px-5 text-[12px]"
                disabled={busy === "apply"}
                onClick={handleApplyConvert}
                data-confirm-apply-convert
              >
                {busy === "apply" ? "กำลังแปลงหน่วย..." : "ยืนยันแปลงหน่วยสต็อก"}
              </PillButton>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
