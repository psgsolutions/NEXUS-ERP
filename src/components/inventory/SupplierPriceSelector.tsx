"use client";

import React, { useState, useEffect, useRef } from "react";
import { FloatingLayer } from "@/components/ui/FloatingLayer";
import { Truck, ChevronDown, Check, Tag } from "lucide-react";
import { PillButton, cn } from "@/components/ui/Base";
import { apiFetch } from "@/lib/api-client";
import type { SupplierPriceRecord } from "@/lib/supplier-price-history";
import { useAuth } from "@/context/AuthContext";

interface SupplierPriceSelectorProps {
  productId: string;
  /** หน่วยของบรรทัด: ราคาที่ได้เป็นราคาต่อหน่วยนี้ */
  unit?: string;
  /** สกุลเงินและโหมด VAT ของเอกสารซื้อ · ไม่ส่ง = บาท ก่อน VAT */
  exchangeRate?: number;
  vatInclusive?: boolean;
  onSelectPrice: (price: number, supplierName?: string, supplierId?: string) => void;
  className?: string;
  /** แสดงข้อความเมื่อยังไม่มีประวัติราคา (ใช้ในแผงรายละเอียด) */
  emptyText?: string;
}

export function SupplierPriceSelector({
  productId,
  unit,
  exchangeRate,
  vatInclusive,
  onSelectPrice,
  className,
  emptyText
}: SupplierPriceSelectorProps) {
  const { companyId } = useAuth();
  const currentCompanyId = companyId || "";

  const [history, setHistory] = useState<SupplierPriceRecord[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const floatingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchorRef.current?.contains(t) && !floatingRef.current?.contains(t)) setIsOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [isOpen]);

  // อ่านเฉพาะตอนเปิดดู (ประหยัดโควตาฐานข้อมูล) · server แปลงราคาเป็นหน่วย สกุลเงิน และโหมด VAT ของบรรทัด
  useEffect(() => {
    if (!isOpen || !productId || !currentCompanyId) return;
    let isMounted = true;
    setHistory([]);
    setFailed(false);
    setLoading(true);
    apiFetch("/api/pricing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId: currentCompanyId, action: "supplierPrices", productId, unit: unit || "", exchangeRate, vatInclusive: !!vatInclusive }) })
      .then((res) => res.json())
      .then((d) => {
        if (!isMounted) return;
        if (d.success) setHistory(d.records || []);
        else setFailed(true);
      })
      .catch(() => { if (isMounted) setFailed(true); })
      .finally(() => { if (isMounted) setLoading(false); });
    return () => { isMounted = false; };
  }, [isOpen, productId, unit, exchangeRate, vatInclusive, currentCompanyId]);

  if (!productId) return null;

  return (
    <div ref={anchorRef} className={cn("relative inline-block", className)}>
      <PillButton
        variant="glass"
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="h-8 px-3 rounded-full text-[12px] text-nexus-teal border border-nexus-teal/30 hover:bg-nexus-teal/20 transition-all flex items-center gap-1.5"
        title="เปรียบเทียบราคาซัพพลายเออร์ย้อนหลัง"
      >
        <Truck size={13} className="text-nexus-teal" />
        <span>ราคาเปรียบเทียบ</span>
        <ChevronDown size={12} className={cn("transition-transform duration-200", isOpen && "rotate-180")} />
      </PillButton>

      <FloatingLayer ref={floatingRef} anchorRef={anchorRef} open={isOpen} matchWidth={false} minWidth={340} maxHeight={360} className="w-[340px] max-w-[calc(100vw-16px)] bg-neutral-900/95 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2 px-1">
            <span className="text-[12px] font-bold text-white flex items-center gap-1.5 min-w-0">
              <Tag size={13} className="text-nexus-teal shrink-0" />
              <span className="truncate">เปรียบเทียบราคาซัพพลายเออร์ล่าสุด</span>
            </span>
            <span className="text-[11px] text-white/40 font-mono shrink-0 whitespace-nowrap">สูงสุด 3 ราย</span>
          </div>

          <div className="space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar">
            {history.length === 0 && (
              <p className={cn("text-[12px] leading-snug px-1 py-2", failed ? "text-danger" : "text-white/50")}>
                {loading ? "กำลังโหลดราคา..." : failed ? "โหลดราคาไม่สำเร็จ ปิดแล้วเปิดใหม่อีกครั้ง" : emptyText || "ยังไม่มีประวัติราคา"}
              </p>
            )}
            {history.map((rec, idx) => {
              const refText = [rec.docNo, rec.date ? `(${rec.date})` : ""].filter(Boolean).join(" ");
              return (
                <div
                  key={idx}
                  onClick={() => {
                    onSelectPrice(rec.price, rec.supplierName, rec.supplierId);
                    setIsOpen(false);
                  }}
                  className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white/[0.03] hover:bg-nexus-teal/10 border border-white/5 hover:border-nexus-teal/30 cursor-pointer transition-all group"
                >
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p
                      className="text-[12px] font-bold text-white group-hover:text-nexus-teal truncate"
                      title={rec.supplierName}
                    >
                      {rec.supplierName}
                    </p>
                    {refText && (
                      <p className="text-[11px] text-white/40 font-mono truncate" title={refText}>
                        {refText}
                      </p>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[14px] font-black font-mono text-nexus-teal whitespace-nowrap">
                      {exchangeRate && exchangeRate !== 1 ? "" : "฿"}{rec.price.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      {rec.unit && <span className="text-[11px] font-bold text-white/50">/{rec.unit}</span>}
                    </span>
                    <p className="text-[11px] text-white/50 group-hover:text-nexus-teal font-bold flex items-center justify-end gap-0.5 whitespace-nowrap">
                      <Check size={10} className="shrink-0" /> เลือกราคานี้
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
      </FloatingLayer>
    </div>
  );
}
