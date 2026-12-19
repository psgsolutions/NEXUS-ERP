"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  ClipboardCheck,
  Headset,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Repeat,
  ShieldAlert,
} from "lucide-react";
import {
  ActiveFilterChips,
  EmptyState,
  EmptyTableRow,
  GlassCard,
  NexusSearchInput,
  NexusTable,
  NexusTableCell,
  NexusTableRow,
  PillButton,
  PillLink,
  QuickPreviewSheet,
  SegmentedControl,
  StatusBadge,
  cn,
  type FilterChip,
} from "@/components/ui/Base";
import { PullToRefresh, SkeletonRows } from "@/components/ui/MicroInteractions";
import { SupervisorReviewQueue } from "@/components/service/SupervisorReviewQueue";
import {
  SLA_STATE_UI,
  formatSlaDate,
  formatSlaDateTime,
  type ReviewQueueItem,
  type SlaBoardItem,
} from "@/components/service/field-sla-format";
import { useAuth } from "@/context/AuthContext";
import { useSystemDialog } from "@/context/DialogContext";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useUrlTab } from "@/hooks/useUrlTab";
import { apiFetch } from "@/lib/api-client";
import { canAny } from "@/lib/permissions";
import { TICKET_PRIORITY, TICKET_STATUS, ticketCategoryLabel, type TicketPriority } from "@/lib/service-tickets";

type BoardFilter = "all" | "breached" | "many" | "pending";

function SlaCell({
  state,
  dueAt,
  usedPercent,
  locale,
  timezone,
}: {
  state?: keyof typeof SLA_STATE_UI;
  dueAt?: string;
  usedPercent?: number;
  locale: string;
  timezone: string;
}) {
  if (!state) return <span className="text-white/30">-</span>;
  const ui = SLA_STATE_UI[state];
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className={cn("text-[12px] font-bold whitespace-nowrap", ui.textClass)}>
        {ui.label}
        {typeof usedPercent === "number" && state !== "MET" ? ` (${usedPercent}%)` : ""}
      </span>
      {dueAt && (
        <span className="text-[11px] font-mono text-white/45 whitespace-nowrap">
          {formatSlaDateTime(dueAt, locale, timezone)}
        </span>
      )}
    </div>
  );
}

