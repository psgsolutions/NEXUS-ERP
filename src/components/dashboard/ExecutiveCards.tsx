"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Building2,
  CalendarRange,
  CheckCircle2,
  Clock,
  FileCheck2,
  Package,
  Trophy,
} from "lucide-react";
import { GlassCard, PillButton, PillTabs, StatusBadge, cn } from "@/components/ui/Base";
import {
  displayYear,
  formatAmount,
  type CalendarSystem as CalendarMode,
} from "@/lib/company-settings";
import type { CashWeek, TaxDue } from "@/lib/dashboard-cards";

export interface TopSalesGroup {
  top: { key: string; name: string; revenue: number; profit: number; margin: number }[];
  others: number;
  total: number;
}

export interface ExecutiveCardsData {
  cashCalendar?: { weeks: CashWeek[]; opening: number; closing: number };
  taxDue?: TaxDue[];
  topSales?: {
    month: string;
    byCustomer: TopSalesGroup;
    byProduct: TopSalesGroup;
  };
}

const TH_MONTHS_SHORT = [
  "ม.ค.",
  "ก.พ.",
  "มี.ค.",
  "เม.ย.",
  "พ.ค.",
  "มิ.ย.",
  "ก.ค.",
  "ส.ค.",
  "ก.ย.",
  "ต.ค.",
  "พ.ย.",
  "ธ.ค.",
];

const TH_MONTHS_FULL = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
];

function shortDayMonth(dateKey: string): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "-";
  const [, m, d] = dateKey.split("-").map(Number);
  return `${d} ${TH_MONTHS_SHORT[m - 1] || m}`;
}

