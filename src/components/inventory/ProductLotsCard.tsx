"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Layers, Loader2, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { GlassCard, PillButton, PillInput, PillTabs, cn } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";
import { can } from "@/lib/permissions";
import { lotAgeDays } from "@/lib/stock-lots";
import { lotPieces, offcutsError } from "@/lib/stock-pieces";
import { startOfDayMs } from "@/lib/datetime";

const money = (n: number) => Number(n || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtQty = (n: number) => Number(n || 0).toLocaleString("th-TH", { maximumFractionDigits: 4 });
const day = (d: string) => (d ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? startOfDayMs(d) : d).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" }) : "-");
const DECIMAL_RE = /^\d+(\.\d+)?$/;

/**
 * Lot ของสินค้า (หน้ารายสินค้า): สรุปรับ/จ่าย · Lot ที่ยังมีของ (เรียงเข้าก่อนออกก่อน) / ทั้งหมด
 * - สินค้าสาย/แยกเศษทีละชิ้น (มี packSize): แสดงจำนวนขดเต็ม + เศษแต่ละชิ้น และให้ผู้มีสิทธิ์แก้เศษให้ตรงของจริงได้
 * - คลิก Lot = ติดตามไปข้างหน้า: ตัดออกให้เอกสาร/ลูกค้าใดไปกี่ชิ้น (ใช้ตอนผู้ขายเรียกคืนหรือเคลม)
 */
export function ProductLotsCard({
  companyId,
  productId,
  unit,
  mainUnit,
}: {
  companyId: string;
  productId: string;
  unit?: string;
  mainUnit?: string;
}) {
  const { roles } = useAuth();
  const canEdit = can(roles, "inventory:edit");
  const packLabel = mainUnit || "ขด";

  const [tab, setTab] = useState("open");
  const [lots, setLots] = useState<any[] | null>(null);
  const [sum, setSum] = useState<any>(null);
  const [openLot, setOpenLot] = useState("");
  const [trace, setTrace] = useState<Record<string, any[]>>({});

  // สถานะแก้เศษของ Lot
  const [editingLotNo, setEditingLotNo] = useState("");
  const [offcutInputs, setOffcutInputs] = useState<string[]>([]);
  const [savingOffcuts, setSavingOffcuts] = useState(false);
  const [apiError, setApiError] = useState("");

  const call = (body: any) =>
    apiFetch("/api/inventory/lots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ companyId, ...body }),
    }).then((r) => r.json());

  useEffect(() => {
    if (!companyId || !productId) return;
    let off = false;
    setLots(null);
    setEditingLotNo("");
    setApiError("");
    Promise.all([call({ action: tab === "open" ? "open" : "product", productId }), call({ action: "summary", productId })])
      .then(([a, b]) => { if (off) return; setLots(a.success ? a.lots || [] : []); if (b.success) setSum(b.summary); })
      .catch(() => { if (!off) setLots([]); });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, productId, tab]);

  const toggle = async (lotNo: string) => {
    setOpenLot((x) => (x === lotNo ? "" : lotNo));
    if (trace[lotNo]) return;
    const d = await call({ action: "trace", lotNo }).catch(() => ({}));
    setTrace((t) => ({ ...t, [lotNo]: d.success ? d.issues || [] : [] }));
  };

  const startEditOffcuts = (l: any) => {
    const lp = lotPieces(l.qtyRemaining, Number(l.packSize), l.offcuts);
    setEditingLotNo(l.lotNo);
    setOffcutInputs(lp.offcuts.map((x) => String(x)));
    setApiError("");
  };

  const cancelEditOffcuts = () => {
    setEditingLotNo("");
    setOffcutInputs([]);
    setApiError("");
  };

  const validateInputs = (l: any): { nums: number[]; error: string } => {
    const nums: number[] = [];
    for (const raw of offcutInputs) {
      const s = raw.trim().replace(/,/g, "");
      if (!s || !DECIMAL_RE.test(s)) {
        return { nums: [], error: "กรุณากรอกความยาวเศษเป็นตัวเลขที่มากกว่า 0" };
      }
      nums.push(Number(s));
    }
    const err = offcutsError(Number(l.qtyRemaining), Number(l.packSize), nums);
    return { nums, error: err };
  };

  const saveOffcuts = async (l: any) => {
    const { nums, error } = validateInputs(l);
    if (error) {
      setApiError(error);
      return;
    }
    setSavingOffcuts(true);
    setApiError("");
    try {
      const res = await apiFetch("/api/inventory/lots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          action: "setOffcuts",
          lotNo: l.lotNo,
          offcuts: nums,
          expectRemaining: l.qtyRemaining,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) {
        setApiError(String(d.error || "บันทึกไม่สำเร็จ"));
        return;
      }
      if (d.lot) {
        setLots((prev) => (prev ? prev.map((item) => (item.lotNo === l.lotNo ? d.lot : item)) : prev));
      }
      cancelEditOffcuts();
    } catch (e: any) {
      setApiError(String(e?.message || "บันทึกไม่สำเร็จ"));
    } finally {
      setSavingOffcuts(false);
    }
  };

  const seeCost = sum && sum.inValue !== undefined;
  const kpis: [string, string][] = sum ? [
    ["Lot ที่มีของ", `${sum.openLots}`],
    ["Lot เก่าสุด", sum.oldestLotDate ? `${lotAgeDays(sum.oldestLotDate)} วัน` : "-"],
    ["รับเข้ารวม", `${sum.inQty.toLocaleString("th-TH")} ${unit || ""}`],
    ["จ่ายออกรวม", `${sum.outQty.toLocaleString("th-TH")} ${unit || ""}`],
    ...(seeCost ? [["มูลค่ารับเข้า", money(sum.inValue)], ["ต้นทุนจ่ายออก", money(sum.outCost)]] as [string, string][] : []),
  ] : [];

  return (
    <div data-product-lots>
      <GlassCard className="p-4 border-white/5 space-y-3">
        <div className="flex items-center gap-2">
          <Layers size={14} className="text-nexus-teal" />
          <h4 className="text-[12px] font-bold text-white/80 uppercase tracking-widest flex-1">Lot สินค้า</h4>
          <Link href={`/inventory/stock-card?product=${encodeURIComponent(productId)}`} className="text-[11px] text-nexus-teal hover:underline">บัตรคุมสินค้า</Link>
        </div>
        {kpis.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            {kpis.map(([k, v]) => (
              <div key={k} className="rounded-lg bg-white/[0.03] px-2 py-1.5">
                <p className="text-[11px] text-white/45">{k}</p>
                <p className="text-[12px] font-bold text-white font-mono">{v}</p>
              </div>
            ))}
          </div>
        )}
        <PillTabs tabs={[{ id: "open", label: "ที่มีของ" }, { id: "all", label: "ทั้งหมด" }]} activeTab={tab} onTabChange={setTab} />
        {lots === null ? <p className="text-[12px] text-white/50 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> กำลังโหลด…</p>
          : !lots.length ? <p className="text-[12px] text-white/50">{tab === "open" ? "ไม่มี Lot ที่ยังมีของ" : "ยังไม่มีการรับเข้า"}</p> : (
          <div className="space-y-1.5">
            {lots.map((l) => {
              const hasPieces = Number(l.packSize) > 0 && Number(l.qtyRemaining) > 0;
              const lp = hasPieces ? lotPieces(l.qtyRemaining, Number(l.packSize), l.offcuts) : null;
              const lotUnit = l.unit || unit || "ม.";
              const isEditing = editingLotNo === l.lotNo;
              const validation = isEditing ? validateInputs(l) : null;
              const preview = isEditing && validation && !validation.error
                ? lotPieces(l.qtyRemaining, Number(l.packSize), validation.nums)
                : null;

              return (
                <div key={l.lotNo} className="rounded-lg bg-white/[0.03]">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggle(l.lotNo)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(l.lotNo); } }}
                    className="w-full text-left px-2 py-1.5 space-y-0.5 cursor-pointer rounded-lg hover:bg-white/5"
                  >
                    <div className="flex items-center gap-1.5 text-[12px]">
                      {openLot === l.lotNo ? <ChevronDown size={12} className="text-white/50 shrink-0" /> : <ChevronRight size={12} className="text-white/50 shrink-0" />}
                      <span className="font-mono text-white/90 flex-1 truncate">{l.lotNo}</span>
                      <span className={cn("font-mono shrink-0", l.qtyRemaining > 0 ? "text-nexus-teal" : "text-white/40")}>{l.qtyRemaining}/{l.qtyReceived}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-white/50 pl-[18px]">
                      <span className="truncate flex-1">{day(l.receivedDate)} · {[l.supplierName, l.source === "OPENING" ? "ยอดยกมา" : l.grNo].filter(Boolean).join(" · ")}</span>
                      {l.unitCost !== undefined && <span className="font-mono shrink-0">{money(l.unitCost)}</span>}
                    </div>
                    {lp && (
                      <div className="pl-[18px] text-[11px] text-nexus-teal/90 break-words leading-relaxed" data-lot-offcuts-summary={l.lotNo}>
                        {lp.full > 0
                          ? `${lp.full.toLocaleString("th-TH")} ${packLabel}เต็ม (${fmtQty(lp.packSize)} ${lotUnit})`
                          : `0 ${packLabel}เต็ม`}
                        {lp.offcuts.length > 0
                          ? ` + เศษ ${lp.offcuts.map(fmtQty).join(", ")} ${lotUnit}`
                          : " (ไม่มีเศษ)"}
                      </div>
                    )}
                  </div>

                  {canEdit && hasPieces && !isEditing && (
                    <div className="px-2 pb-1.5 pl-[26px]">
                      <PillButton
                        type="button"
                        variant="ghost"
                        className="h-8 px-2.5 text-[11px] text-nexus-teal normal-case tracking-normal"
                        onClick={() => startEditOffcuts(l)}
                        data-edit-offcuts={l.lotNo}
                      >
                        <Pencil size={11} /> แก้เศษให้ตรงของจริง
                      </PillButton>
                    </div>
                  )}

                  {canEdit && hasPieces && isEditing && lp && (
                    <div className="mx-2 mb-2 rounded-xl border border-white/10 bg-black/30 p-2.5 space-y-2" data-offcuts-editor={l.lotNo}>
                      <div className="space-y-0.5">
                        <p className="text-[12px] font-bold text-white">แก้เศษให้ตรงของจริง</p>
                        <p className="text-[11px] text-white/55 break-words">
                          ยอดคงเหลือในระบบ {fmtQty(l.qtyRemaining)} {lotUnit} · 1 {packLabel} = {fmtQty(lp.packSize)} {lotUnit}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        {offcutInputs.length === 0 ? (
                          <p className="text-[11px] text-white/45">ไม่มีเศษ (คงเหลือเป็น{packLabel}เต็มทั้งหมด)</p>
                        ) : (
                          offcutInputs.map((val, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <PillInput
                                type="text"
                                inputMode="decimal"
                                value={val}
                                disabled={savingOffcuts}
                                onChange={(e) => {
                                  const next = e.target.value;
                                  setOffcutInputs((prev) => prev.map((x, k) => (k === idx ? next : x)));
                                  setApiError("");
                                }}
                                placeholder="ความยาวเศษ"
                                aria-label={`ความยาวเศษชิ้นที่ ${idx + 1}`}
                                className="h-8 flex-1 min-w-0 text-right font-mono text-[12px]"
                              />
                              <span className="text-[11px] text-white/55 shrink-0">{lotUnit}</span>
                              <PillButton
                                type="button"
                                variant="ghost"
                                disabled={savingOffcuts}
                                onClick={() => {
                                  setOffcutInputs((prev) => prev.filter((_, k) => k !== idx));
                                  setApiError("");
                                }}
                                className="h-8 w-8 p-0 text-danger/80 shrink-0"
                                aria-label={`ลบเศษชิ้นที่ ${idx + 1}`}
                              >
                                <Trash2 size={12} />
                              </PillButton>
                            </div>
                          ))
                        )}
                      </div>

                      <div>
                        <PillButton
                          type="button"
                          variant="glass"
                          disabled={savingOffcuts}
                          onClick={() => {
                            setOffcutInputs((prev) => [...prev, ""]);
                            setApiError("");
                          }}
                          className="h-8 px-2.5 text-[11px] normal-case tracking-normal"
                          data-add-offcut-row
                        >
                          <Plus size={12} /> เพิ่มเศษ
                        </PillButton>
                      </div>

                      {validation?.error ? (
                        <p className="text-[11px] font-semibold text-danger break-words" role="alert" data-offcuts-validation-error>
                          {validation.error}
                        </p>
                      ) : preview ? (
                        <p className="text-[11px] text-emerald-300 break-words">
                          ตรงยอดคงเหลือ: {preview.full.toLocaleString("th-TH")} {packLabel}เต็ม
                          {preview.offcuts.length > 0 ? ` + เศษ ${preview.offcuts.map(fmtQty).join(", ")} ${lotUnit}` : " (ไม่มีเศษ)"}
                        </p>
                      ) : null}

                      {apiError && (
                        <p className="text-[11px] font-semibold text-danger rounded-lg border border-danger/30 bg-danger/10 px-2 py-1.5 break-words" role="alert" data-offcuts-api-error>
                          {apiError}
                        </p>
                      )}

                      <div className="flex items-center gap-1.5 pt-1">
                        <PillButton
                          type="button"
                          variant="confirm"
                          disabled={savingOffcuts || Boolean(validation?.error)}
                          onClick={() => saveOffcuts(l)}
                          className="h-8 px-3 text-[11px]"
                          data-save-offcuts
                        >
                          {savingOffcuts ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} บันทึก
                        </PillButton>
                        <PillButton
                          type="button"
                          variant="ghost"
                          disabled={savingOffcuts}
                          onClick={cancelEditOffcuts}
                          className="h-8 px-2.5 text-[11px]"
                        >
                          ยกเลิก
                        </PillButton>
                      </div>
                    </div>
                  )}

                  {openLot === l.lotNo && (
                    <div className="px-2 pb-2 pl-[26px] space-y-0.5 text-[11px]">
                      {l.projectName && <p className="text-white/55">โปรเจกต์: {l.projectName}</p>}
                      {l.poRef && <p className="text-white/45 truncate" title={l.poRef}>อ้างอิง: {l.poRef}</p>}
                      {!trace[l.lotNo] ? <p className="text-white/45">กำลังโหลด…</p> : !trace[l.lotNo].length ? <p className="text-white/45">ยังไม่มีการตัดออกจาก Lot นี้</p>
                        : trace[l.lotNo].map((t, i) => (
                          <p key={i} className="text-white/70 flex gap-1.5"><span className="text-white/45">{day(t.at)}</span><span className="font-mono">{t.ref}</span><span className="truncate flex-1">{t.party}</span><span className="font-mono">−{t.qty}</span></p>
                        ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
