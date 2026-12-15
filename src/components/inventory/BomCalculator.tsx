"use client";

/**
 * ตัวคำนวณสูตร BOM แบบมีตัวแปร: กรอกระยะ/ขนาดท่อ → รายการอุปกรณ์ ข้อต่อ ค่าแรง ต่อ 1 หน่วยงาน พร้อมต้นทุน ราคาขาย (markup)
 * ใช้ในหน้างานบริการ (ค่าเริ่มต้นของสูตร) และใบเสนอราคา (เฟส 3)
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Maximize2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { NexusTable, NexusTableCell, NexusTableRow, PillButton, PillInput, PillSelect, cn } from "@/components/ui/Base";
import { NumCell } from "@/components/projects/ProjectPlanEditors";
import { useProducts } from "@/hooks/useProducts";
import { isLaborItem } from "@/lib/service-recipe";
import { bomRefUnitCost } from "@/lib/ref-prices";
import { PIPE_SIZES, addComp, compQty, expandBom, productCode, removeComp, salePrice, setCompQty, type BomInputs, type BomSettings, type BomSpec, type CodeResolver } from "@/lib/bom";

const money = (n: number) => Number(n || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyText = (n: number) => Number(n || 0).toLocaleString("th-TH", { maximumFractionDigits: 4 });
const TONE: Record<string, string> = { WEB: "text-nexus-blue", Y: "text-danger" };
const PRICE_TAG: Record<string, string> = { Y: "ประมาณการ", WEB: "ราคาเว็บ" };

/**
 * onExpand = แสดงปุ่ม/คลิกตารางเพื่อเปิดตารางขยาย · onSpec = ตารางแก้ได้ (เพิ่ม ลบ ปรับจำนวนต่อหน่วย) ใช้ในตารางขยาย
 */
