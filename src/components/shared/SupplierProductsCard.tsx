"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Link2, Package, Star, Trash2 } from "lucide-react";
import { FormCard, FormField, NexusTable, NexusTableCell, NexusTableRow, PillButton, PillCheckbox, PillInput, cn } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { useSystemDialog } from "@/context/DialogContext";
import { apiFetch } from "@/lib/api-client";
import { formatAmount } from "@/lib/company-settings";
import { can } from "@/lib/permissions";
import { productBaseUnit, unitsEnabled } from "@/lib/product-units";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useProducts } from "@/hooks/useProducts";

/**
 * สินค้าที่ผู้ขายรายนี้ขายให้บริษัท (ผูกที่สินค้า: supplierConfig ของบริษัท)
 *  - สินค้าหนึ่งตัวมีผู้ขายได้หลายราย (เทียบราคา/สำรองแหล่งซื้อ) · แต่ละบริษัทในเครือผูกของตัวเอง
 *  - ผู้ขายหลัก (isPrimary) ใช้ตั้งต้นตอนเสนอสั่งซื้อ/จุดสั่งซื้อ
 *  - สินค้าหลายหน่วย: latestCost เก็บต่อหน่วยเล็กสุดเสมอ ป้ายราคาทุนแสดง "บาท/<หน่วยเล็กสุด>"
 */
interface Cfg { supplierId: string; supplierSku?: string; mpn?: string; latestCost: number; leadTimeDays: number; moq?: number; isPrimary: boolean }

