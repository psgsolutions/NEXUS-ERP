"use client";

import React from "react";
import Link from "next/link";
import { Star, Truck } from "lucide-react";
import { GlassCard } from "@/components/ui/Base";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useSuppliers } from "@/hooks/useCustomers";
import { formatAmount } from "@/lib/company-settings";
import { priceToMain, productMainUnit } from "@/lib/main-unit-price";
import { unitsEnabled } from "@/lib/product-units";

/** ผู้ขายของสินค้า (supplierConfig ของบริษัท) — เพิ่ม/แก้ที่หน้าผู้ขาย › สินค้าที่ขาย */
export function ProductSuppliersBox({ config, product, unit }: { config?: any[]; product?: any; unit?: string }) {
  const settings = useCompanySettings();
  const { data: suppliers } = useSuppliers<any>({ includeGroupOnly: true });
  const list = (Array.isArray(config) ? config : []).filter((c) => c?.supplierId);
  const isMulti = product ? unitsEnabled(product) : false;
  const main = product ? productMainUnit(product) : null;
  const unitClean = String(isMulti && main ? main.unit : (unit || "")).trim();
  const toDisplay = (v: unknown) => (main ? priceToMain(v, main) : Number(v) || 0);
  const nameOf = (id: string) => {
    const s = suppliers.find((x: any) => x.id === id);
    return s ? String(s.name || s.supplierName || id) : id;
  };
  const fmtCost = (n: number) => {
    const hasSubSatang = Math.abs(Math.round(n * 100) - n * 100) > 1e-6;
    return hasSubSatang
      ? n.toLocaleString(settings.locale, { minimumFractionDigits: 2, maximumFractionDigits: 6 })
      : formatAmount(n, settings.locale);
  };
  return (
    <GlassCard className="p-4 border-white/5 space-y-3">
      <div className="flex items-center gap-2">
        <Truck size={14} className="text-nexus-teal" />
        <h4 className="text-[12px] font-bold text-white/80 uppercase tracking-widest">ผู้ขายสินค้านี้ ({list.length})</h4>
      </div>
      {list.length ? (
        <div className="space-y-1.5">
          {list.map((c) => {
            const listDisplay = Number(c.listPrice) > 0 ? toDisplay(c.listPrice) : 0;
            const quotedDisplay = Number(c.quotedCost) > 0 ? toDisplay(c.quotedCost) : 0;
            const latestDisplay = toDisplay(c.latestCost || 0);
            return (
              <Link key={c.supplierId} href={`/procurement/suppliers/${encodeURIComponent(c.supplierId)}`} className="flex items-center gap-2 text-[12px] rounded-lg px-2 py-1.5 hover:bg-white/5 min-w-0">
                {c.isPrimary ? <Star size={12} className="text-amber-300 shrink-0" /> : <span className="w-3 shrink-0" />}
                <span className="truncate flex-1 min-w-0 text-white/85">{nameOf(c.supplierId)}</span>
                {/* ต้นทุนล่าสุด (รับจริง/ราคาเสนอ) · ราคา List ของผู้ขายแสดงแยก (ไม่ใช่ต้นทุน) */}
                {listDisplay > 0 && <span className="font-mono text-[11px] text-white/40 shrink-0" title={`ราคา List${c.listPriceAt ? ` ณ ${c.listPriceAt}` : ""}${c.listPriceRef ? ` · ${c.listPriceRef}` : ""}`}>List {fmtCost(listDisplay)}</span>}
                <span className="font-mono text-white/60 shrink-0 inline-flex items-baseline gap-1" title={quotedDisplay > 0 ? `ราคาเสนอ ${fmtCost(quotedDisplay)}${unitClean ? ` บาท/${unitClean}` : ""}${c.quotedAt ? ` ณ ${c.quotedAt}` : ""}${c.quoteRef ? ` · ${c.quoteRef}` : ""}` : "ต้นทุนล่าสุด"}>
                  <span>{fmtCost(latestDisplay)}</span>
                  {unitClean && (
                    <span className="font-sans text-[11px] text-white/45 truncate max-w-[90px]" title={`บาท/${unitClean}`}>
                      บาท/{unitClean}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
        </div>
      ) : (
        <p className="text-[12px] text-white/50">ยังไม่ได้ระบุผู้ขาย — เชื่อมได้ที่หน้าผู้ขาย › สินค้าที่ขาย</p>
      )}
    </GlassCard>
  );
}
