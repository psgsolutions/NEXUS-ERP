"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent, type RefObject } from "react";
import { createOptimistic, isHorizontalDrag, MOTION, PULL_TRIGGER, pullDistance, SWIPE_OPEN, swipeOffset, swipeSettle, undoQueue, type UndoItem } from "@/lib/micro-interactions";

/** ผู้ใช้ตั้งเครื่องให้ลดการเคลื่อนไหว */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia("(prefers-reduced-motion: reduce)"); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

export type ActionState = "idle" | "pending" | "success" | "error";
/** ปุ่มที่รอผล: กันกดซ้ำระหว่างทำ แล้วแสดงสำเร็จ/ผิดพลาดสั้น ๆ · error ส่งต่อให้ onError (ไม่กลืนเงียบ) */
export function useAsyncAction<A extends unknown[]>(fn: (...args: A) => Promise<unknown>, onError?: (message: string) => void) {
  const [state, setState] = useState<ActionState>("idle");
  const busy = useRef(false);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ fn, onError });
  useEffect(() => { latest.current = { fn, onError }; });
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(timer.current); }; }, []);
  const run = useCallback(async (...args: A) => {
    if (busy.current) return;
    busy.current = true;
    clearTimeout(timer.current);
    setState("pending");
    let next: ActionState = "success";
    try { await latest.current.fn(...args); } catch (e: any) { next = "error"; latest.current.onError?.(e?.message || "ทำรายการไม่สำเร็จ"); }
    busy.current = false;
    if (!alive.current) return;
    setState(next);
    timer.current = setTimeout(() => setState("idle"), MOTION.done);
  }, []);
  return { state, run };
}

/** คัดลอกแล้วบอกว่าคัดลอกแล้ว · copy คืน false เมื่อเบราว์เซอร์ไม่อนุญาต */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = useCallback(async (text: string) => {
    try { await navigator.clipboard.writeText(text); } catch { return false; }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), MOTION.done);
    return true;
  }, []);
  return { copied, copy };
}

/** true ชั่วครู่เมื่อค่าเปลี่ยนหลังโหลดเสร็จแล้ว (ไม่เด้งตอนเปิดหน้าหรือกำลังโหลด) */
export function useBump(value: number | string, ready = true): boolean {
  const [bump, setBump] = useState(false);
  const prev = useRef<number | string | null>(null);
  useEffect(() => {
    if (!ready) return;
    const first = prev.current === null, same = prev.current === value;
    prev.current = value;
    if (first || same) return;
    setBump(true);
    const t = setTimeout(() => setBump(false), MOTION.bump);
    return () => clearTimeout(t);
  }, [value, ready]);
  return bump;
}

/**
 * กดค้างเพื่อยืนยัน (เมาส์ นิ้ว หรือค้าง Enter/Space) · ปล่อยก่อนครบ = ยกเลิก
 * ใช้ holding คู่กับ CSS transition ตามเวลา ms ไม่ต้องวาดใหม่ทุกเฟรม · ยังต้องตรวจสิทธิ์ที่ server เหมือนเดิม
 */
export function useHoldToConfirm(onConfirm: () => void, { ms = MOTION.hold as number, disabled = false } = {}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(onConfirm);
  useEffect(() => { latest.current = onConfirm; });
  const cancel = useCallback(() => { clearTimeout(timer.current); setHolding(false); }, []);
  const start = useCallback(() => {
    if (disabled) return;
    clearTimeout(timer.current);
    setHolding(true);
    timer.current = setTimeout(() => { setHolding(false); latest.current(); }, ms);
  }, [disabled, ms]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (disabled) clearTimeout(timer.current); }, [disabled]);
  const isKey = (e: RKeyboardEvent) => e.key === "Enter" || e.key === " ";
  return {
    holding: holding && !disabled,
    ms,
    bind: {
      onPointerDown: (e: RPointerEvent) => { if (e.button === 0) start(); },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onBlur: cancel,
      onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
      onKeyDown: (e: RKeyboardEvent) => { if (isKey(e)) { e.preventDefault(); if (!e.repeat) start(); } },
      onKeyUp: (e: RKeyboardEvent) => { if (isKey(e)) { e.preventDefault(); cancel(); } },
    },
  };
}

/** ตรวจช่องระหว่างกรอก: ไม่เตือนขณะพิมพ์ครั้งแรก เตือนเมื่อออกจากช่อง หลังจากนั้นตรวจสดจนถูก · validate คืน "" = ถูก */
export function useInlineValidation(value: string, validate: (v: string) => string) {
  const [touched, setTouched] = useState(false);
  const message = validate(value);
  const state: "idle" | "valid" | "error" = message ? (touched ? "error" : "idle") : value.trim() ? "valid" : "idle";
  return { state, message: state === "error" ? message : "", onBlur: useCallback(() => setTouched(true), []) };
}

