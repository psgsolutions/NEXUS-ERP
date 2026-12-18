"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ClipboardCheck, Loader2, Save } from "lucide-react";
import { GlassCard, NexusSearchInput, NexusTable, NexusTableCell, NexusTableRow, PillButton, PillCheckbox, PillInput, cn } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { useSystemDialog } from "@/context/DialogContext";
import { useProducts } from "@/hooks/useProducts";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { apiFetch } from "@/lib/api-client";
import { can } from "@/lib/permissions";
import { todayIn } from "@/lib/datetime";
import { formatAmount } from "@/lib/company-settings";
import { productBaseUnit, productUnitChain, unitsEnabled, type UnitLevel } from "@/lib/product-units";
import { productMainUnit } from "@/lib/main-unit-price";
import { countDiffValue } from "@/lib/stock-status";
import { packsToBase, splitPacks, stockText } from "@/lib/stock-packs";
import { onHandText, piecePackSize, type PiecePick } from "@/lib/stock-pieces";
import { LotPicker, type OpenLotView } from "@/components/inventory/LotPicker";

/**
 * ตรวจนับสต็อก: กรอกจำนวนที่นับได้ เทียบยอดในระบบ แล้วบันทึกปรับสต็อกตามผลต่าง
 * - ยอดในระบบที่ใช้เทียบ = ยอดตอนกรอกจำนวนของสินค้านั้น · มีรับ/เบิกระหว่างนับ เซิร์ฟเวอร์ปฏิเสธให้นับใหม่
 * - ผลต่างคิดมูลค่าตามต้นทุนเฉลี่ย ลงบัญชีรวมเป็นรายการรอฝ่ายบัญชีอนุมัติ
 */
type CountRow = { id: string; countDate: string; note: string; lines: number; diffLines: number; shortValue: number; overValue: number; createdByName: string };

type CountEntry = {
  counted: string;
  packs?: Record<string, string>;
  book: number;
};

type StockCountItem = {
  id: string;
  raw: any;
  name: string;
  sku: string;
  unit: string;
  multi: boolean;
  chain: UnitLevel[];
  mainUnit: string;
  packUnits: string[];
  pieceTrack: boolean;
  onHand: number;
  wac: number;
};

type CountEval =
  | { state: "empty" }
  | { state: "invalid"; error: string }
  | { state: "valid"; baseQty: number };

function evaluateCountEntry(item: StockCountItem, entry: CountEntry | undefined): CountEval {
  if (!entry) return { state: "empty" };
  if (item.multi) {
    const packsObj = entry.packs || {};
    const filled = Object.entries(packsObj).filter(([, val]) => val.trim() !== "");
    // ยังไม่กรอกเลย = ยังไม่นับ ห้ามส่งเป็น 0 (ต้องเช็กช่องว่างก่อนเรียก packsToBase)
    if (filled.length === 0) return { state: "empty" };
    const base = packsToBase(
      filled.map(([unit, raw]) => ({ unit, qty: raw.trim().replace(/,/g, "") })),
      item.chain
    );
    if (base === null) return { state: "invalid", error: "จำนวนหรือหน่วยไม่ถูกต้อง" };
    return { state: "valid", baseQty: base };
  }
  const raw = (entry.counted || "").trim().replace(/,/g, "");
  if (raw === "") return { state: "empty" };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { state: "invalid", error: "กรุณากรอกจำนวนที่ไม่ติดลบ" };
  return { state: "valid", baseQty: n };
}

/** แยกยอดหน่วยเล็กสุดเป็นค่าเริ่มต้นรายช่องสำหรับสินค้าหลายหน่วย (ใช้ splitPacks) */
function packsInputFromBase(baseQty: number, chain: UnitLevel[], mainUnit: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of splitPacks(baseQty, chain, mainUnit)) {
    out[p.unit] = String(p.qty);
  }
  return out;
}