export function BomCalculator({ spec, inputs, onInputs, settings, resolve, unit = "จุด", disabled, showCost = true, onExpand, onSpec, excludeId }: {
  spec: BomSpec; inputs: BomInputs; onInputs: (v: BomInputs) => void; settings: BomSettings; resolve: CodeResolver; unit?: string; disabled?: boolean; showCost?: boolean;
  onExpand?: () => void; onSpec?: (spec: BomSpec) => void; excludeId?: string;
}) {
  const editable = !!onSpec && !disabled;
  const res = useMemo(() => expandBom(spec, inputs, settings, resolve), [spec, inputs, settings, resolve]);
  // ค่าล่าสุดเสมอ (กรอก/กดแท็บเร็วต่อกันหลายช่อง ค่าช่องก่อนหน้าไม่หาย)
  const latest = useRef(inputs);
  latest.current = inputs;
  const setInput = (k: string, v: number | string) => { latest.current = { ...latest.current, [k]: v }; onInputs(latest.current); };
  const sale = salePrice(res.costPerUnit, settings.markup);
  const est = res.items.filter((i) => i.status === "Y");
  return (
    <div className="space-y-3" data-bom-calculator>
      <div className="flex flex-wrap gap-3 items-end">
        {spec.inputs.map((d) => (
          <label key={d.key} className="space-y-1 block">
            <span className="text-[11px] text-white/55">{d.label}{d.unit ? ` (${d.unit})` : ""}</span>
            {d.kind === "size" ? (
              <div className="w-[110px]">
                <PillSelect noUsageSort value={String(inputs[d.key] ?? "")} disabled={disabled} onChange={(e) => setInput(d.key, e.target.value)} className="h-9 w-full text-sm" aria-label={d.label}>
                  {PIPE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
                </PillSelect>
              </div>
            ) : d.kind === "choice" ? (
              <div className="w-[110px]">
                <PillSelect noUsageSort value={String(inputs[d.key] ?? d.default ?? d.options?.[0] ?? "")} disabled={disabled} onChange={(e) => setInput(d.key, Number(e.target.value))} className="h-9 w-full text-sm" aria-label={d.label}>
                  {(d.options || []).map((o) => <option key={o} value={String(o)}>{o}</option>)}
                </PillSelect>
              </div>
            ) : (
              <div className="w-[120px]"><NumCell kind="pct" value={Number(inputs[d.key]) || 0} disabled={disabled} onChange={(v) => setInput(d.key, v)} suffix={d.unit} /></div>
            )}
          </label>
        ))}
      </div>
      {res.missing.length > 0 && (
        <p className="flex gap-2 text-[12px] text-danger"><AlertTriangle size={14} className="shrink-0 mt-0.5" />ไม่พบราคากลางของ: {res.missing.join(", ")} — นำเข้าราคากลางให้ครบที่ คลัง › ราคากลาง</p>
      )}
      {est.length > 0 && <p className="flex gap-2 text-[12px] text-warning"><AlertTriangle size={14} className="shrink-0 mt-0.5" />มีราคาประมาณการ (ต้องยืนยัน) {est.length} รายการ: {est.map((i) => i.code).join(", ")}</p>}
      {showCost && (
        <div className={cn("space-y-2", onExpand && "cursor-pointer")} onClick={onExpand} title={onExpand ? "คลิกเพื่อดูตารางขยาย แก้ เพิ่ม ลด รายการ" : undefined} data-bom-table>
          {onExpand && (
            <div className="flex items-center gap-2 text-[12px] text-white/55">
              <span className="flex-1">{res.items.length} รายการ · คลิกตารางเพื่อขยาย</span>
              <PillButton variant="glass" className="h-8 px-3 text-[11px] normal-case tracking-normal" onClick={(e) => { e.stopPropagation(); onExpand(); }} data-bom-expand><Maximize2 size={12} /> ขยายตาราง</PillButton>
            </div>
          )}
          <NexusTable headers={["รหัส", "รายการ", "กลุ่ม", `จำนวน/${unit}`, "หน่วย", "ต้นทุน/หน่วย", `ต้นทุน/${unit}`, ...(editable ? [""] : [])]}>
            {res.items.map((i) => {
              const c = i.comp !== undefined ? spec.comps[i.comp] : undefined;
              return (
                <NexusTableRow key={`${i.comp ?? ""}-${i.code}`} className={cn(i.missing && "opacity-60")}>
                  <NexusTableCell mono><span className={TONE[i.status || ""] || ""}>{i.code.startsWith("@") ? "-" : i.code}</span></NexusTableCell>
                  <NexusTableCell title={i.name}>
                    <span className={TONE[i.status || ""] || ""}>{i.name}</span>
                    {i.labor && <span className="ml-1.5 text-[11px] text-white/40">ค่าแรง</span>}
                    {i.roundJob && <span className="ml-1.5 text-[11px] text-white/40" title="รวมทั้งงานแล้วปัดขึ้น">ปัดทั้งงาน</span>}
                    {PRICE_TAG[i.status || ""] && <span className={cn("ml-1.5 text-[11px]", TONE[i.status || ""])}>{PRICE_TAG[i.status || ""]}</span>}
                    {i.code.startsWith("@") && <span className="ml-1.5 text-[11px] text-white/40" title="ไม่มีราคากลาง ใช้ต้นทุนเฉลี่ย">ต้นทุนเฉลี่ย</span>}
                  </NexusTableCell>
                  <NexusTableCell><span className="text-[12px] text-white/55">{i.group}</span></NexusTableCell>
                  <NexusTableCell align="right" mono>
                    {editable && c && i.comp !== undefined ? (
                      <span className="inline-flex items-center gap-1">
                        {!!c.adj && (
                          <PillButton variant="ghost" className="h-8 w-8 px-0 text-white/45" title={`คืนจำนวนตามสูตร (${qtyText(compQty({ ...c, adj: 0 }, inputs, settings))})`} aria-label="คืนจำนวนตามสูตร"
                            onClick={() => onSpec!(setCompQty(spec, i.comp!, compQty({ ...c, adj: 0 }, inputs, settings), inputs, settings))}><RotateCcw size={12} /></PillButton>
                        )}
                        <QtyInput value={i.qtyPerUnit} label={`จำนวน ${i.name}`} onCommit={(v) => onSpec!(setCompQty(spec, i.comp!, v, inputs, settings))} />
                      </span>
                    ) : qtyText(i.qtyPerUnit)}
                  </NexusTableCell>
                  <NexusTableCell>{i.unit}</NexusTableCell>
                  <NexusTableCell align="right" mono>{i.missing ? "-" : money(i.unitCost)}</NexusTableCell>
                  <NexusTableCell align="right" mono>{money(i.costPerUnit)}</NexusTableCell>
                  {editable && (
                    <NexusTableCell align="right">
                      {i.comp !== undefined && <PillButton variant="ghost" className="h-8 w-8 px-0 text-danger/80" aria-label={`ลบ ${i.name}`} onClick={() => onSpec!(removeComp(spec, i.comp!))} data-bom-remove><Trash2 size={12} /></PillButton>}
                    </NexusTableCell>
                  )}
                </NexusTableRow>
              );
            })}
          </NexusTable>
          {editable && <BomAddItem spec={spec} onSpec={onSpec!} excludeId={excludeId} />}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 text-[14px]" data-bom-total>
        {showCost && <span className="text-white/70">ต้นทุน/{unit} <b className="font-mono text-white">{money(res.costPerUnit)}</b></span>}
        <span className="text-white/70">ราคาขาย/{unit} (markup {Math.round(settings.markup * 1000) / 10}%) <b className="font-mono text-nexus-teal">{money(sale)}</b></span>
      </div>
    </div>
  );
}

/** ช่องจำนวนต่อหน่วย: พิมพ์ทศนิยมได้ (เช่น 1/24 = 0.041667) บันทึกเมื่อออกจากช่องหรือกด Enter */
function QtyInput({ value, onCommit, label }: { value: number; onCommit: (v: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => { setText(null); }, [value]);
  const commit = () => {
    if (text === null) return;
    const v = Number(text);
    setText(null);
    if (Number.isFinite(v) && v >= 0 && v !== value) onCommit(v);
  };
  return (
    <PillInput inputMode="decimal" value={text ?? qtyText(value).replace(/,/g, "")} aria-label={label} data-bom-qty
      onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      className="h-8 w-[96px] text-right font-mono text-[12px]" />
  );
}

/** เพิ่มอุปกรณ์/ค่าแรงลงสูตร: ค้นจากรายการสินค้า (มีราคากลางใช้รหัสราคากลาง ไม่มีใช้ต้นทุนเฉลี่ย) */
function BomAddItem({ spec, onSpec, excludeId }: { spec: BomSpec; onSpec: (s: BomSpec) => void; excludeId?: string }) {
  const { data: products = [] } = useProducts<any>();
  const [q, setQ] = useState("");
  const [qty, setQty] = useState("1");
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return products.filter((p: any) => p.id !== excludeId && p.isDeleted !== true && (String(p.itemType || "PRODUCT").toUpperCase() !== "SERVICE" || isLaborItem(p))
      && `${p.sku || ""} ${p.bomCode || ""} ${p.name || ""} ${p.brand || ""} ${p.model || ""}`.toLowerCase().includes(t)).slice(0, 10);
  }, [q, products, excludeId]);
  const add = (p: any) => {
    onSpec(addComp(spec, p.bomCode ? String(p.bomCode) : productCode(p.id), Number(qty) || 1, { labor: isLaborItem(p) }));
    setQ(""); setQty("1");
  };
  return (
    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()} data-bom-add>
      <div className="flex items-center gap-2">
        <Plus size={14} className="text-nexus-teal shrink-0" />
        <PillInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="เพิ่มอุปกรณ์หรือค่าแรง: ค้นหาชื่อ รหัสสินค้า หรือรหัสราคากลาง" className="h-9 flex-1 min-w-0 text-[12px]" aria-label="ค้นหารายการที่จะเพิ่ม" />
        <PillInput inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} aria-label="จำนวนต่อหน่วย" className="h-9 w-[80px] text-right font-mono text-[12px]" />
        <span className="text-[11px] text-white/50 shrink-0">ต่อหน่วย</span>
      </div>
      {q.trim() && (
        <div className="rounded-xl border border-white/10 bg-surface-1 max-h-64 overflow-y-auto">
          {hits.length ? hits.map((p: any) => {
            const c = bomRefUnitCost(p);
            return (
              <PillButton key={p.id} variant="ghost" onClick={() => add(p)} className="h-8 w-full justify-start rounded-none px-3 text-[12px] normal-case tracking-normal font-normal">
                <Plus size={12} className="text-nexus-teal shrink-0" />
                <span className="font-mono text-white/50 shrink-0">{p.bomCode || p.sku || ""}</span>
                <span className="truncate flex-1 text-left">{p.name}</span>
                {isLaborItem(p) && <span className="text-[11px] text-white/40">ค่าแรง</span>}
                <span className="font-mono text-white/50">{money(c.cost)}/{c.unit || "หน่วย"}</span>
              </PillButton>
            );
          }) : <p className="px-3 py-2 text-[12px] text-white/45">ไม่พบสินค้า — สร้างสินค้าที่หน้าคลังก่อน</p>}
        </div>
      )}
    </div>
  );
}
