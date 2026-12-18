"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ScanLine, MapPin, PackageCheck, Trash2, CheckCircle2, AlertTriangle, ClipboardList, Printer } from "lucide-react";
import { DocumentPdfModal } from "@/components/documents/DocumentPdfViewer";
import { PillButton, PillInput, FormCard, FormField, DocumentPageHeader, cn } from "@/components/ui/Base";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useWarehouses } from "@/hooks/useWarehouses";
import { useProducts } from "@/hooks/useProducts";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { apiFetch } from "@/lib/api-client";
import { findLocation, findProductByScan, UNASSIGNED } from "@/lib/warehouse-location";
import { soPickRemaining } from "@/lib/picking";
import { LotPicker, type OpenLotView } from "@/components/inventory/LotPicker";
import type { PiecePick } from "@/lib/stock-pieces";
import { productMainUnit } from "@/lib/main-unit-price";
import { unitsEnabled } from "@/lib/product-units";
import { stockText } from "@/lib/stock-packs";

type Line = { productId: string; location: string; qty: number };
type Feedback = { type: "ok" | "error" | "info"; text: string } | null;

const BLOCKED = ["DRAFT", "CANCELLED", "COMPLETED", "DELIVERED"];
const soNo = (so: any) => so.documentNo || so.soId || so.id;

function PickingScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { companyId } = useAuth();
  const settings = useCompanySettings();

  const { data: orders } = useRealtimeCollection<any>(`companies/${companyId}/sales_orders`);
  const { data: products } = useProducts<any>();
  const { data: balances } = useRealtimeCollection<any>(`companies/${companyId}/inventory_balance`);
  // เบิกได้เฉพาะช่องของบริษัทนี้ (คลังที่ใช้ร่วมในเครือ)
  const { myLocations: locations } = useWarehouses();
  const productById = useMemo(() => new Map(products.map((p: any) => [p.id, p])), [products]);

  const pickable = orders.filter((so: any) => !BLOCKED.includes(String(so.status || "").toUpperCase()) && soPickRemaining(so).size > 0);
  const soId = params.get("so") || "";
  const so = orders.find((o: any) => o.id === soId);
  const remaining = useMemo(() => (so ? soPickRemaining(so) : new Map<string, number>()), [so]);

  const [location, setLocation] = useState<string>("");
  const [lines, setLines] = useState<Line[]>([]);
  const [scan, setScan] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [saving, setSaving] = useState(false);
  // ใบส่งของที่ออกจากการเบิกครั้งล่าสุด
  const [lastDn, setLastDn] = useState("");
  const [dnOpen, setDnOpen] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const focusScan = () => { setTimeout(() => scanRef.current?.focus(), 0); };
  // Lot ที่ยังมีของของสินค้าที่ค้างเบิก (โหลดใหม่หลังบันทึก) และ Lot ที่เลือกเองรายสินค้า
  const [lotsByProduct, setLotsByProduct] = useState<Record<string, OpenLotView[]>>({});
  const [lotPicks, setLotPicks] = useState<Record<string, PiecePick[]>>({});
  const [lotsTick, setLotsTick] = useState(0);
  const remainingKey = Array.from(remaining.keys()).sort().join("|");
  useEffect(() => {
    if (!companyId || !remainingKey) return;
    let off = false;
    Promise.all(remainingKey.split("|").map(async (productId) => {
      const r = await apiFetch("/api/inventory/lots", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "open", productId }) });
      const d = await r.json().catch(() => ({}));
      return [productId, d.success ? d.lots || [] : []] as const;
    })).then((rows) => { if (!off) setLotsByProduct(Object.fromEntries(rows)); }).catch(() => {});
    return () => { off = true; };
  }, [companyId, remainingKey, lotsTick]);
  useEffect(() => { setLines([]); setLocation(""); setFeedback(null); setLotPicks({}); focusScan(); }, [soId]);

  const pickedInLines = (productId: string, loc?: string) =>
    lines.filter((l) => l.productId === productId && (loc === undefined || l.location === loc)).reduce((s, l) => s + l.qty, 0);

  // จำนวนคงเหลือที่ตำแหน่ง (UNASSIGNED = onHand - ผลรวมทุกตำแหน่ง)
  const stockAt = (productId: string, loc: string) => {
    if (loc === UNASSIGNED) {
      const located = balances.filter((b: any) => b.productId === productId).reduce((s: number, b: any) => s + (Number(b.quantity) || 0), 0);
      return Math.max(0, (Number(productById.get(productId)?.stockStatus?.onHand) || 0) - located);
    }
    return Number(balances.find((b: any) => b.productId === productId && b.location === loc)?.quantity) || 0;
  };

  const addPick = (product: any, loc: string) => {
    const left = (remaining.get(product.id) || 0) - pickedInLines(product.id);
    if (left <= 0) return setFeedback({ type: "error", text: `${product.name}: เบิกครบตามใบสั่งขายแล้ว หรือไม่อยู่ในใบสั่งขายนี้` });
    const atLoc = stockAt(product.id, loc) - pickedInLines(product.id, loc);
    if (atLoc <= 0) return setFeedback({ type: "error", text: `${product.name}: ไม่มีสต็อกที่ ${loc === UNASSIGNED ? "สต็อกไม่ระบุตำแหน่ง" : loc}` });
    setLines((prev) => {
      const hit = prev.find((l) => l.productId === product.id && l.location === loc);
      return hit ? prev.map((l) => l === hit ? { ...l, qty: l.qty + 1 } : l) : [...prev, { productId: product.id, location: loc, qty: 1 }];
    });
    setFeedback({ type: "ok", text: `+1 ${product.name} จาก ${loc === UNASSIGNED ? "สต็อกไม่ระบุตำแหน่ง" : loc}` });
  };

  const handleScan = (raw: string) => {
    const value = raw.trim();
    if (!value) return;
    const loc = findLocation(locations, value);
    if (loc) {
      setLocation(loc.code);
      setFeedback({ type: "info", text: `ตำแหน่ง ${loc.code} — ยิงสินค้าที่หยิบจากชั้นนี้` });
      return;
    }
    const product = findProductByScan(products, value);
    if (product) {
      if (!location) return setFeedback({ type: "error", text: "ยิงบาร์โค้ดชั้นวางที่หยิบสินค้าก่อน" });
      addPick(product, location);
      return;
    }
    setFeedback({ type: "error", text: `ไม่พบตำแหน่งหรือสินค้า "${value}"` });
  };

  const confirm = async () => {
    if (!companyId || !so || lines.length === 0) return;
    setSaving(true);
    try {
      const res = await apiFetch("/api/inventory/pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, soId: so.id, lines: lines.map((l) => (lotPicks[l.productId]?.length && lines.filter((x) => x.productId === l.productId).length === 1 ? { ...l, lots: lotPicks[l.productId] } : l)) }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "เบิกสินค้าไม่สำเร็จ");
      setLines([]);
      setLotPicks({});
      setLotsTick((t) => t + 1);
      if (data.deliveryNoteNo) setLastDn(data.deliveryNoteNo);
      if (data.allPicked) {
        setFeedback({ type: "ok", text: "เบิกครบทุกรายการแล้ว ใบสั่งขายเปลี่ยนเป็นส่งมอบแล้ว" });
        router.push(`/sales/orders/${so.id}`);
      } else {
        setFeedback({ type: "ok", text: `บันทึกการเบิกแล้ว ออกใบส่งของ ${data.deliveryNoteNo || ""} ยังมีรายการค้างเบิก` });
      }
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setSaving(false);
      focusScan();
    }
  };

  const header = (
    <DocumentPageHeader
      title="เบิกสินค้า / จัดของ"
      subtitle={so ? `ใบสั่งขาย ${soNo(so)} • ${so.customerName || so.customerSnapshot?.name || "-"}` : "เลือกใบสั่งขายที่จะจัดของ"}
      onBack={() => (so ? router.push("/inventory/pick") : router.back())}
    />
  );

  // หน้าเลือกใบสั่งขาย
  if (!so) {
    return (
      <NexusPageLayout header={header} leftContent={
        <FormCard title={`ใบสั่งขายที่รอเบิกสินค้า (${pickable.length})`} icon={<ClipboardList size={15} />} cleanForm={false}>
          {pickable.length === 0 && <p className="text-[12px] text-white/40">ไม่มีใบสั่งขายที่อนุมัติแล้วและรอเบิกสินค้า</p>}
          {pickable.map((o: any) => (
            <button key={o.id} onClick={() => router.push(`/inventory/pick?so=${encodeURIComponent(o.id)}`)} className="w-full text-left p-3 rounded-xl bg-white/[0.03] border border-white/5 hover:border-nexus-teal/40 transition-all">
              <p className="text-[12px] font-bold text-white font-mono">{soNo(o)}</p>
              <p className="text-[12px] text-white/50">{o.customerName || o.customerSnapshot?.name || "-"} • ค้างเบิก {soPickRemaining(o).size} รายการ</p>
            </button>
          ))}
        </FormCard>
      } />
    );
  }

  const totalQty = lines.reduce((s, l) => s + l.qty, 0);

  const left = (
    <div className="space-y-4 pb-10">
      <FormCard
        title="ยิงชั้นวางที่หยิบ แล้วยิงสินค้า (ยิงซ้ำ = +1)"
        icon={<ScanLine size={15} />}
        headerRight={
          <div className="flex items-center gap-2">
            <span className={cn("text-[12px] font-mono font-bold px-3 py-1 rounded-full", location ? "bg-nexus-teal/15 text-nexus-teal" : "bg-white/5 text-white/40")}>
              <MapPin size={12} className="inline mr-1" />{location ? (location === UNASSIGNED ? "สต็อกไม่ระบุตำแหน่ง" : location) : "ยังไม่ระบุตำแหน่ง"}
            </span>
            <button onClick={() => { setLocation(UNASSIGNED); focusScan(); }} className="text-[11px] text-white/50 hover:text-white underline">ใช้สต็อกที่ยังไม่จัดเก็บ</button>
          </div>
        }
      >
        <FormField label="ช่องยิงบาร์โค้ด / รหัสสินค้า">
          <PillInput
            ref={scanRef as any}
            value={scan}
            onChange={(e) => setScan(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleScan(scan); setScan(""); } }}
            placeholder={location ? "ยิงสินค้า (บาร์โค้ด / SKU)" : "ยิงบาร์โค้ดชั้นวาง เช่น WH-01-A1-L2"}
            className="w-full h-9 text-[14px] font-mono"
            autoComplete="off"
          />
        </FormField>
        {feedback && (
          <div className={cn("p-3 rounded-xl text-[12px] font-bold flex items-center gap-2",
            feedback.type === "ok" && "bg-emerald-500/10 border border-emerald-500/30 text-emerald-400",
            feedback.type === "error" && "bg-red-500/10 border border-red-500/30 text-red-400",
            feedback.type === "info" && "bg-cyan-500/10 border border-cyan-500/30 text-cyan-300")}>
            {feedback.type === "error" ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />} <span className="flex-1">{feedback.text}</span>
            {feedback.type === "ok" && lastDn && (
              <PillButton variant="glass" className="h-8 px-3 text-xs font-bold" onClick={() => setDnOpen(true)}><Printer size={14} className="mr-1.5" /> พิมพ์ใบส่งของ</PillButton>
            )}
          </div>
        )}
        <DocumentPdfModal open={dnOpen && !!lastDn} onClose={() => setDnOpen(false)} source={lastDn ? { type: "delivery_note", id: lastDn } : undefined} title={`ใบส่งของ ${lastDn}`} />
      </FormCard>

      <FormCard title="หยิบแล้ว (ยังไม่บันทึก)" icon={<PackageCheck size={15} />} accent="blue" cleanForm={false}>
        {lines.length === 0 ? <p className="text-[12px] text-white/40">ยังไม่มีรายการ</p> : lines.map((l) => {
          const prod = productById.get(l.productId);
          const lineSt = stockText(prod, l.qty, settings.locale);
          return (
            <div key={`${l.location}|${l.productId}`} className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/5">
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-bold text-white truncate">{prod?.name || l.productId}</p>
                <p className="text-[11px] text-white/40 font-mono">{l.location === UNASSIGNED ? "สต็อกไม่ระบุตำแหน่ง" : l.location}</p>
              </div>
              <span className="font-mono text-white font-bold shrink-0 text-right" title={lineSt.baseText ?? undefined}>
                {lineSt.text}
              </span>
              <button onClick={() => setLines((prev) => prev.filter((x) => x !== l))} className="w-8 h-8 rounded-full bg-red-500/10 text-red-400 flex items-center justify-center shrink-0"><Trash2 size={14} /></button>
            </div>
          );
        })}
        {/* Lot ที่จะถูกตัด (ต่อสินค้า): ค่าตั้งต้นเข้าก่อนออกก่อน เลือกเองได้เมื่อหยิบจากตำแหน่งเดียว */}
        {Array.from(new Set(lines.map((l) => l.productId))).map((pid) => {
          const multi = lines.filter((l) => l.productId === pid).length > 1;
          const prod = productById.get(pid);
          const lotQtySt = stockText(prod, pickedInLines(pid), settings.locale);
          return (
            <div key={`lots-${pid}`} className="rounded-xl border border-white/10 p-3 space-y-1.5">
              <p className="text-[12px] font-bold text-white/80 truncate" title={lotQtySt.baseText ?? undefined}>
                Lot ที่ตัด: {prod?.name || pid} · {lotQtySt.text}
              </p>
              <LotPicker
                lots={lotsByProduct[pid] || []}
                qty={pickedInLines(pid)}
                value={multi ? [] : lotPicks[pid] || []}
                disabled={multi || saving}
                packUnit={unitsEnabled(prod) ? productMainUnit(prod).unit : undefined}
                baseUnit={unitsEnabled(prod) ? productMainUnit(prod).baseUnit : prod?.unit}
                onChange={(v) => setLotPicks((x) => ({ ...x, [pid]: v }))}
              />
              {multi && <p className="text-[11px] text-white/45">หยิบจากหลายตำแหน่ง — ระบบตัด Lot แบบเข้าก่อนออกก่อนให้</p>}
            </div>
          );
        })}
        <div className="flex items-center justify-between pt-3 border-t border-white/5">
          <span className="text-[12px] text-white/60 font-bold">
            {lines.some((l) => unitsEnabled(productById.get(l.productId))) ? `รวม ${lines.length} รายการ` : `รวม ${totalQty} ชิ้น`}
          </span>
          <PillButton variant="confirm" className="h-9 px-6 font-bold text-xs" disabled={saving || lines.length === 0} onClick={confirm}>
            <CheckCircle2 size={14} className="mr-1.5" /> {saving ? "กำลังบันทึก..." : "ยืนยันเบิก (ตัดสต็อก + ลงต้นทุนขาย)"}
          </PillButton>
        </div>
      </FormCard>
    </div>
  );

  const right = (
    <FormCard title="ค้างเบิกตามใบสั่งขาย" cleanForm={false} className="h-fit">
      {remaining.size === 0 && <p className="text-[12px] text-white/40">เบิกครบแล้ว</p>}
      {Array.from(remaining.entries()).map(([productId, qty]) => {
        const p = productById.get(productId);
        const inLines = pickedInLines(productId);
        const spots = balances.filter((b: any) => b.productId === productId && Number(b.quantity) > 0);
        const free = stockAt(productId, UNASSIGNED);
        const pickedSt = stockText(p, inLines, settings.locale);
        const needSt = stockText(p, qty, settings.locale);
        const freeSt = stockText(p, free, settings.locale);
        return (
          <div key={productId} className="p-3 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
            <div className="flex justify-between gap-2">
              <p className="text-[12px] text-white truncate">{p?.name || productId}</p>
              <p
                className={cn("text-[12px] font-mono font-bold shrink-0", inLines >= qty ? "text-emerald-400" : "text-warning")}
                title={needSt.baseText ? `ค้างเบิก ${needSt.baseText}` : undefined}
              >
                {pickedSt.text} / {needSt.text}
              </p>
            </div>
            <p className="text-[11px] text-white/40 font-mono">{p?.sku || productId}{p?.barcode ? ` • ${p.barcode}` : ""}</p>
            <div className="flex flex-wrap gap-1 pt-1">
              {spots.map((b: any) => {
                const bSt = stockText(p, Number(b.quantity) || 0, settings.locale);
                return (
                  <span
                    key={b.id}
                    className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-nexus-teal/10 text-nexus-teal"
                    title={bSt.baseText ?? undefined}
                  >
                    {b.location}: {bSt.text}
                  </span>
                );
              })}
              {free > 0 && (
                <span
                  className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 text-white/50"
                  title={freeSt.baseText ?? undefined}
                >
                  ไม่ระบุตำแหน่ง: {freeSt.text}
                </span>
              )}
              {spots.length === 0 && free <= 0 && <span className="text-[11px] text-red-400">ไม่มีสต็อก</span>}
            </div>
            {(lotsByProduct[productId] || []).length > 0 && (
              <p className="text-[11px] text-white/50 pt-0.5" title="Lot ที่ระบบจะตัดก่อน (เข้าก่อนออกก่อน)">
                Lot แนะนำ:{" "}
                {(lotsByProduct[productId] || [])
                  .slice(0, 3)
                  .map((l) => `${l.lotNo} (เหลือ ${stockText(p, Number(l.qtyRemaining) || 0, settings.locale).text})`)
                  .join(" → ")}
              </p>
            )}
          </div>
        );
      })}
    </FormCard>
  );

  return <NexusPageLayout header={header} leftContent={left} rightSidebar={right} />;
}

export default function PickingPage() {
  return (
    <Suspense fallback={<div className="p-10 text-white/40 text-sm">กำลังโหลด...</div>}>
      <PickingScreen />
    </Suspense>
  );
}