/** แสดงค่าใหม่ทันทีแล้วบันทึกตามหลัง (ข้อห้ามอยู่ที่ createOptimistic) */
export function useOptimisticSave<T extends string | number | boolean | null>(serverValue: T, save: (v: T) => Promise<void>) {
  const [view, setView] = useState({ value: serverValue, pending: false, error: "" });
  const latest = useRef(save);
  useEffect(() => { latest.current = save; });
  const [ctl] = useState(() => createOptimistic<T>(serverValue, (v) => latest.current(v), setView));
  useEffect(() => { ctl.sync(serverValue); }, [ctl, serverValue]);
  return { ...view, set: ctl.set };
}

const NO_ITEMS: UndoItem[] = [];
/** แถบ "เลิกทำ" ทั้งแอป: วางตัวแสดงผลไว้ที่ layout จุดเดียว หน้าจอเรียก undoQueue.push(...) */
export function useUndoItems() {
  return useSyncExternalStore(undoQueue.subscribe, undoQueue.snapshot, () => NO_ITEMS);
}

const NO_KEYS: ReadonlySet<string> = new Set();
/** key ของรายการที่กำลังรอหรือส่งแล้วจาก undoQueue.push(..., { key }) · หน้าจอกรองออก: list.filter((x) => !hidden.has(`portal:${x.id}`)) */
export function useUndoHidden(): ReadonlySet<string> {
  return useSyncExternalStore(undoQueue.subscribe, undoQueue.hidden, () => NO_KEYS);
}

/** ปัดแถวบนจอสัมผัสเพื่อเปิดปุ่ม (ไม่สั่งงานเอง) · ต้องมีปุ่มเดียวกันให้กดแบบปกติด้วยเสมอ · ตัวแถวใส่ style touch-action: pan-y */
export function useSwipeActions(sides: { left: boolean; right: boolean }) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const from = useRef<{ x: number; y: number; base: number; live: boolean; dx: number } | null>(null);
  const close = useCallback(() => setOffset(0), []);
  const end = () => {
    const f = from.current;
    from.current = null;
    setDragging(false);
    if (!f?.live) return;
    const side = swipeSettle(f.base + f.dx, sides);
    setOffset(side === "left" ? SWIPE_OPEN : side === "right" ? -SWIPE_OPEN : 0);
  };
  return {
    offset, dragging, close,
    bind: {
      onPointerDown: (e: RPointerEvent) => { if (e.pointerType !== "mouse") from.current = { x: e.clientX, y: e.clientY, base: offset, live: false, dx: 0 }; },
      onPointerMove: (e: RPointerEvent) => {
        const f = from.current;
        if (!f) return;
        const dx = e.clientX - f.x;
        if (!f.live) {
          if (!isHorizontalDrag(dx, e.clientY - f.y)) return;
          f.live = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
        }
        f.dx = dx;
        setOffset(swipeOffset(f.base + dx, sides));
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
  };
}

/**
 * ดึงลงเพื่อโหลดใหม่ (จอสัมผัส) · ใช้เฉพาะหน้าที่โหลดผ่าน API ครั้งเดียว: หน้าที่ข้อมูลสดอยู่แล้วไม่ต้องใช้ เพราะจะอ่านฐานข้อมูลซ้ำเปล่า ๆ
 * โหลดใหม่ได้ไม่ถี่กว่า 30 วินาที (กันโควตาหมด)
 */
export function usePullToRefresh(scroller: RefObject<HTMLElement | null>, onRefresh: () => Promise<unknown>) {
  const [distance, setDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(onRefresh);
  useEffect(() => { latest.current = onRefresh; });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let startY: number | null = null, dist = 0, busy = false, last = 0;
    const down = (e: TouchEvent) => { startY = el.scrollTop <= 0 && e.touches.length === 1 && !busy ? e.touches[0].clientY : null; };
    const move = (e: TouchEvent) => {
      if (startY === null) return;
      dist = el.scrollTop > 0 ? 0 : pullDistance(e.touches[0].clientY - startY);
      if (dist > 0) e.preventDefault();
      setDistance(dist);
    };
    const up = async () => {
      const go = startY !== null && dist >= PULL_TRIGGER && Date.now() - last >= MOTION.refreshCooldown;
      startY = null; dist = 0;
      setDistance(0);
      if (!go) return;
      busy = true; last = Date.now();
      setRefreshing(true);
      try { await latest.current(); } catch { /* หน้าจอแสดงข้อผิดพลาดของตัวเอง */ } finally { busy = false; setRefreshing(false); }
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", up);
    el.addEventListener("touchcancel", up);
    return () => { el.removeEventListener("touchstart", down); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", up); el.removeEventListener("touchcancel", up); };
  }, [scroller]);
  return { distance, refreshing, ready: distance >= PULL_TRIGGER };
}