export default function ServiceSlaPage() {
  const { companyId, roles } = useAuth();
  const { locale, timezone } = useCompanySettings();
  const { showAlert } = useSystemDialog();
  const canSupervise = canAny(roles, ["service:supervise", "projects:approve"]);

  const [tab, setTab] = useUrlTab<"board" | "review">("board", (v) => v === "board" || v === "review");
  const [board, setBoard] = useState<SlaBoardItem[]>([]);
  const [queue, setQueue] = useState<ReviewQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [q, setQ] = useState("");
  const [preview, setPreview] = useState<SlaBoardItem | null>(null);
  const [reviewBusyKey, setReviewBusyKey] = useState<string | null>(null);

  const callField = useCallback(
    async (body: Record<string, any>) => {
      const res = await apiFetch("/api/field", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, ...body }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || "ดำเนินการไม่สำเร็จ");
      return d;
    },
    [companyId]
  );

  const load = useCallback(async () => {
    if (!companyId || !canSupervise) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [boardRes, queueRes] = await Promise.all([
        callField({ action: "slaBoard" }),
        callField({ action: "reviewQueue" }),
      ]);
      setBoard(Array.isArray(boardRes.items) ? boardRes.items : []);
      setQueue(Array.isArray(queueRes.items) ? queueRes.items : []);
    } catch (e: any) {
      setError(e.message || "โหลดข้อมูลกระดาน SLA ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [companyId, canSupervise, callField]);

  useEffect(() => {
    load();
  }, [load]);

  const breachedCount = useMemo(
    () => board.filter((x) => x.sla?.contractState === "BREACHED").length,
    [board]
  );
  const manyCount = useMemo(() => board.filter((x) => x.manyReschedules).length, [board]);
  const pendingTicketCount = useMemo(() => board.filter((x) => x.pendingReviewCount > 0).length, [board]);

  // คงลำดับที่ API ส่งมา (เกินกำหนดก่อน → เวลาเหลือน้อยสุด → หยุดนับ)
  const filteredBoard = useMemo(() => {
    const s = q.trim().toLowerCase();
    return board.filter((item) => {
      if (filter === "breached" && item.sla?.contractState !== "BREACHED") return false;
      if (filter === "many" && !item.manyReschedules) return false;
      if (filter === "pending" && !(item.pendingReviewCount > 0)) return false;
      if (!s) return true;
      return [
        item.ticketNo,
        item.customerName,
        item.productName,
        item.symptom,
        ...(item.assigneeNames || []),
      ].some((v) => String(v || "").toLowerCase().includes(s));
    });
  }, [board, filter, q]);

  const filterChips = useMemo<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    if (filter !== "all") {
      const labels: Record<Exclude<BoardFilter, "all">, string> = {
        breached: "เกินกำหนด",
        many: "เลื่อนหลายครั้ง",
        pending: "รอตรวจ",
      };
      chips.push({ key: "filter", label: "ตัวกรอง", value: labels[filter], onRemove: () => setFilter("all") });
    }
    if (q.trim()) {
      chips.push({ key: "q", label: "ค้นหา", value: q.trim(), onRemove: () => setQ("") });
    }
    return chips;
  }, [filter, q]);

  const handleReview = useCallback(
    async (item: ReviewQueueItem, result: "ACCEPTED" | "REJECTED", note?: string) => {
      const key = `${item.ticketNo}:${item.target}:${item.id}`;
      setReviewBusyKey(key);
      try {
        await callField({
          action: "review",
          ticketNo: item.ticketNo,
          target: item.target,
          id: item.id,
          result,
          ...(note ? { note } : {}),
        });
        await load();
        showAlert(result === "ACCEPTED" ? `รับรองคำขอของ ${item.ticketNo} แล้ว` : `ตีกลับคำขอของ ${item.ticketNo} แล้ว`);
        return true;
      } catch (e: any) {
        showAlert(e.message || "บันทึกผลการตรวจไม่สำเร็จ");
        return false;
      } finally {
        setReviewBusyKey(null);
      }
    },
    [callField, load, showAlert]
  );

  if (!canSupervise) {
    return (
      <div className="px-4 sm:px-6 py-12 max-w-lg mx-auto">
        <GlassCard className="p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-white/50 mx-auto">
            <Lock size={22} />
          </div>
          <p className="text-[15px] font-bold text-white">หน้านี้สำหรับหัวหน้างานบริการเท่านั้น</p>
          <p className="text-[12px] text-white/55">
            ต้องมีสิทธิ์หัวหน้างานบริการหรือผู้อนุมัติโครงการจึงจะดูกระดาน SLA และคิวรอตรวจได้
          </p>
          <div className="flex justify-center pt-1">
            <PillLink href="/support" variant="glass" className="h-9 text-xs">
              กลับหน้างานบริการ
            </PillLink>
          </div>
        </GlassCard>
      </div>
    );
  }

  const kpiCards = [
    {
      id: "all",
      label: "งานที่ติดตามอยู่",
      count: board.length,
      icon: Clock,
      active: tab === "board" && filter === "all",
      danger: false,
      onClick: () => {
        setTab("board");
        setFilter("all");
      },
    },
    {
      id: "breached",
      label: "เกินกำหนด SLA",
      count: breachedCount,
      icon: AlertTriangle,
      active: tab === "board" && filter === "breached",
      danger: breachedCount > 0,
      onClick: () => {
        setTab("board");
        setFilter("breached");
      },
    },
    {
      id: "many",
      label: "เลื่อนนัดหลายครั้ง",
      count: manyCount,
      icon: Repeat,
      active: tab === "board" && filter === "many",
      danger: false,
      warning: manyCount > 0,
      onClick: () => {
        setTab("board");
        setFilter("many");
      },
    },
    {
      id: "review",
      label: "คิวรอตรวจรับรอง",
      count: queue.length,
      icon: ClipboardCheck,
      active: tab === "review",
      danger: false,
      warning: queue.length > 0,
      onClick: () => setTab("review"),
    },
  ];

  return (
    <PullToRefresh onRefresh={load} className="h-full custom-scrollbar">
      <div className="px-4 sm:px-6 py-4 space-y-4 max-w-[1800px] mx-auto pb-10">
        {/* หัวหน้า */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 bg-nexus-teal/20 border border-nexus-teal/25 rounded-xl flex items-center justify-center shrink-0">
              <ShieldAlert size={22} className="text-nexus-teal" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold text-white leading-normal truncate">
                กระดาน SLA และคิวรอตรวจ
              </h1>
              <p className="text-[12px] text-white/55 break-words">
                ติดตามงานที่ยังไม่จบเรียงตามความเร่งด่วนของ SLA ตามสัญญา และตรวจรับรองคำขอเลื่อนนัด/แก้เวลา
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <PillButton
              type="button"
              variant="glass"
              className="h-9 text-xs"
              disabled={loading}
              onClick={load}
              aria-label="รีเฟรช"
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              รีเฟรช
            </PillButton>
            <PillLink href="/support" variant="glass" className="h-9 text-xs">
              <Headset size={14} />
              งานบริการ
            </PillLink>
            <PillLink href="/service/dispatch" variant="glass" className="h-9 text-xs">
              <Layers size={14} />
              ศูนย์จ่ายงาน
            </PillLink>
          </div>
        </div>

        {/* การ์ดสรุปตัวเลข */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.id}
                role="button"
                tabIndex={0}
                onClick={card.onClick}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    card.onClick();
                  }
                }}
                className={cn(
                  "rounded-xl border px-4 py-3 text-left cursor-pointer transition-colors mi-focus",
                  card.active
                    ? "bg-nexus-teal/10 border-nexus-teal/40"
                    : "border-white/10 bg-white/[0.02] hover:bg-white/[0.05]"
                )}
              >
                <p className="text-[12px] text-white/55 flex items-center gap-1.5 min-w-0 truncate">
                  <Icon
                    size={14}
                    className={cn(
                      "shrink-0",
                      card.danger ? "text-danger" : card.warning ? "text-warning" : "text-nexus-teal"
                    )}
                  />
                  <span className="truncate">{card.label}</span>
                </p>
                <p
                  className={cn(
                    "text-[20px] font-bold font-mono tabular-nums mt-0.5",
                    card.danger ? "text-danger" : card.warning ? "text-warning" : "text-white"
                  )}
                >
                  {card.count}
                </p>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-[12px] font-semibold text-danger flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}

        {/* แถบสลับแท็บหลัก */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <SegmentedControl
            aria-label="มุมมองหัวหน้างานบริการ"
            size="md"
            value={tab}
            onChange={setTab}
            options={[
              { value: "board", label: "กระดาน SLA", count: board.length, icon: <Clock size={14} /> },
              { value: "review", label: "คิวรอตรวจ", count: queue.length, icon: <ClipboardCheck size={14} /> },
            ]}
          />

          {tab === "board" && (
            <NexusSearchInput
              placeholder="ค้นหาเลขที่ ลูกค้า สินค้า อาการ ช่าง…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="w-full md:w-[340px]"
            />
          )}
        </div>

        {/* แท็บ 1: กระดาน SLA */}
        {tab === "board" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl
                aria-label="ตัวกรองกระดาน SLA"
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "ทั้งหมด", count: board.length },
                  { value: "breached", label: "เกินกำหนด", count: breachedCount },
                  { value: "many", label: "เลื่อนหลายครั้ง", count: manyCount },
                  { value: "pending", label: "รอตรวจ", count: pendingTicketCount },
                ]}
              />
            </div>

            {filterChips.length > 0 && (
              <ActiveFilterChips
                chips={filterChips}
                onClearAll={() => {
                  setFilter("all");
                  setQ("");
                }}
              />
            )}

            {/* ตารางสำหรับจอคอม (md+) */}
            <GlassCard accentColor="teal" className="hidden md:block p-0 overflow-hidden">
              <NexusTable
                headers={[
                  "เลขที่",
                  "ลูกค้า / อุปกรณ์",
                  "อาการ/เรื่อง",
                  "ช่าง / วันนัด",
                  "SLA ตามสัญญา",
                  "SLA ภายใน",
                  "เลื่อนนัด",
                  "รอตรวจ",
                  "สถานะ",
                ]}
                itemCount={filteredBoard.length}
              >
                {loading && filteredBoard.length === 0 ? (
                  <SkeletonRows variant="table" rows={6} columns={9} />
                ) : filteredBoard.length === 0 ? (
                  <EmptyTableRow
                    colSpan={9}
                    title={filterChips.length ? "ไม่พบเคสตามเงื่อนไขที่เลือก" : "ไม่มีงานที่กำลังติดตาม SLA"}
                    filtered={filterChips.length > 0}
                    searchQuery={q}
                    onClearFilter={() => {
                      setFilter("all");
                      setQ("");
                    }}
                  />
                ) : null}

                {filteredBoard.map((item) => {
                  const st = TICKET_STATUS[item.status as keyof typeof TICKET_STATUS];
                  return (
                    <NexusTableRow key={item.ticketNo} onClick={() => setPreview(item)}>
                      <NexusTableCell mono>{item.ticketNo}</NexusTableCell>
                      <NexusTableCell title={`${item.customerName} ${item.productName}`}>
                        <span className="font-medium text-white">{item.customerName || "-"}</span>
                        {item.productName ? <span className="text-white/50"> · {item.productName}</span> : null}
                      </NexusTableCell>
                      <NexusTableCell title={item.symptom}>{item.symptom || "-"}</NexusTableCell>
                      <NexusTableCell title={item.assigneeNames.join(", ")}>
                        <span>{item.assigneeNames.length ? item.assigneeNames.join(", ") : "รอจ่ายงาน"}</span>
                        {item.scheduledDate ? (
                          <span className="text-white/50 font-mono">
                            {" "}
                            · {formatSlaDate(item.scheduledDate, locale, timezone)}
                          </span>
                        ) : null}
                      </NexusTableCell>
                      <NexusTableCell>
                        <SlaCell
                          state={item.sla?.contractState}
                          dueAt={item.sla?.contractDueAt}
                          usedPercent={item.sla?.usedPercent}
                          locale={locale}
                          timezone={timezone}
                        />
                      </NexusTableCell>
                      <NexusTableCell>
                        <SlaCell
                          state={item.sla?.internalState}
                          dueAt={item.sla?.internalDueAt}
                          locale={locale}
                          timezone={timezone}
                        />
                      </NexusTableCell>
                      <NexusTableCell className="text-center">
                        {item.manyReschedules ? (
                          <StatusBadge status="danger" label={`เลื่อน ${item.rescheduleCount} ครั้ง`} />
                        ) : item.rescheduleCount > 0 ? (
                          <span className="text-[12px] font-mono text-white/75">{item.rescheduleCount} ครั้ง</span>
                        ) : (
                          <span className="text-white/30">-</span>
                        )}
                      </NexusTableCell>
                      <NexusTableCell className="text-center">
                        {item.pendingReviewCount > 0 ? (
                          <StatusBadge status="warning" label={`รอ ${item.pendingReviewCount}`} />
                        ) : (
                          <span className="text-white/30">-</span>
                        )}
                      </NexusTableCell>
                      <NexusTableCell>
                        <StatusBadge status={st?.badge || "pending"} label={st?.label || item.status} />
                      </NexusTableCell>
                    </NexusTableRow>
                  );
                })}
              </NexusTable>
            </GlassCard>

            {/* การ์ดสำหรับจอมือถือ (390px) */}
            <div className="md:hidden space-y-2.5">
              {loading && filteredBoard.length === 0 ? (
                <GlassCard className="p-6 flex items-center justify-center gap-2 text-[12px] text-white/60">
                  <Loader2 size={15} className="animate-spin text-nexus-teal" />
                  กำลังโหลดกระดาน SLA…
                </GlassCard>
              ) : filteredBoard.length === 0 ? (
                <GlassCard className="p-4">
                  <EmptyState
                    compact
                    title={filterChips.length ? "ไม่พบเคสตามเงื่อนไขที่เลือก" : "ไม่มีงานที่กำลังติดตาม SLA"}
                    filtered={filterChips.length > 0}
                    searchQuery={q}
                    onClearFilter={() => {
                      setFilter("all");
                      setQ("");
                    }}
                  />
                </GlassCard>
              ) : (
                filteredBoard.map((item) => {
                  const st = TICKET_STATUS[item.status as keyof typeof TICKET_STATUS];
                  const cSla = item.sla ? SLA_STATE_UI[item.sla.contractState] : null;
                  const iSla = item.sla ? SLA_STATE_UI[item.sla.internalState] : null;
                  return (
                    <div
                      key={item.ticketNo}
                      role="button"
                      tabIndex={0}
                      onClick={() => setPreview(item)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setPreview(item);
                        }
                      }}
                      className="cursor-pointer mi-focus rounded-2xl"
                    >
                      <GlassCard className="p-3.5 space-y-2.5 border-white/10 hover:border-nexus-teal/35 transition-colors">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[14px] font-bold font-mono text-white">{item.ticketNo}</span>
                          <StatusBadge status={st?.badge || "pending"} label={st?.label || item.status} />
                        </div>
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-[14px] font-semibold text-white truncate">
                            {item.customerName || "-"}
                          </p>
                          <p className="text-[12px] text-white/65 line-clamp-2 break-words">{item.symptom || "-"}</p>
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10">
                          <div className="min-w-0">
                            <p className="text-[11px] text-white/45">SLA ตามสัญญา</p>
                            {cSla ? (
                              <p className={cn("text-[12px] font-bold truncate", cSla.textClass)}>
                                {cSla.label}
                                {typeof item.sla?.usedPercent === "number" ? ` (${item.sla.usedPercent}%)` : ""}
                              </p>
                            ) : (
                              <p className="text-[12px] text-white/30">-</p>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] text-white/45">SLA ภายใน</p>
                            {iSla ? (
                              <p className={cn("text-[12px] font-bold truncate", iSla.textClass)}>{iSla.label}</p>
                            ) : (
                              <p className="text-[12px] text-white/30">-</p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-white/55">
                          <span className="truncate min-w-0">
                            {item.assigneeNames.length ? item.assigneeNames.join(", ") : "รอจ่ายงาน"}
                            {item.scheduledDate ? ` · ${formatSlaDate(item.scheduledDate, locale, timezone)}` : ""}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {item.manyReschedules && (
                              <StatusBadge status="danger" label={`เลื่อน ${item.rescheduleCount} ครั้ง`} />
                            )}
                            {item.pendingReviewCount > 0 && (
                              <StatusBadge status="warning" label={`รอตรวจ ${item.pendingReviewCount}`} />
                            )}
                          </div>
                        </div>
                      </GlassCard>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* แท็บ 2: คิวรอตรวจ */}
        {tab === "review" && (
          <SupervisorReviewQueue
            companyId={companyId || ""}
            items={queue}
            loading={loading}
            busyKey={reviewBusyKey}
            locale={locale}
            timezone={timezone}
            onReview={handleReview}
          />
        )}

        {/* แผงดูรายละเอียดแบบเร็วของเคสบนกระดาน SLA */}
        <QuickPreviewSheet
          open={!!preview}
          onClose={() => setPreview(null)}
          title={preview ? `${preview.ticketNo} · ${ticketCategoryLabel(preview.category)}` : ""}
          subtitle={preview?.customerName || "-"}
          badges={
            preview && (
              <StatusBadge
                status={TICKET_STATUS[preview.status as keyof typeof TICKET_STATUS]?.badge || "pending"}
                label={TICKET_STATUS[preview.status as keyof typeof TICKET_STATUS]?.label || preview.status}
              />
            )
          }
          items={
            preview
              ? [
                  { label: "อุปกรณ์/สินค้า", value: preview.productName || "-" },
                  {
                    label: "ความเร่งด่วน",
                    value: TICKET_PRIORITY[preview.priority as TicketPriority] || preview.priority,
                  },
                  {
                    label: "วันที่รับแจ้ง",
                    value: formatSlaDateTime(preview.reportedAt, locale, timezone),
                    mono: true,
                  },
                  {
                    label: "วันนัดล่าสุด",
                    value: preview.scheduledDate ? formatSlaDate(preview.scheduledDate, locale, timezone) : "-",
                    mono: true,
                  },
                  {
                    label: "ช่างผู้รับผิดชอบ",
                    value: preview.assigneeNames.length ? preview.assigneeNames.join(", ") : "รอจ่ายงาน",
                    full: true,
                  },
                  { label: "อาการ/เรื่องที่แจ้ง", value: preview.symptom || "-", full: true },
                ]
              : undefined
          }
          footer={
            preview && (
              <>
                {preview.pendingReviewCount > 0 && (
                  <PillButton
                    type="button"
                    variant="warning"
                    className="h-9 text-xs"
                    onClick={() => {
                      setPreview(null);
                      setTab("review");
                    }}
                  >
                    <ClipboardCheck size={14} />
                    ไปที่คิวรอตรวจ ({preview.pendingReviewCount})
                  </PillButton>
                )}
                <PillLink href="/support" variant="primary" className="h-9 text-xs">
                  <CalendarClock size={14} />
                  เปิดหน้างานบริการ
                </PillLink>
              </>
            )
          }
        >
          {preview?.sla && (
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-white/75">SLA ตามสัญญา</span>
                  <StatusBadge
                    status={SLA_STATE_UI[preview.sla.contractState].badge}
                    label={SLA_STATE_UI[preview.sla.contractState].label}
                  />
                </div>
                <p className="text-[12px] text-white/60">
                  กำหนดเสร็จ:{" "}
                  <span className="font-mono text-white font-semibold">
                    {formatSlaDateTime(preview.sla.contractDueAt, locale, timezone)}
                  </span>
                </p>
                {typeof preview.sla.usedPercent === "number" && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-white/50">
                      <span>เวลาที่ใช้ไป</span>
                      <span className="font-mono tabular-nums text-white/80">{preview.sla.usedPercent}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={cn("h-full rounded-full", SLA_STATE_UI[preview.sla.contractState].barClass)}
                        style={{ width: `${Math.min(100, Math.max(0, preview.sla.usedPercent))}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-white/75">SLA ภายใน</span>
                  <StatusBadge
                    status={SLA_STATE_UI[preview.sla.internalState].badge}
                    label={SLA_STATE_UI[preview.sla.internalState].label}
                  />
                </div>
                <p className="text-[12px] text-white/60">
                  กำหนดเสร็จ:{" "}
                  <span className="font-mono text-white font-semibold">
                    {formatSlaDateTime(preview.sla.internalDueAt, locale, timezone)}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {preview.manyReschedules ? (
                  <StatusBadge status="danger" label={`เลื่อนนัดหลายครั้ง (${preview.rescheduleCount} ครั้ง)`} />
                ) : preview.rescheduleCount > 0 ? (
                  <span className="text-[12px] text-white/65 inline-flex items-center gap-1">
                    <Repeat size={13} />
                    เลื่อนนัดแล้ว {preview.rescheduleCount} ครั้ง
                  </span>
                ) : (
                  <span className="text-[12px] text-white/50 inline-flex items-center gap-1">
                    <CheckCircle2 size={13} className="text-nexus-teal" />
                    ยังไม่เคยเลื่อนนัด
                  </span>
                )}
              </div>
            </div>
          )}
        </QuickPreviewSheet>
      </div>
    </PullToRefresh>
  );
}