export function SupplierProductsCard({ supplierId }: { supplierId: string }) {
  const { companyId, roles } = useAuth();
  const { showConfirm, showAlert } = useSystemDialog();
  const settings = useCompanySettings();
  const { data: products, loading } = useProducts<any>();
  const canEdit = can(roles, "inventory:edit");
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<any>(null);
  const [form, setForm] = useState({ supplierSku: "", latestCost: "", leadTimeDays: "7", isPrimary: false });
  const [busy, setBusy] = useState(false);

  const fmtCost = (n: number) => {
    const hasSubSatang = Math.abs(Math.round(n * 100) - n * 100) > 1e-6;
    return hasSubSatang
      ? n.toLocaleString(settings.locale, { minimumFractionDigits: 2, maximumFractionDigits: 6 })
      : formatAmount(n, settings.locale);
  };
  const pickMultiUnit = pick ? unitsEnabled(pick) : false;
  const pickBaseUnit = pick ? productBaseUnit(pick) : "";

  const cfgOf = (p: any): Cfg[] => (Array.isArray(p?.supplierConfig) ? p.supplierConfig.filter((c: any) => c && c.supplierId) : []);
  const linked = useMemo(() => products
    .map((p: any) => ({ p, c: cfgOf(p).find((c) => c.supplierId === supplierId) }))
    .filter((x) => x.c)
    .sort((a, b) => String(a.p.sku || "").localeCompare(String(b.p.sku || ""))), [products, supplierId]);
  const candidates = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return products.filter((p: any) => !cfgOf(p).some((c) => c.supplierId === supplierId) && `${p.sku || ""} ${p.name || ""} ${p.brand || ""} ${p.model || ""}`.toLowerCase().includes(t)).slice(0, 8);
  }, [products, q, supplierId]);

  const save = async (product: any, next: Cfg[]) => {
    const res = await apiFetch("/api/master-data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, action: "update", entity: "products", id: product.id, scope: "company", changes: { supplierConfig: next } }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || d.success === false) throw new Error(d.error || "บันทึกไม่สำเร็จ");
  };
  // ผู้ขายหลักมีได้รายเดียวต่อสินค้า
  const withPrimary = (list: Cfg[], primaryId?: string) => {
    const out = list.map((c) => ({ ...c, isPrimary: primaryId ? c.supplierId === primaryId : c.isPrimary }));
    if (out.length && !out.some((c) => c.isPrimary)) out[0].isPrimary = true;
    return out;
  };

  const add = async () => {
    if (!pick || busy) return;
    setBusy(true);
    try {
      const entry: Cfg = { supplierId, supplierSku: form.supplierSku.trim(), latestCost: Math.max(0, Number(form.latestCost) || 0), leadTimeDays: Math.max(0, Number(form.leadTimeDays) || 0), moq: 1, isPrimary: form.isPrimary };
      await save(pick, withPrimary([...cfgOf(pick), entry], form.isPrimary ? supplierId : undefined));
      setPick(null); setQ(""); setForm({ supplierSku: "", latestCost: "", leadTimeDays: "7", isPrimary: false });
    } catch (e: any) { await showAlert(e.message, "เชื่อมสินค้าไม่สำเร็จ", "error"); } finally { setBusy(false); }
  };
  const remove = async (p: any) => {
    if (!(await showConfirm(`เลิกเชื่อม "${p.name}" กับผู้ขายรายนี้? (สินค้าและผู้ขายอื่นของสินค้ายังอยู่)`))) return;
    setBusy(true);
    try { await save(p, withPrimary(cfgOf(p).filter((c) => c.supplierId !== supplierId))); } catch (e: any) { await showAlert(e.message, "ไม่สำเร็จ", "error"); } finally { setBusy(false); }
  };
  const makePrimary = async (p: any) => {
    setBusy(true);
    try { await save(p, withPrimary(cfgOf(p), supplierId)); } catch (e: any) { await showAlert(e.message, "ไม่สำเร็จ", "error"); } finally { setBusy(false); }
  };

  return (
    <FormCard
      title={`สินค้าที่ขาย (${linked.length})`}
      icon={<Package size={15} />}
      headerRight={<span className="text-[11px] text-white/50">สินค้าหนึ่งตัวมีผู้ขายได้หลายราย · ผู้ขายหลักใช้ตั้งต้นตอนสั่งซื้อ</span>}
    >

      {canEdit && (
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-3">
          <div className="relative">
            <PillInput value={pick ? `${pick.sku || ""} ${pick.name}` : q} onChange={(e) => { setPick(null); setQ(e.target.value); }} placeholder="ค้นหาสินค้าเพื่อเชื่อมกับผู้ขายรายนี้ (รหัส ชื่อ ยี่ห้อ รุ่น)" className="w-full h-9 text-sm" />
            {!pick && candidates.length > 0 && (
              <div className="mt-1 rounded-xl border border-white/10 bg-surface-2 divide-y divide-white/5">
                {candidates.map((p: any) => (
                  <PillButton key={p.id} variant="ghost" onClick={() => { setPick(p); setForm((f) => ({ ...f, latestCost: String(p.costPrice ?? p.pricing?.costWAC ?? "") })); }} className="w-full h-8 !justify-start rounded-none px-3 text-[12px] font-medium normal-case tracking-normal text-white/85">
                    <span className="font-mono text-nexus-blue shrink-0">{p.sku || p.id}</span><span className="truncate">{p.name}</span>
                    {cfgOf(p).length > 0 && <span className="ml-auto text-[11px] text-white/40 shrink-0">มีผู้ขาย {cfgOf(p).length} ราย</span>}
                  </PillButton>
                ))}
              </div>
            )}
          </div>
          {pick && (
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
              <FormField label="รหัสสินค้าของผู้ขาย"><PillInput value={form.supplierSku} onChange={(e) => setForm({ ...form, supplierSku: e.target.value })} className="w-full h-9 text-sm font-mono" /></FormField>
              <FormField label={pickMultiUnit ? `ราคาทุนล่าสุด (บาท/${pickBaseUnit})` : "ราคาทุนล่าสุด (บาท)"}><PillInput inputMode="decimal" value={form.latestCost} onChange={(e) => setForm({ ...form, latestCost: e.target.value.replace(/[^\d.]/g, "") })} className="w-full h-9 text-sm font-mono text-right" /></FormField>
              <FormField label="รอสินค้า (วัน)"><PillInput inputMode="numeric" value={form.leadTimeDays} onChange={(e) => setForm({ ...form, leadTimeDays: e.target.value.replace(/\D/g, "") })} className="w-full h-9 text-sm font-mono text-right" /></FormField>
              <PillCheckbox label="เป็นผู้ขายหลัก" checked={form.isPrimary} onChange={(e) => setForm({ ...form, isPrimary: e.target.checked })} />
              <PillButton variant="confirm" onClick={add} disabled={busy} className="h-9 px-4 text-xs"><Link2 size={13} /> เชื่อมสินค้า</PillButton>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p className="text-[12px] text-white/50 py-4 text-center">กำลังโหลด…</p>
      ) : linked.length ? (
        <NexusTable headers={["รหัสสินค้า", "ชื่อสินค้า", "รหัสของผู้ขาย", "ราคาทุนล่าสุด", "รอสินค้า (วัน)", "ผู้ขายหลัก", "ผู้ขายทั้งหมด", ""]} itemCount={linked.length}>
          {linked.map(({ p, c }) => {
            const multi = unitsEnabled(p);
            const baseUnit = multi ? productBaseUnit(p) : "";
            return (
            <NexusTableRow key={p.id}>
              <NexusTableCell className="font-mono text-[12px]"><Link href={`/inventory/${encodeURIComponent(p.id)}`} className="text-nexus-blue hover:underline">{p.sku || p.id}</Link></NexusTableCell>
              <NexusTableCell className="text-[12px] text-white/85">{p.name}</NexusTableCell>
              <NexusTableCell className="font-mono text-[12px] text-white/70">{c!.supplierSku || "-"}</NexusTableCell>
              <NexusTableCell className="font-mono text-[12px] text-right">
                <span className="inline-flex items-baseline justify-end gap-1 max-w-full">
                  <span>{fmtCost(Number(c!.latestCost) || 0)}</span>
                  {multi && (
                    <span className="text-[11px] font-sans text-white/50 truncate max-w-[110px]" title={`บาท/${baseUnit}`}>
                      บาท/{baseUnit}
                    </span>
                  )}
                </span>
              </NexusTableCell>
              <NexusTableCell className="font-mono text-[12px] text-right">{Number(c!.leadTimeDays) || 0}</NexusTableCell>
              <NexusTableCell className="text-[12px]">
                {c!.isPrimary
                  ? <span className="text-amber-300 inline-flex items-center gap-1"><Star size={12} /> หลัก</span>
                  : canEdit ? <PillButton variant="ghost" onClick={() => makePrimary(p)} disabled={busy} className="h-8 px-3 text-[11px] normal-case tracking-normal">ตั้งเป็นหลัก</PillButton> : "-"}
              </NexusTableCell>
              <NexusTableCell className={cn("font-mono text-[12px] text-right", cfgOf(p).length > 1 ? "text-white" : "text-white/50")}>{cfgOf(p).length}</NexusTableCell>
              <NexusTableCell>{canEdit && <PillButton variant="ghost" onClick={() => remove(p)} disabled={busy} className="h-8 px-3 text-[11px] text-danger normal-case tracking-normal"><Trash2 size={12} /> เลิกเชื่อม</PillButton>}</NexusTableCell>
            </NexusTableRow>
            );
          })}
        </NexusTable>
      ) : (
        <p className="text-[12px] text-white/50 py-4 text-center">ยังไม่ได้เชื่อมสินค้ากับผู้ขายรายนี้{canEdit ? " — ค้นหาสินค้าด้านบนเพื่อเชื่อม" : ""}</p>
      )}
    </FormCard>
  );
}
