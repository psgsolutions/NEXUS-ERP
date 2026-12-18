"use client";

import React, { useMemo } from "react";
import { AlertTriangle, Layers, PackageOpen, RotateCcw, Scissors, X } from "lucide-react";
import { PillButton, PillInput, cn } from "@/components/ui/Base";
import { allocateLots, lotAgeDays } from "@/lib/stock-lots";
import { allocatePieces, lotPieces, type PieceAllocation, type PiecePick } from "@/lib/stock-pieces";
import { startOfDayMs } from "@/lib/datetime";
import { linesTotal } from "@/lib/line-amounts";

export interface OpenLotView {
  lotNo: string;
  qtyRemaining: number;
  receivedDate: string;
  supplierName?: string;
  projectName?: string;
  unitCost?: number;
  grNo?: string;
  source?: string;
  unit?: string;
  packSize?: number;
  fullPacks?: number;
  offcuts?: number[];
}

const EPS = 1e-6;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const same = (a: number, b: number) => Math.abs(a - b) < EPS;
const money = (n: number) => Number(n || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtQty = (n: number) => Number(n || 0).toLocaleString("th-TH", { maximumFractionDigits: 4 });
const day = (d: string) => (d ? new Date(startOfDayMs(d)).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" }) : "-");

/**
 * เลือก Lot ที่จะตัดออก:
 * - สินค้าทั่วไป: ไม่กรอก = ระบบตัดแบบเข้าก่อนออกก่อน (FIFO) · กรอกจำนวนที่ Lot ใด = ใช้ Lot นั้นก่อน
 * - สินค้าสาย/แยกเศษทีละชิ้น (มี packSize): ใช้ allocatePieces() เลือกขดเต็ม/เศษที่พอดีที่สุด และให้กดเลือกเศษหรือ "แกะขดใหม่" ได้เอง
 * แสดงผลการจัดสรรจริงและต้นทุนรวม (เฉพาะผู้ที่เห็นต้นทุน)
 */
export function LotPicker({
  lots,
  qty,
  value,
  onChange,
  disabled,
  packUnit = "ขด",
  baseUnit,
}: {
  lots: OpenLotView[];
  qty: number;
  value: PiecePick[];
  onChange: (v: PiecePick[]) => void;
  disabled?: boolean;
  packUnit?: string;
  baseUnit?: string;
}) {
  const open = useMemo(() => lots.filter((l) => l.qtyRemaining > 0), [lots]);
  const defaultPack = useMemo(() => Number(open.find((l) => Number(l.packSize) > 0)?.packSize) || 0, [open]);
  const isPieceMode = defaultPack > 0;
  const unitLabel = baseUnit || open.find((l) => l.unit)?.unit || "ม.";
  const packLabel = packUnit || "ขด";

  const standardResult = useMemo(() => {
    if (isPieceMode) return null;
    try {
      const r = allocateLots(open.map((l) => ({ lotNo: l.lotNo, remaining: l.qtyRemaining, unitCost: Number(l.unitCost) || 0, receivedDate: l.receivedDate })), qty, value);
      return { ...r, error: "" };
    } catch (e: any) { return { allocations: [], short: 0, error: String(e.message || e) }; }
  }, [isPieceMode, open, qty, value]);

  const pieceResult = useMemo(() => {
    if (!isPieceMode) return null;
    try {
      const r = allocatePieces(
        open.map((l) => ({
          lotNo: l.lotNo,
          remaining: l.qtyRemaining,
          unitCost: Number(l.unitCost) || 0,
          receivedDate: l.receivedDate,
          packSize: l.packSize,
          offcuts: l.offcuts,
        })),
        qty,
        value,
        defaultPack
      );
      return { ...r, error: "" };
    } catch (e: any) {
      return { allocations: [] as PieceAllocation[], short: 0, after: new Map<string, number[]>(), joined: false, error: String(e.message || e) };
    }
  }, [isPieceMode, open, qty, value, defaultPack]);

  const seeCost = open.some((l) => l.unitCost !== undefined);
  const activeAllocations = isPieceMode ? (pieceResult?.allocations || []) : (standardResult?.allocations || []);
  const activeShort = isPieceMode ? (pieceResult?.short || 0) : (standardResult?.short || 0);
  const activeError = isPieceMode ? (pieceResult?.error || "") : (standardResult?.error || "");
  const used = new Map(activeAllocations.map((a) => [a.lotNo, a.qty]));
  const cost = linesTotal(activeAllocations.map((a) => ({ qty: a.qty, price: a.unitCost })));

  // ---- โหมดทั่วไป (ไม่มี packSize) ----
  const pickOf = (lotNo: string) => value.find((v) => v.lotNo === lotNo)?.qty;
  const setPick = (lotNo: string, raw: string) => {
    const q = Math.max(0, Math.floor(Number(raw.replace(/[^\d]/g, "")) || 0));
    const rest = value.filter((v) => v.lotNo !== lotNo);
    onChange(q > 0 ? [...rest, { lotNo, qty: q }] : rest);
  };

  if (!open.length) return <p className="text-[11px] text-white/45">ไม่มี Lot (สต็อกเดิมก่อนใช้ระบบ Lot — ตัดด้วยต้นทุนเฉลี่ย)</p>;

  if (!isPieceMode) {
    return (
      <div className="space-y-1.5" data-lot-picker>
        <div className="flex items-center gap-2 text-[11px] text-white/55">
          <Layers size={12} className="text-nexus-teal shrink-0" />
          <span className="flex-1 min-w-0">{value.length ? "เลือก Lot เอง (ที่เหลือเติมแบบเข้าก่อนออกก่อน)" : "ระบบเลือก Lot ให้แบบเข้าก่อนออกก่อน (FIFO) — กรอกจำนวนที่ Lot เพื่อเลือกเอง"}</span>
          {value.length > 0 && !disabled && <PillButton variant="ghost" className="h-8 px-2 text-[11px] normal-case tracking-normal shrink-0" onClick={() => onChange([])}><RotateCcw size={11} /> กลับเป็น FIFO</PillButton>}
        </div>
        {open.map((l) => {
          const u = used.get(l.lotNo) || 0;
          const age = lotAgeDays(l.receivedDate);
          return (
            <div key={l.lotNo} className={cn("flex items-center gap-2 rounded-lg px-2 py-1 text-[12px]", u > 0 ? "bg-nexus-teal/10 border border-nexus-teal/30" : "bg-white/[0.03] border border-transparent")}>
              <div className="flex-1 min-w-0">
                <p className="font-mono text-white/90 truncate">{l.lotNo} <span className="text-white/45 font-sans">· รับ {day(l.receivedDate)}{age > 180 ? ` (${age} วัน)` : ""}</span></p>
                <p className="text-[11px] text-white/45 truncate">{[l.supplierName, l.projectName, l.source === "OPENING" ? "ยอดยกมา" : l.grNo].filter(Boolean).join(" · ")}</p>
              </div>
              {seeCost && <span className="font-mono text-[11px] text-white/55 w-[72px] text-right shrink-0" title="ต้นทุนต่อหน่วยของ Lot">{money(Number(l.unitCost))}</span>}
              <span className="text-[11px] text-white/55 w-[56px] text-right shrink-0">เหลือ {l.qtyRemaining}</span>
              <PillInput inputMode="numeric" value={pickOf(l.lotNo) !== undefined ? String(pickOf(l.lotNo)) : ""} placeholder={u ? String(u) : "0"} disabled={disabled}
                onChange={(e) => setPick(l.lotNo, e.target.value)} aria-label={`จำนวนจาก ${l.lotNo}`} className={cn("h-8 w-[64px] text-right font-mono text-[12px] shrink-0", u > 0 && pickOf(l.lotNo) === undefined && "placeholder:text-nexus-teal")} />
            </div>
          );
        })}
        {activeError ? <p className="text-[11px] text-danger font-bold">{activeError}</p> : (
          <p className="text-[11px] text-white/60">
            ตัดจริง: {activeAllocations.map((a) => `${a.lotNo} × ${a.qty}`).join(" + ") || "-"}
            {activeShort > 0 ? ` + สต็อกเดิมไม่มี Lot ${activeShort}` : ""}
            {seeCost && activeAllocations.length ? ` · ต้นทุน ${money(cost)} บาท` : ""}
          </p>
        )}
      </div>
    );
  }

  // ---- โหมดแยกเศษทีละชิ้น (สินค้าสายที่มี packSize) ----
  const selectedQty = r4(value.reduce((acc, v) => acc + (Number(v.qty) || 0), 0));
  const remainingNeed = Math.max(0, r4(qty - selectedQty));
  const targetQty = remainingNeed > EPS ? remainingNeed : qty;

  // เศษที่ระบบจัดสรรให้ใช้หมดชิ้นพอดี (เฉพาะกรณีไม่ต่อสาย)
  const allocByLot = new Map((pieceResult?.allocations || []).map((a) => [a.lotNo, a]));

  const toggleOffcut = (lotNo: string, len: number, matchedPickIdx: number) => {
    if (disabled) return;
    if (matchedPickIdx >= 0) {
      onChange(value.filter((_, idx) => idx !== matchedPickIdx));
      return;
    }
    if (remainingNeed > EPS) {
      onChange([...value, { lotNo, qty: Math.min(remainingNeed, len), piece: len }]);
      return;
    }
    if (value.length === 1) {
      onChange([{ lotNo, qty: Math.min(qty, len), piece: len }]);
    }
  };

  const pickFreshPack = (lotNo: string, packSize: number) => {
    if (disabled) return;
    if (remainingNeed > EPS) {
      onChange([...value, { lotNo, qty: Math.min(remainingNeed, packSize), piece: packSize }]);
      return;
    }
    if (value.length === 1) {
      onChange([{ lotNo, qty: Math.min(qty, packSize), piece: packSize }]);
    }
  };

  const removePickAt = (pickIdx: number) => {
    if (disabled) return;
    onChange(value.filter((_, idx) => idx !== pickIdx));
  };

  return (
    <div className="space-y-2" data-lot-picker data-piece-picker>
      <div className="flex items-center gap-2 text-[11px] text-white/55 flex-wrap">
        <Scissors size={12} className="text-nexus-teal shrink-0" />
        <span className="flex-1 min-w-0">
          {value.length
            ? `เลือกชิ้นเองแล้ว ${fmtQty(selectedQty)}/${fmtQty(qty)} ${unitLabel}${remainingNeed > EPS ? ` (ที่เหลือ ${fmtQty(remainingNeed)} ${unitLabel} ระบบเลือกให้อัตโนมัติ)` : ""}`
            : `ระบบเลือกชิ้นให้อัตโนมัติ (${packLabel}เต็มก่อน → เศษที่พอดีที่สุด) — กดเศษหรือแกะ${packLabel}ใหม่เพื่อเลือกเอง`}
        </span>
        {value.length > 0 && !disabled && (
          <PillButton variant="ghost" className="h-8 px-2 text-[11px] normal-case tracking-normal shrink-0" onClick={() => onChange([])}>
            <RotateCcw size={11} /> กลับเป็นอัตโนมัติ
          </PillButton>
        )}
      </div>

      {open.map((l) => {
        const lp = lotPieces(l.qtyRemaining, Number(l.packSize) || defaultPack, l.offcuts);
        const alloc = allocByLot.get(l.lotNo);
        const u = alloc?.qty || 0;
        const age = lotAgeDays(l.receivedDate);

        // แยก pick ที่เลือกไว้แล้วสำหรับ Lot นี้: เศษ vs แกะขดใหม่
        const freshPickIndices: number[] = [];
        let manualFullUsed = 0;
        value.forEach((v, idx) => {
          if (v.lotNo === l.lotNo && v.piece !== undefined && same(v.piece, lp.packSize)) {
            freshPickIndices.push(idx);
            manualFullUsed += Math.ceil(v.qty / lp.packSize - EPS);
          }
        });
        const leftFullForManual = Math.max(0, lp.full - manualFullUsed);
        const canAddFresh = !disabled && (remainingNeed > EPS ? leftFullForManual > 0 : value.length === 1 && leftFullForManual > 0);

        // เตรียมจับคู่เศษแต่ละชิ้นกับ pick ใน value (รองรับเศษยาวเท่ากันหลายชิ้น เช่น [50, 50])
        const seenCountByLen = new Map<string, number>();

        return (
          <div
            key={l.lotNo}
            className={cn(
              "rounded-lg px-2.5 py-2 space-y-2 text-[12px]",
              u > 0 ? "bg-nexus-teal/10 border border-nexus-teal/30" : "bg-white/[0.03] border border-white/5"
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex-1 min-w-0">
                <p className="font-mono text-white/90 truncate">
                  {l.lotNo}{" "}
                  <span className="text-white/45 font-sans">
                    · รับ {day(l.receivedDate)}{age > 180 ? ` (${age} วัน)` : ""}
                  </span>
                </p>
                <p className="text-[11px] text-white/45 truncate">
                  {[
                    l.supplierName,
                    l.projectName,
                    l.source === "OPENING" ? "ยอดยกมา" : l.grNo,
                    lp.full > 0 ? `${lp.full} ${packLabel}เต็ม (${fmtQty(lp.packSize)} ${unitLabel})` : `ไม่มี${packLabel}เต็ม`,
                  ].filter(Boolean).join(" · ")}
                </p>
              </div>
              {seeCost && (
                <span className="font-mono text-[11px] text-white/55 text-right shrink-0" title="ต้นทุนต่อหน่วยของ Lot">
                  {money(Number(l.unitCost))}/{unitLabel}
                </span>
              )}
              <span className="text-[11px] text-white/60 font-mono text-right shrink-0">
                รวม {fmtQty(l.qtyRemaining)} {unitLabel}
              </span>
            </div>

            {/* ปุ่มเลือกเศษแต่ละชิ้น + แกะขดใหม่ */}
            <div className="flex flex-wrap items-center gap-1.5" data-lot-pieces={l.lotNo}>
              {lp.offcuts.map((len, ci) => {
                const lenKey = String(r4(len));
                const occ = seenCountByLen.get(lenKey) || 0;
                seenCountByLen.set(lenKey, occ + 1);

                // หา pick ตัวที่ occ ของความยาวนี้ใน Lot นี้
                const matchingIndices: number[] = [];
                value.forEach((v, idx) => {
                  if (v.lotNo === l.lotNo && v.piece !== undefined && same(v.piece, len) && !same(v.piece, lp.packSize)) {
                    matchingIndices.push(idx);
                  }
                });
                const matchedPickIdx = occ < matchingIndices.length ? matchingIndices[occ] : -1;
                const isSelected = matchedPickIdx >= 0;
                const pickedHere = isSelected ? value[matchedPickIdx] : null;

                // ตรวจว่าความยาวชิ้นนี้ "พอดี" กับจำนวนที่ต้องการหรือไม่
                const autoExactFit =
                  !pieceResult?.joined &&
                  value.length === 0 &&
                  Boolean(alloc?.cuts.some((c) => !same(c.from, lp.packSize) && same(c.from, len) && same(c.qty, len)));
                const isExactFit = (targetQty > EPS && same(len, targetQty)) || autoExactFit;
                const isDisabled = disabled || (!isSelected && remainingNeed <= EPS && value.length > 1);

                return (
                  <PillButton
                    key={`${l.lotNo}-cut-${ci}`}
                    type="button"
                    variant={isSelected ? "primary" : "glass"}
                    disabled={isDisabled}
                    onClick={() => toggleOffcut(l.lotNo, len, matchedPickIdx)}
                    className={cn(
                      "h-8 px-2.5 text-[11px] normal-case tracking-normal gap-1.5",
                      !isSelected && isExactFit && "border-emerald-400/50 text-emerald-300"
                    )}
                    title={
                      isSelected
                        ? `เลือกเศษ ${fmtQty(len)} ${unitLabel} (ตัด ${fmtQty(pickedHere?.qty || 0)} ${unitLabel}) — กดเพื่อยกเลิก`
                        : isDisabled
                          ? "เลือกครบจำนวนแล้ว — กดชิ้นที่เลือกไว้เพื่อยกเลิกก่อน"
                          : `เลือกเศษ ${fmtQty(len)} ${unitLabel}`
                    }
                    data-piece-btn={`${l.lotNo}:${len}`}
                  >
                    <span className="font-mono">เศษ {fmtQty(len)} {unitLabel}</span>
                    {isExactFit && (
                      <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[11px] leading-none font-bold text-emerald-300">
                        พอดี
                      </span>
                    )}
                    {isSelected && pickedHere && !same(pickedHere.qty, len) && (
                      <span className="text-white/75 font-mono">ตัด {fmtQty(pickedHere.qty)}</span>
                    )}
                    {isSelected && <X size={11} className="shrink-0" />}
                  </PillButton>
                );
              })}

              {freshPickIndices.map((pIdx) => {
                const fp = value[pIdx];
                return (
                  <PillButton
                    key={`${l.lotNo}-fresh-picked-${pIdx}`}
                    type="button"
                    variant="primary"
                    disabled={disabled}
                    onClick={() => removePickAt(pIdx)}
                    className="h-8 px-2.5 text-[11px] normal-case tracking-normal gap-1.5"
                    title="กดเพื่อยกเลิกการแกะขดใหม่รายการนี้"
                    data-fresh-picked={l.lotNo}
                  >
                    <PackageOpen size={12} className="shrink-0" />
                    <span>แกะ{packLabel}ใหม่ · ตัด {fmtQty(fp.qty)} {unitLabel}</span>
                    <X size={11} className="shrink-0" />
                  </PillButton>
                );
              })}

              {lp.full > 0 && (
                <PillButton
                  type="button"
                  variant="glass"
                  disabled={!canAddFresh}
                  onClick={() => pickFreshPack(l.lotNo, lp.packSize)}
                  className="h-8 px-2.5 text-[11px] normal-case tracking-normal gap-1.5 text-white/80"
                  title={
                    canAddFresh
                      ? `แกะ${packLabel}ใหม่ขนาด ${fmtQty(lp.packSize)} ${unitLabel} (เหลือ ${leftFullForManual} ${packLabel})`
                      : leftFullForManual <= 0
                        ? `ไม่มี${packLabel}เต็มเหลือใน Lot นี้`
                        : "เลือกครบจำนวนแล้ว — กดชิ้นที่เลือกไว้เพื่อยกเลิกก่อน"
                  }
                  data-open-pack-btn={l.lotNo}
                >
                  <PackageOpen size={12} className="shrink-0 text-nexus-teal" />
                  <span>แกะ{packLabel}ใหม่ ({fmtQty(lp.packSize)} {unitLabel})</span>
                </PillButton>
              )}
            </div>
          </div>
        );
      })}

      {pieceResult?.joined && !activeError && (
        <div
          className="flex items-center gap-1.5 rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-[11px] font-semibold text-warning"
          role="alert"
          data-piece-joined-warning
        >
          <AlertTriangle size={13} className="shrink-0" />
          <span>ไม่มีชิ้นที่ยาวพอ ต้องใช้หลายเศษต่อกัน</span>
        </div>
      )}

      {activeError ? (
        <p className="text-[11px] text-danger font-bold">{activeError}</p>
      ) : (
        <p className="text-[11px] text-white/60 break-words">
          ตัดจริง:{" "}
          {(pieceResult?.allocations || []).map((a) => {
            const lotPack = Number(open.find((o) => o.lotNo === a.lotNo)?.packSize) || defaultPack;
            const cutDesc = a.cuts.map((c) => {
              if (same(c.from, lotPack)) {
                return same(c.qty, lotPack) ? `1 ${packLabel}เต็ม` : `แกะ${packLabel}ใหม่ตัด ${fmtQty(c.qty)} ${unitLabel}`;
              }
              return same(c.qty, c.from) ? `เศษ ${fmtQty(c.from)} ${unitLabel} (พอดี)` : `เศษ ${fmtQty(c.from)} → ตัด ${fmtQty(c.qty)} ${unitLabel}`;
            }).join(", ");
            return `${a.lotNo} (${cutDesc})`;
          }).join(" + ") || "-"}
          {activeShort > 0 ? ` + สต็อกเดิมไม่มี Lot ${fmtQty(activeShort)} ${unitLabel}` : ""}
          {seeCost && activeAllocations.length ? ` · ต้นทุน ${money(cost)} บาท` : ""}
        </p>
      )}
    </div>
  );
}
