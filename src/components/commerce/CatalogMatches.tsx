"use client";

import React, { useEffect, useState } from "react";
import { BookOpen, Loader2 } from "lucide-react";
import { cn } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";

const money = (v: number) => Number(v || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * ผลค้นจากแคตตาล็อกราคาผู้ขาย (ใต้รายการสินค้าในระบบ) — คลิก = สร้างเป็นสินค้า (หรือใช้สินค้าที่ผูกไว้แล้ว) แล้วลงบรรทัด
 * ค้นเมื่อพิมพ์ ≥ 3 ตัวอักษร · ไม่ค้นซ้ำกับสินค้าที่มีในระบบแล้ว (ผลที่มีแล้วแสดงป้าย "มีในระบบ")
 */
export function CatalogMatches({ q, onPick }: { q: string; onPick: (product: any) => void }) {
  const { companyId } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const term = q.trim();

  useEffect(() => {
    setError("");
    if (!companyId || term.replace(/\s/g, "").length < 3) { setItems([]); return; }
    let off = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await apiFetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "search", q: term }) });
        const d = await r.json().catch(() => ({}));
        if (!off) setItems(d.success ? d.items : []);
      } finally { if (!off) setLoading(false); }
    }, 400);
    return () => { off = true; clearTimeout(t); };
  }, [companyId, term]);

  const pick = async (x: any) => {
    setBusy(x.code); setError("");
    try {
      const r = await apiFetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "adopt", key: x.key, code: x.code }) });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.error || "เพิ่มสินค้าไม่สำเร็จ");
      onPick(d.product);
    } catch (e: any) { setError(e.message); } finally { setBusy(""); }
  };

  if (term.replace(/\s/g, "").length < 3 || (!loading && !items.length && !error)) return null;
  return (
    <div className="border-t border-white/10" data-catalog-matches>
      <div className="sticky top-0 z-10 px-3 py-2 bg-surface-2/95 backdrop-blur-md border-b border-white/10 text-[12px] font-bold text-amber-300/90 flex items-center gap-1.5">
        <BookOpen size={12} className="shrink-0" />
        <span className="flex-1 min-w-0 truncate">จากแคตตาล็อกผู้ขาย — คลิกเพื่อเพิ่มเป็นสินค้า</span>
        {loading ? (
          <Loader2 size={12} className="animate-spin shrink-0" />
        ) : (
          <span className="text-[12px] text-white/60 font-mono shrink-0">{items.length} รายการ</span>
        )}
      </div>
      {error && <p className="px-3 py-2 text-[12px] text-danger font-bold">{error}</p>}
      <div className="max-h-[220px] overflow-y-auto custom-scrollbar divide-y divide-white/10">
        {items.map((x) => {
          const codeText = x.model || x.code || "";
          const specText = String(x.spec || x.category || "").replace(/\s+/g, " ").trim();
          return (
            <div
              key={`${x.key}:${x.code}`}
              role="button"
              tabIndex={0}
              onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); if (!busy) pick(x); }}
              onKeyDown={(e) => { if (e.key === "Enter" && !busy) pick(x); }}
              className={cn(
                "w-full text-left px-3 py-2 text-[12px] hover:bg-amber-400/10 focus:bg-amber-400/10 focus:outline-none flex flex-col gap-1 transition-colors cursor-pointer group/item",
                busy === x.code && "opacity-60"
              )}
            >
              {/* บรรทัด 1: ชื่อสินค้า (ตัวหนา ตัดบรรทัดได้) + ราคาชิดขวาคอลัมน์กว้างคงที่ */}
              <div className="flex items-start justify-between gap-3 w-full min-w-0">
                <span
                  className="flex-1 min-w-0 font-bold text-white group-hover/item:text-amber-300 break-words leading-snug"
                  title={x.spec ? `${x.name}\n${x.spec}` : x.name}
                >
                  {x.name}
                </span>
                <span className="w-[108px] shrink-0 text-right font-mono text-[12px] font-bold text-white/90 whitespace-nowrap flex items-center justify-end gap-1">
                  {busy === x.code && <Loader2 size={12} className="animate-spin text-amber-300 shrink-0" />}
                  {money(x.price)}
                </span>
              </div>
              {/* บรรทัด 2: รหัส/รุ่น (mono) + ป้ายแคตตาล็อก/สถานะ + สเปกย่อ 1 บรรทัด + ทุน */}
              <div className="flex items-center gap-2 w-full min-w-0 text-[11px]">
                <span className="font-mono text-amber-300 font-bold shrink-0 max-w-[180px] truncate" title={codeText || undefined}>
                  {codeText || "-"}
                </span>
                {x.catalog && (
                  <span className="text-[11px] font-medium border px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 leading-tight text-amber-300/90 bg-amber-400/10 border-amber-400/25">
                    {x.catalog}
                  </span>
                )}
                {x.productId && (
                  <span className="text-[11px] font-medium border px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 leading-tight text-nexus-teal bg-nexus-teal/10 border-nexus-teal/30">
                    มีในระบบแล้ว
                  </span>
                )}
                {specText && specText !== x.name && (
                  <span className="flex-1 min-w-0 text-[11px] font-normal text-white/55 line-clamp-1 leading-snug" title={specText}>
                    {specText}
                  </span>
                )}
                {x.cost !== undefined && (
                  <span className="w-[108px] shrink-0 text-right font-mono text-[11px] text-white/50 whitespace-nowrap ml-auto">
                    ทุน {money(x.cost)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