function fullDateLabel(dateKey: string, calendar: CalendarMode): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "-";
  const [y, m, d] = dateKey.split("-").map(Number);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${displayYear(y, calendar)}`;
}

function monthLabel(ym: string, calendar: CalendarMode): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return "-";
  const [y, m] = ym.split("-").map(Number);
  return `${TH_MONTHS_FULL[m - 1] || m} ${displayYear(y, calendar)}`;
}

/** การ์ดปฏิทินกระแสเงินสด 8 สัปดาห์ */
export function CashCalendarCard({
  data,
  loading,
  locale,
}: {
  data?: ExecutiveCardsData["cashCalendar"];
  loading: boolean;
  locale: string;
}) {
  const money = (n: number) => formatAmount(n, locale);

  const visibleWeeks = useMemo(() => {
    if (!data?.weeks) return [];
    return data.weeks.filter((w) => {
      if (w.key === "nodate") return w.inflow > 0 || w.outflow > 0;
      if (w.key === "overdue") return w.inflow > 0 || w.outflow > 0;
      return true;
    });
  }, [data]);

  const maxFlow = useMemo(() => {
    if (!visibleWeeks.length) return 1;
    return Math.max(1, ...visibleWeeks.map((w) => Math.max(w.inflow, w.outflow)));
  }, [visibleWeeks]);

  const periodTitle = (w: CashWeek): string => {
    if (w.key === "overdue") return "เกินกำหนดชำระ";
    if (w.key === "nodate") return "ไม่ระบุวันครบกำหนด";
    return `${shortDayMonth(w.start)} – ${shortDayMonth(w.end)}`;
  };

  return (
    <GlassCard accentColor="teal" className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="space-y-1">
          <h3 className="text-[14px] font-bold text-white flex items-center gap-2 tracking-wide">
            <CalendarRange size={16} className="text-nexus-teal" />
            ปฏิทินกระแสเงินสด 8 สัปดาห์
          </h3>
          <p className="text-[12px] text-white/40">
            คาดการณ์เงินเข้าจากลูกหนี้ และเงินออกให้เจ้าหนี้ตามวันครบกำหนดชำระ
          </p>
        </div>
        {data && (
          <div className="flex items-center gap-5 text-right">
            <div>
              <p className="text-[11px] text-white/40">เงินสดตั้งต้น</p>
              <p className="text-[14px] font-bold font-mono text-white">{money(data.opening)}</p>
            </div>
            <div>
              <p className="text-[11px] text-white/40">คาดการณ์ปลาย 8 สัปดาห์</p>
              <p
                className={cn(
                  "text-[14px] font-bold font-mono",
                  data.closing < 0 ? "text-danger" : "text-nexus-teal"
                )}
              >
                {money(data.closing)}
              </p>
            </div>
          </div>
        )}
      </div>

      {!data ? (
        <p className="text-[12px] text-white/40 py-8 text-center">
          {loading ? "กำลังโหลดปฏิทินกระแสเงินสด..." : "ไม่มีข้อมูล"}
        </p>
      ) : (
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-white/40 border-b border-white/10">
                <th className="text-left font-bold py-2 pr-3 whitespace-nowrap">ช่วงเวลา</th>
                <th className="text-left font-bold py-2 px-2 w-[24%] hidden md:table-cell">สัดส่วนรับ / จ่าย</th>
                <th className="text-right font-bold py-2 px-2 whitespace-nowrap">เงินเข้า</th>
                <th className="text-right font-bold py-2 px-2 whitespace-nowrap">เงินออก</th>
                <th className="text-right font-bold py-2 px-2 whitespace-nowrap">สุทธิ</th>
                <th className="text-right font-bold py-2 pl-2 whitespace-nowrap">คงเหลือคาดการณ์</th>
              </tr>
            </thead>
            <tbody>
              {visibleWeeks.map((w) => {
                const isOverdue = w.key === "overdue";
                const isNoDate = w.key === "nodate";
                const inPct = w.inflow > 0 ? Math.max(4, Math.round((w.inflow / maxFlow) * 100)) : 0;
                const outPct = w.outflow > 0 ? Math.max(4, Math.round((w.outflow / maxFlow) * 100)) : 0;
                return (
                  <tr
                    key={w.key}
                    className={cn(
                      "border-b border-white/5 last:border-0",
                      isOverdue && "bg-amber-500/[0.06]",
                      isNoDate && "bg-white/[0.02]"
                    )}
                  >
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span
                        className={cn(
                          "font-medium",
                          isOverdue ? "text-amber-400 font-bold" : isNoDate ? "text-white/50" : "text-white/80"
                        )}
                      >
                        {periodTitle(w)}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 hidden md:table-cell">
                      <div className="space-y-1 opacity-50">
                        <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                          {inPct > 0 && (
                            <div className="h-full rounded-full bg-emerald-400" style={{ width: `${inPct}%` }} />
                          )}
                        </div>
                        <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                          {outPct > 0 && (
                            <div className="h-full rounded-full bg-rose-400" style={{ width: `${outPct}%` }} />
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono whitespace-nowrap">
                      {w.inflow > 0 ? (
                        <span className="text-emerald-400" title={`${w.inCount} รายการ`}>
                          +{money(w.inflow)}
                        </span>
                      ) : (
                        <span className="text-white/25">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono whitespace-nowrap">
                      {w.outflow > 0 ? (
                        <span className="text-rose-400" title={`${w.outCount} รายการ`}>
                          -{money(w.outflow)}
                        </span>
                      ) : (
                        <span className="text-white/25">-</span>
                      )}
                    </td>
                    <td
                      className={cn(
                        "py-2.5 px-2 text-right font-mono whitespace-nowrap",
                        w.net > 0 ? "text-emerald-400" : w.net < 0 ? "text-rose-400" : "text-white/30"
                      )}
                    >
                      {w.net !== 0 ? `${w.net > 0 ? "+" : ""}${money(w.net)}` : "-"}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono font-bold whitespace-nowrap">
                      {isNoDate ? (
                        <span className="text-[11px] font-sans font-normal text-white/40">ไม่รวมในยอดคาดการณ์</span>
                      ) : (
                        <span className={w.projected < 0 ? "text-danger" : "text-white"}>
                          {money(w.projected)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </GlassCard>
  );
}

/** การ์ดภาษีที่ต้องยื่นงวดก่อน (ภ.พ.30, ภ.ง.ด.3, ภ.ง.ด.53) */
export function TaxDueCard({
  items,
  loading,
  locale,
  calendar,
}: {
  items?: TaxDue[];
  loading: boolean;
  locale: string;
  calendar: CalendarMode;
}) {
  const router = useRouter();
  const money = (n: number) => formatAmount(n, locale);
  const periodText = items?.[0]?.period ? monthLabel(items[0].period, calendar) : "";

  return (
    <GlassCard accentColor="blue" className="p-5 flex flex-col justify-between">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="space-y-1">
            <h3 className="text-[14px] font-bold text-white flex items-center gap-2 tracking-wide">
              <FileCheck2 size={16} className="text-nexus-blue" />
              ภาษีที่ต้องยื่น
            </h3>
            <p className="text-[12px] text-white/40">
              {periodText ? `งวดเดือน ${periodText}` : "งวดภาษีเดือนก่อน"}
            </p>
          </div>
          <PillButton
            variant="glass"
            className="h-8 px-3 text-[12px] font-bold"
            onClick={() => router.push("/finance/tax-filing/new")}
          >
            ยื่นแบบภาษี
          </PillButton>
        </div>

        {!items ? (
          <p className="text-[12px] text-white/40 py-8 text-center">
            {loading ? "กำลังโหลดรายการภาษี..." : "ไม่มีข้อมูล"}
          </p>
        ) : (
          <div className="space-y-3">
            {items.map((t) => {
              const isCredit = t.form === "VAT30" && t.amount < 0;
              // ภ.ง.ด.3/53 ไม่ต้องยื่นในเดือนที่ไม่มีการหักภาษี (ภ.พ.30 ต้องยื่นทุกเดือนแม้ไม่มียอด)
              const nothingToFile = t.form !== "VAT30" && t.count === 0;
              const status = t.filed
                ? { badge: "active" as const, label: "ยื่นแล้ว", icon: <CheckCircle2 size={13} className="text-emerald-400" /> }
                : nothingToFile
                ? { badge: "inactive" as const, label: "ไม่มีรายการ", icon: <CheckCircle2 size={13} className="text-white/40" /> }
                : t.daysLeft < 0
                ? { badge: "danger" as const, label: `เลยกำหนด ${Math.abs(t.daysLeft)} วัน`, icon: <AlertTriangle size={13} className="text-rose-400" /> }
                : t.daysLeft <= 5
                ? { badge: "warning" as const, label: `เหลือ ${t.daysLeft} วัน`, icon: <Clock size={13} className="text-amber-400" /> }
                : { badge: "pending" as const, label: `เหลือ ${t.daysLeft} วัน`, icon: <Clock size={13} className="text-white/50" /> };

              return (
                <div
                  key={t.form}
                  className="p-3.5 rounded-2xl bg-black/30 border border-white/10 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {status.icon}
                      <span className="text-[14px] font-bold text-white">{t.label}</span>
                      <span className="text-[11px] text-white/40 font-mono">{t.count} รายการ</span>
                    </div>
                    <StatusBadge status={status.badge} label={status.label} />
                  </div>

                  <div className="flex items-end justify-between gap-3 pt-1">
                    <div className="text-[11px] text-white/50 space-y-0.5">
                      <div>
                        ยื่นอินเทอร์เน็ต:{" "}
                        <span className="font-mono text-white/80">{fullDateLabel(t.eDueDate, calendar)}</span>
                      </div>
                      <div>
                        ยื่นกระดาษ:{" "}
                        <span className="font-mono text-white/60">{fullDateLabel(t.dueDate, calendar)}</span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[11px] text-white/40">
                        {isCredit ? "เครดิตภาษี / ขอคืน" : "ยอดภาษี"}
                      </div>
                      <div
                        className={cn(
                          "text-[16px] font-bold font-mono",
                          isCredit ? "text-emerald-400" : t.amount > 0 ? "text-white" : "text-white/40"
                        )}
                      >
                        {money(Math.abs(t.amount))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <p className="text-[11px] text-white/35 mt-4 leading-relaxed">
        กำหนดยื่นอ้างอิงปฏิทินภาษีปกติ (ไม่รวมวันขยายเวลาที่กรมสรรพากรประกาศเป็นครั้งคราว)
      </p>
    </GlassCard>
  );
}

/** การ์ดยอดขายสูงสุดเดือนนี้ 5 อันดับแรก (รายลูกค้า / รายสินค้า) */
export function TopSalesCard({
  data,
  loading,
  locale,
  calendar,
}: {
  data?: ExecutiveCardsData["topSales"];
  loading: boolean;
  locale: string;
  calendar: CalendarMode;
}) {
  const [mode, setMode] = useState<"customer" | "product">("customer");
  const money = (n: number) => formatAmount(n, locale);

  const group = mode === "customer" ? data?.byCustomer : data?.byProduct;
  const maxRev = useMemo(() => {
    if (!group?.top.length) return 1;
    return Math.max(1, ...group.top.map((r) => r.revenue));
  }, [group]);

  return (
    <GlassCard accentColor="emerald" className="p-5 flex flex-col justify-between">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="space-y-1">
            <h3 className="text-[14px] font-bold text-white flex items-center gap-2 tracking-wide">
              <Trophy size={16} className="text-emerald-400" />
              ยอดขายสูงสุด 5 อันดับ
            </h3>
            <p className="text-[12px] text-white/40">
              {data?.month ? `ประจำเดือน ${monthLabel(data.month, calendar)}` : "ประจำเดือนนี้"}
            </p>
          </div>
          <PillTabs
            tabs={[
              { id: "customer", label: "รายลูกค้า", icon: <Building2 size={13} /> },
              { id: "product", label: "รายสินค้า", icon: <Package size={13} /> },
            ]}
            activeTab={mode}
            onTabChange={(id) => setMode(id as "customer" | "product")}
          />
        </div>

        {!data || !group ? (
          <p className="text-[12px] text-white/40 py-8 text-center">
            {loading ? "กำลังโหลดอันดับยอดขาย..." : "ไม่มีข้อมูล"}
          </p>
        ) : group.top.length === 0 ? (
          <p className="text-[12px] text-white/40 py-8 text-center">
            ยังไม่มียอดขายในเดือนนี้
          </p>
        ) : (
          <div className="space-y-3">
            {group.top.map((row, idx) => {
              const widthPct = Math.max(4, Math.round((row.revenue / maxRev) * 100));
              const sharePct = group.total > 0 ? Math.round((row.revenue / group.total) * 100) : 0;
              return (
                <div key={row.key || idx} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-mono font-bold text-emerald-400 flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <span className="text-[14px] font-medium text-white truncate" title={row.name}>
                        {row.name || "-"}
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono font-bold text-[14px] text-white">{money(row.revenue)}</span>
                      <span className="text-[11px] font-mono text-white/40 ml-1.5">({sharePct}%)</span>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden opacity-50">
                    <div className="h-full rounded-full bg-emerald-400" style={{ width: `${widthPct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-white/45 font-mono">
                    <span>กำไรขั้นต้น {money(row.profit)}</span>
                    <span className={row.margin < 0 ? "text-danger" : "text-emerald-400"}>
                      อัตรากำไร {row.margin.toFixed(1)}%
                    </span>
                  </div>
                </div>
              );
            })}

            {group.others > 0 && (
              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[12px] text-white/60">
                <span>อื่น ๆ</span>
                <span className="font-mono font-bold text-white/80">{money(group.others)}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {group && group.total > 0 && (
        <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-[12px]">
          <span className="text-white/50 font-bold">ยอดขายสุทธิรวมเดือนนี้</span>
          <span className="font-mono font-bold text-[14px] text-nexus-teal">{money(group.total)} บาท</span>
        </div>
      )}
    </GlassCard>
  );
}
