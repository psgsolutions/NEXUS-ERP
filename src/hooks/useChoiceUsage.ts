"use client";

import { useCallback, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { rankByUsage, recordUse, usageFieldKey, type UsageStore } from "@/lib/choice-usage";

/**
 * จำรายการที่ผู้ใช้คนนี้เลือกบ่อยในช่องนี้ แล้วยกขึ้นบนสุด (ใช้ใน PillSelect / SmartSelect ทุกช่อง)
 * เก็บใน localStorage แยกตาม uid + บริษัท (ไม่อ่าน/เขียน Firestore) · ไม่มี uid (ยังไม่เข้าระบบ) = ไม่ทำอะไร
 * hint = ชื่อช่อง (usageKey / name / aria-label / placeholder) ใช้แยกช่องในหน้าเดียวกัน
 */
const PREFIX = "nexus.choiceUsage.v1";
const cache = new Map<string, UsageStore>();

function load(storageKey: string): UsageStore {
  const hit = cache.get(storageKey);
  if (hit) return hit;
  let store: UsageStore = {};
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(storageKey) : null;
    if (raw) store = JSON.parse(raw) || {};
  } catch { store = {}; }
  cache.set(storageKey, store);
  return store;
}

export function useChoiceUsage(hint: string | undefined, disabled = false) {
  const { user, companyId } = useAuth();
  const pathname = usePathname();
  const uid = user?.uid || "";
  const storageKey = uid ? `${PREFIX}:${uid}:${companyId || "-"}` : "";
  const field = usageFieldKey(pathname, hint);
  const [version, setVersion] = useState(0);
  const off = disabled || !storageKey;

  const rank = <T,>(items: T[], valueOf: (item: T) => string) =>
    off ? { items, frequentCount: 0, frequentEnd: -1 } : rankByUsage(items, valueOf, load(storageKey)[field]);

  const record = useCallback((value: unknown) => {
    if (off) return;
    const v = String(value ?? "");
    if (!v) return;
    const next = recordUse(load(storageKey), field, v, Date.now());
    cache.set(storageKey, next);
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* เต็มหรือถูกปิด: นับเฉพาะในแท็บนี้ */ }
    setVersion((x) => x + 1);
  }, [off, storageKey, field]);

  /** version เปลี่ยนเมื่อบันทึกการเลือก (ใช้เป็น dependency ของ useMemo) */
  return { rank, record, version: `${storageKey}|${field}|${off ? 0 : 1}|${version}` };
}
