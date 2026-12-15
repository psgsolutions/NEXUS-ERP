"use client";

import React, { useEffect, useState } from "react";
import { Calculator, Check, Loader2 } from "lucide-react";
import { PillButton, cn } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";
import type { BaseSuggestion, PriceBaseKey } from "@/lib/price-bases";

const money = (v: number | null | undefined) => (v === null || v === undefined ? "-" : Number(v).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/**
 * ราคาแนะนำทุกฐานของบรรทัดขาย (คลิกเพื่อใช้) — คิดจาก Lot ที่จะถูกตัดแบบเข้าก่อนออกก่อนตามจำนวนที่ขาย
 * ใช้แล้วบันทึกฐานที่ใช้ไว้ในบรรทัด (priceBase) · ต้นทุนของบรรทัดเปลี่ยนเป็นต้นทุนจริงของ Lot ที่หยิบ (ผู้เห็นต้นทุน)
 * ราคาที่ผู้ขายพิมพ์เองไม่ถูกเขียนทับ จนกว่าจะคลิกฐานใหม่
 */
export function PriceBasePanel({ productId, qty, unit, customerId, currentPrice, currentBase, isApplied, disabled, onApply }: {
  productId: string; qty: number; unit?: string; customerId?: string; currentPrice: number; currentBase?: string; disabled?: boolean;
  /** ราคาแนะนำนี้คือราคาที่อยู่ในบรรทัดหรือไม่ (รู้โหมด VAT ของใบ) */
  isApplied: (basePrice: number) => boolean;
  onApply: (v: { price: number; priceBase: PriceBaseKey; cost?: number }) => void;
}) {
  const { companyId } = useAuth();
  const [fetched, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!companyId || !productId) return;
    let off = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await apiFetch("/api/pricing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "bases", productId, qty: Math.max(1, Number(qty) || 1), unit: unit || "", customerId: customerId || "" }) });
        const d = await r.json().catch(() => ({}));
        if (!off) setData(d.success ? { ...d, _for: `${productId}|${unit || ""}` } : null);
      } finally { if (!off) setLoading(false); }
    }, 350);
    return () => { off = true; clearTimeout(t); };
  }, [companyId, productId, qty, unit, customerId]);

  if (!productId) return null;
  // เปลี่ยนหน่วย/สินค้าแล้วผลใหม่ยังไม่มา: ห้ามให้กดราคาของหน่วยเดิม
  const data = fetched && fetched._for === `${productId}|${unit || ""}` ? fetched : null;
  if (loading && !data) return <p className="text-[11px] text-white/50 flex items-center gap-1.5"><Loader2 size={11} className="animate-spin shrink-0" /> กำลังคำนวณราคาแนะนำ…</p>;
  if (!data) return null;
  const list: BaseSuggestion[] = data.suggestions || [];
  const seeCost = data.unitCost !== undefined;
  const below = seeCost && data.unitCost !== null && currentPrice > 0 && currentPrice < data.unitCost;
  const unitSuffix = data.unit ? `/${data.unit}` : "";
  return (
    <div className="space-y-1.5 pt-2 border-t border-white/5 min-w-0" data-price-bases>
      <div className="space-y-0.5 text-[12px] text-white/70 min-w-0">
        <div className="flex items-start gap-1.5 min-w-0">
          <Calculator size={12} className="text-nexus-teal shrink-0 mt-0.5" />
          <span className="min-w-0 leading-snug break-words">ราคาแนะนำ · markup {data.markupPct}% ({data.markupSource})</span>
        </div>
        {seeCost && data.unitCost !== null && (
          <p className="font-mono text-[11px] text-white/55 pl-[18px] leading-snug break-words">
            ทุนจริง {money(data.unitCost)}{unitSuffix}
          </p>
        )}
      </div>
      {below && <p className="text-[11px] font-bold text-danger leading-snug break-words">ราคาขายต่ำกว่าต้นทุนจริงของ Lot ที่จะถูกตัด</p>}
      {data.shortQty > 0 && <p className="text-[11px] text-warning leading-snug break-words">สต็อกไม่พอ {data.shortQty} {data.baseUnit} — ส่วนที่ขาดคิดจากราคาซื้อล่าสุด/ต้นทุนเฉลี่ย</p>}
      <div className="grid grid-cols-1 gap-1 min-w-0">
        {list.filter((s) => s.available).map((s) => {
          const on = currentBase === s.key && s.price !== null && isApplied(s.price);
          const labelText = `${s.label}${s.key === "lastSold" && data.lastSoldDoc ? ` (${data.lastSoldDoc})` : ""}`;
          return (
            <PillButton key={s.key} variant="ghost" disabled={disabled || s.price === null} title={[labelText, s.hint].filter(Boolean).join(" — ")}
              onClick={() => onApply({ price: s.price!, priceBase: s.key, ...(seeCost && data.unitCost !== null ? { cost: data.unitCost } : {}) })}
              className={cn("h-12 w-full flex-col items-stretch justify-center gap-0.5 px-2.5 py-1 rounded-lg normal-case tracking-normal font-normal text-[12px] overflow-hidden", on ? "bg-nexus-teal/15 text-nexus-teal" : "bg-white/[0.03] text-white/80")}>
              <span className="flex items-center gap-1 min-w-0 w-full leading-tight">
                {on && <Check size={11} className="shrink-0" />}
                <span className="truncate min-w-0 flex-1 text-left">{labelText}</span>
              </span>
              <span className="flex items-center justify-between gap-2 w-full leading-tight">
                <span className="font-mono font-bold text-[12px] whitespace-nowrap">{money(s.price)}{unitSuffix}</span>
                {s.gpPct !== null && <span className={cn("font-mono text-[11px] shrink-0 whitespace-nowrap text-right", s.gpPct < 0 ? "text-danger" : s.gpPct < 10 ? "text-warning" : "text-white/55")}>GP {s.gpPct}%</span>}
              </span>
            </PillButton>
          );
        })}
      </div>
    </div>
  );
}