export default function StockCountPage() {
  const router = useRouter();
  const { companyId, roles } = useAuth();
  const { showAlert, showConfirm } = useSystemDialog();
  const settings = useCompanySettings();
  const canPost = can(roles, "inventory:edit");
  const { data: products, loading } = useProducts<any>();
  const [counted, setCounted] = useState<Record<string, CountEntry>>({});
  const [search, setSearch] = useState("");
  const [onlyEntered, setOnlyEntered] = useState(false);
  const today = todayIn(settings.timezone);
  const [countDate, setCountDate] = useState(() => todayIn(settings.timezone));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<CountRow[]>([]);
  const [lotPicks, setLotPicks] = useState<Record<string, PiecePick[]>>({});
  const [lotsByProduct, setLotsByProduct] = useState<Record<string, OpenLotView[]>>({});
  const [loadingLotsId, setLoadingLotsId] = useState("");
  const [openLotRowId, setOpenLotRowId] = useState("");
  const money = (n: number) => formatAmount(n || 0, settings.locale);

  const loadHistory = useCallback(async () => {
    if (!companyId) return;
    const res = await apiFetch("/api/inventory/stock-count", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "list" }) });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.success) setHistory(d.counts);
  }, [companyId]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  // สินค้าที่นับได้ (ไม่รวมบริการ/ค่าแรง)
  const items = useMemo<StockCountItem[]>(() => (products || [])
    .filter((p: any) => p.isDeleted !== true && !["SERVICE", "LABOR"].includes(String(p.productType || p.itemType || "").toUpperCase()))
    .map((p: any) => {
      const multi = unitsEnabled(p);
      const chain = productUnitChain(p);
      const main = productMainUnit(p);
      const unit = multi ? productBaseUnit(p) : String(p.unit || p.uom || "ชิ้น");
      const packUnits = multi
        ? chain.filter((l) => l.rateToBase <= main.rate).sort((a, b) => b.rateToBase - a.rateToBase).map((l) => l.unit)
        : [];
      return {
        id: String(p.id),
        raw: p,
        name: String(p.name || "-"),
        sku: String(p.sku || ""),
        unit,
        multi,
        chain,
        mainUnit: main.unit,
        packUnits,
        pieceTrack: piecePackSize(p) > 0,
        onHand: Number(p.stockStatus?.onHand ?? 0),
        wac: Number(p.pricing?.costWAC ?? p.costPrice ?? 0) || 0,
      };
    })
    .sort((a, b) => a.sku.localeCompare(b.sku) || a.name.localeCompare(b.name, "th")), [products]);

  const evalById = useMemo(() => {
    const map = new Map<string, CountEval>();
    for (const item of items) map.set(item.id, evaluateCountEntry(item, counted[item.id]));
    return map;
  }, [items, counted]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((p) => {
      const ev = evalById.get(p.id);
      const hasEntry = ev !== undefined && ev.state !== "empty";
      return (!onlyEntered || hasEntry) && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q));
    });
  }, [items, search, onlyEntered, evalById]);

  const enteredValid = items.filter((p) => evalById.get(p.id)?.state === "valid");
  const invalidItems = items.filter((p) => evalById.get(p.id)?.state === "invalid");
  const diffOf = (p: StockCountItem) => {
    const ev = evalById.get(p.id);
    const c = counted[p.id];
    if (!c || !ev || ev.state !== "valid") return null;
    return ev.baseQty - c.book;
  };
  const { shortValue, overValue } = countDiffValue(enteredValid.map((p) => ({ diff: diffOf(p)!, unitCost: p.wac })));

  const clearPicks = (productId: string) => {
    setLotPicks((prev) => {
      if (!prev[productId]?.length) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const toggleShortageLots = async (productId: string) => {
    if (openLotRowId === productId) {
      setOpenLotRowId("");
      return;
    }
    setOpenLotRowId(productId);
    if (!companyId || lotsByProduct[productId]) return;
    setLoadingLotsId(productId);
    try {
      const res = await apiFetch("/api/inventory/lots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, action: "open", productId }),
      });
      const d = await res.json().catch(() => ({}));
      setLotsByProduct((prev) => ({ ...prev, [productId]: d.success ? d.lots || [] : [] }));
    } catch {
      setLotsByProduct((prev) => ({ ...prev, [productId]: [] }));
    } finally {
      setLoadingLotsId((cur) => (cur === productId ? "" : cur));
    }
  };

  const setCount = (p: StockCountItem, v: string) => {
    clearPicks(p.id);
    setCounted((m) => {
      const n = { ...m };
      if (v.trim() === "") delete n[p.id];
      // ยอดในระบบตอนเริ่มกรอกสินค้านี้ (ใช้เทียบผลต่าง)
      else n[p.id] = { counted: v, book: m[p.id]?.book ?? p.onHand };
      return n;
    });
  };

  const setCountPack = (p: StockCountItem, unit: string, v: string) => {
    clearPicks(p.id);
    setCounted((m) => {
      const n = { ...m };
      const nextPacks = { ...(m[p.id]?.packs || {}) };
      if (v.trim() === "") delete nextPacks[unit];
      else nextPacks[unit] = v;
      if (Object.keys(nextPacks).length === 0) delete n[p.id];
      else n[p.id] = { counted: "", packs: nextPacks, book: m[p.id]?.book ?? p.onHand };
      return n;
    });
  };

  const fillFromBook = (p: StockCountItem) => {
    clearPicks(p.id);
    const book = counted[p.id]?.book ?? p.onHand;
    setCounted((m) => ({
      ...m,
      [p.id]: p.multi
        ? { counted: "", packs: packsInputFromBase(book, p.chain, p.mainUnit), book }
        : { counted: String(book), book },
    }));
  };

  const post = async () => {
    if (invalidItems.length > 0) {
      showAlert(`มีรายการที่กรอกจำนวนไม่ถูกต้อง ${invalidItems.length} รายการ กรุณาตรวจสอบก่อนบันทึก`, "ข้อมูลไม่ถูกต้อง", "error");
      return;
    }
    if (!enteredValid.length) return;
    const lines: { productId: string; counted: number; book: number; lots?: PiecePick[] }[] = [];
    for (const p of enteredValid) {
      const c = counted[p.id];
      const ev = evalById.get(p.id);
      if (!c || !ev || ev.state !== "valid") {
        showAlert(`จำนวนนับของ "${p.name}" ไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง`, "ข้อมูลไม่ถูกต้อง", "error");
        return;
      }
      const d = ev.baseQty - c.book;
      const picks = d < 0 ? lotPicks[p.id] : undefined;
      lines.push({ productId: p.id, counted: ev.baseQty, book: c.book, ...(picks?.length ? { lots: picks } : {}) });
    }
    const diffs = enteredValid.filter((p) => diffOf(p) !== 0).length;
    if (!(await showConfirm(`บันทึกผลตรวจนับ ${enteredValid.length} รายการ (มีผลต่าง ${diffs} รายการ)?\nสินค้าขาด ${money(shortValue)} บาท · เกิน ${money(overValue)} บาท\nระบบจะปรับสต็อกและบันทึกบัญชีผลต่างรอฝ่ายบัญชีอนุมัติ`))) return;
    setSaving(true);
    try {
      const res = await apiFetch("/api/inventory/stock-count", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        companyId, action: "post", countDate, note, lines,
      }) });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "บันทึกไม่สำเร็จ");
      setCounted({}); setNote(""); setLotPicks({}); setOpenLotRowId(""); setLotsByProduct({});
      showAlert(`บันทึกใบตรวจนับ ${d.id} แล้ว ปรับสต็อก ${d.diffLines} รายการ`);
      loadHistory();
    } catch (e: any) { showAlert(e.message, "บันทึกไม่สำเร็จ", "error"); } finally { setSaving(false); }
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-transparent">
      <header className="px-6 py-2.5 min-h-[60px] border-b border-white/5 flex flex-wrap items-center gap-3 bg-black/20 shrink-0">
        <PillButton variant="glass" onClick={() => router.push("/inventory")} className="w-9 h-9 p-0 flex items-center justify-center" aria-label="กลับ"><ArrowLeft size={18} /></PillButton>
        <div className="w-9 h-9 rounded-xl bg-nexus-teal/10 flex items-center justify-center text-nexus-teal border border-nexus-teal/10"><ClipboardCheck size={20} /></div>
        <div className="flex-1 min-w-[200px]">
          <h1 className="text-lg font-bold text-white tracking-tight leading-none">ตรวจนับสต็อก</h1>
          <p className="text-xs font-semibold text-white/60 mt-1 leading-none">กรอกจำนวนที่นับได้ ระบบเทียบยอดในระบบ ปรับสต็อก และบันทึกบัญชีผลต่าง</p>
        </div>
        <div className="flex items-center gap-3 text-[12px] text-white/60">
          <span>กรอกแล้ว <b className="font-mono text-white">{enteredValid.length}</b></span>
          {invalidItems.length > 0 && <span className="text-danger font-semibold">ไม่ถูกต้อง {invalidItems.length}</span>}
          <span>ขาด <b className="font-mono text-danger">{money(shortValue)}</b></span>
          <span>เกิน <b className="font-mono text-nexus-teal">{money(overValue)}</b></span>
          {canPost && <PillButton variant="confirm" className="h-9 px-4 text-xs font-bold" disabled={!enteredValid.length || invalidItems.length > 0 || saving} onClick={post}>{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} บันทึกผลตรวจนับ</PillButton>}
        </div>
      </header>
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[220px]"><NexusSearchInput value={search} onChange={(e: any) => setSearch(e.target.value)} placeholder="ค้นหารหัสหรือชื่อสินค้า" /></div>
          <PillInput type="date" value={countDate} max={today} onChange={(e) => e.target.value && setCountDate(e.target.value)} className="h-9 w-[170px] text-sm font-mono" aria-label="วันที่ตรวจนับ" />
          <PillInput value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} placeholder="หมายเหตุ เช่น ตรวจนับสิ้นเดือน คลังหลัก" className="h-9 w-[280px] max-w-full text-sm" />
          <PillCheckbox label="เฉพาะที่กรอกแล้ว" checked={onlyEntered} onChange={(e) => setOnlyEntered(e.target.checked)} />
        </div>
        {!canPost && <p className="text-[12px] text-warning">ดูและกรอกทดลองได้ · บันทึกผลตรวจนับได้เฉพาะผู้ดูแลคลังสินค้า</p>}

        <GlassCard className="p-0 overflow-hidden">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-white/40 text-sm"><Loader2 size={16} className="animate-spin" /> กำลังโหลดสินค้า…</div>
          ) : (
            <NexusTable headers={["รหัส", "สินค้า", "หน่วย", "ยอดในระบบ", "นับได้", "ผลต่าง", "มูลค่าผลต่าง"]} itemCount={rows.length}>
              {rows.length === 0 && <NexusTableRow className="cursor-default"><NexusTableCell colSpan={7} className="text-center text-[12px] text-white/40 py-10">ไม่มีสินค้า</NexusTableCell></NexusTableRow>}
              {rows.map((p) => {
                const c = counted[p.id];
                const ev = evalById.get(p.id);
                const d = diffOf(p);
                const bookVal = c ? c.book : p.onHand;
                const bookChanged = Boolean(c && c.book !== p.onHand);
                const latestSt = onHandText(p.raw, settings.locale);
                const bookSt = bookChanged ? stockText(p.raw, bookVal, settings.locale) : latestSt;
                const bookTip = bookSt.baseText ? `${bookSt.text} (${bookSt.baseText})` : bookSt.text;
                const diffSt = d !== null ? stockText(p.raw, d, settings.locale) : null;
                const diffLabel = d === null ? "-" : d > 0 ? `+${diffSt!.text}` : diffSt!.text;
                const rowError = ev?.state === "invalid" ? ev.error : undefined;
                const showShortagePick = p.pieceTrack && d !== null && d < 0;
                const picksCount = lotPicks[p.id]?.length || 0;
                const isLotOpen = showShortagePick && openLotRowId === p.id;
                return (
                  <React.Fragment key={p.id}>
                    <NexusTableRow className="cursor-default">
                      <NexusTableCell mono>{p.sku || "-"}</NexusTableCell>
                      <NexusTableCell title={p.name}>{p.name}</NexusTableCell>
                      <NexusTableCell title={p.multi ? p.packUnits.join(" / ") : p.unit}>
                        {p.multi ? p.mainUnit : p.unit}
                      </NexusTableCell>
                      <NexusTableCell
                        mono
                        title={
                          bookChanged
                            ? `ยอดเปลี่ยนเป็น ${latestSt.text} หลังเริ่มนับ — ล้างแล้วกรอกใหม่`
                            : bookTip
                        }
                        className={cn("whitespace-nowrap", bookChanged ? "text-warning" : "")}
                      >
                        <div className="max-w-[240px] truncate">{bookSt.text}</div>
                        {bookSt.baseText && (
                          <div className="text-[11px] font-normal text-white/40">{bookSt.baseText}</div>
                        )}
                      </NexusTableCell>
                      <NexusTableCell>
                        <div className="space-y-1">
                          {p.multi ? (
                            <div className="flex flex-wrap items-start gap-2">
                              {p.packUnits.map((unitName) => (
                                <div key={unitName} className="flex items-center gap-1">
                                  <PillInput
                                    type="text"
                                    inputMode="decimal"
                                    value={c?.packs?.[unitName] ?? ""}
                                    onChange={(e) => setCountPack(p, unitName, e.target.value)}
                                    placeholder="–"
                                    aria-label={`จำนวนที่นับได้ ${p.name} (${unitName})`}
                                    className={cn(
                                      "h-8 w-[76px] text-right font-mono text-sm",
                                      rowError && "border-danger/60"
                                    )}
                                  />
                                  <span className="text-[12px] text-white/70 whitespace-nowrap">{unitName}</span>
                                </div>
                              ))}
                              <PillButton
                                type="button"
                                variant="ghost"
                                className="h-8 px-2 text-[11px] text-white/50 hover:text-white"
                                onClick={() => fillFromBook(p)}
                                title="เติมยอดตามระบบลงช่องนับ"
                              >
                                ตรงระบบ
                              </PillButton>
                            </div>
                          ) : (
                            <PillInput
                              type="text"
                              inputMode="decimal"
                              value={c?.counted ?? ""}
                              onChange={(e) => setCount(p, e.target.value)}
                              placeholder="–"
                              aria-label={`จำนวนที่นับได้ ${p.name}`}
                              className={cn(
                                "h-8 w-[100px] text-right font-mono text-sm",
                                rowError && "border-danger/60"
                              )}
                            />
                          )}
                          {rowError && (
                            <p className="text-[11px] font-semibold text-rose-400" role="alert">{rowError}</p>
                          )}
                        </div>
                      </NexusTableCell>
                      <NexusTableCell
                        mono
                        title={diffSt?.baseText ?? undefined}
                        className={cn("whitespace-nowrap", d === null ? "text-white/30" : d < 0 ? "text-danger" : d > 0 ? "text-nexus-teal" : "")}
                      >
                        <div>{diffLabel}</div>
                        {diffSt?.baseText && (
                          <div className="text-[11px] font-normal text-white/40">
                            {d! > 0 ? `+${diffSt.baseText}` : diffSt.baseText}
                          </div>
                        )}
                        {showShortagePick && (
                          <div className="mt-1">
                            <PillButton
                              type="button"
                              variant={picksCount > 0 || isLotOpen ? "primary" : "glass"}
                              className="h-8 px-2.5 text-[11px] normal-case tracking-normal font-sans"
                              onClick={() => toggleShortageLots(p.id)}
                              data-stock-count-pick-lots={p.id}
                            >
                              {picksCount > 0 ? `เลือกเศษแล้ว (${picksCount})` : "เลือกเศษที่ขาด"}
                            </PillButton>
                          </div>
                        )}
                      </NexusTableCell>
                      <NexusTableCell mono className={cn(d && d < 0 ? "text-danger" : d && d > 0 ? "text-nexus-teal" : "text-white/40")}>{d ? money(d * p.wac) : "-"}</NexusTableCell>
                    </NexusTableRow>
                    {isLotOpen && (
                      <NexusTableRow className="cursor-default bg-white/[0.02]">
                        <NexusTableCell colSpan={7} className="whitespace-normal py-3">
                          <div className="space-y-1.5" data-stock-count-lots-panel={p.id}>
                            <p className="text-[12px] font-bold text-white/80">
                              เลือกเศษ/ขดที่ขาดของ {p.name} (ขาด {Math.abs(d!).toLocaleString(settings.locale, { maximumFractionDigits: 4 })} {p.unit})
                            </p>
                            {loadingLotsId === p.id ? (
                              <p className="text-[12px] text-white/50 flex items-center gap-1.5">
                                <Loader2 size={12} className="animate-spin" /> กำลังโหลดรายการ Lot…
                              </p>
                            ) : (
                              <LotPicker
                                lots={lotsByProduct[p.id] || []}
                                qty={Math.abs(d!)}
                                value={lotPicks[p.id] || []}
                                onChange={(v) => setLotPicks((prev) => ({ ...prev, [p.id]: v }))}
                                packUnit={p.mainUnit}
                                baseUnit={p.unit}
                                disabled={saving}
                              />
                            )}
                          </div>
                        </NexusTableCell>
                      </NexusTableRow>
                    )}
                  </React.Fragment>
                );
              })}
            </NexusTable>
          )}
        </GlassCard>

        <GlassCard className="p-0 overflow-hidden">
          <div className="px-5 py-3 border-b border-white/5 text-[14px] font-bold text-white">ใบตรวจนับที่บันทึกแล้ว</div>
          <NexusTable headers={["เลขที่", "วันที่ตรวจนับ", "หมายเหตุ", "รายการ", "มีผลต่าง", "มูลค่าขาด", "มูลค่าเกิน", "ผู้บันทึก"]} itemCount={history.length}>
            {history.length === 0 && <NexusTableRow className="cursor-default"><NexusTableCell colSpan={8} className="text-center text-[12px] text-white/40 py-8">ยังไม่มีใบตรวจนับ</NexusTableCell></NexusTableRow>}
            {history.map((h) => (
              <NexusTableRow key={h.id} className="cursor-default">
                <NexusTableCell mono className="text-amber-300">{h.id}</NexusTableCell>
                <NexusTableCell mono>{h.countDate}</NexusTableCell>
                <NexusTableCell title={h.note}>{h.note || "-"}</NexusTableCell>
                <NexusTableCell mono>{h.lines}</NexusTableCell>
                <NexusTableCell mono>{h.diffLines}</NexusTableCell>
                <NexusTableCell mono className="text-danger">{money(h.shortValue)}</NexusTableCell>
                <NexusTableCell mono className="text-nexus-teal">{money(h.overValue)}</NexusTableCell>
                <NexusTableCell>{h.createdByName}</NexusTableCell>
              </NexusTableRow>
            ))}
          </NexusTable>
        </GlassCard>
      </div>
    </div>
  );
}
