"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api-client";
import { prepareAttachment, type AttachmentOwner, type PendingFile } from "@/lib/attachments";
import { uploadAttachments } from "@/components/shared/AttachmentPicker";

/** แถวไฟล์แนบที่หน้าจอแสดง (ไฟล์ที่บันทึกแล้วและไฟล์ที่รออัปโหลดรวมกัน) */
export interface AttachmentRow { key: string; name: string; mime: string; size: number; note: string; pending: boolean }
export interface AttachmentView { name: string; mime: string; data: string }

type Saved = { id: string; name: string; mime: string; size: number; uploadedByName?: string; createdAt?: string };

/**
 * ตรรกะไฟล์แนบของเอกสาร แยกจากหน้าตา: หน้าจอเปลี่ยนอย่างไร การเก็บไฟล์ยังเหมือนเดิม
 *  - มี ownerId (บันทึกแล้ว): อ่าน/อัปโหลด/ลบผ่าน /api/attachments ทันที
 *  - ไม่มี ownerId (ใบใหม่): เก็บใน pending ให้หน้าจออัปโหลดด้วย uploadAttachments() หลังบันทึก
 * โหลดรายการครั้งเดียวต่อ ownerId (ไม่มี listener ค้าง) · ไฟล์เปิดดูโหลดเมื่อกดเท่านั้น
 */
export function useAttachments(ownerType: AttachmentOwner, ownerId: string | undefined, pending: PendingFile[] = [], onPending?: (files: PendingFile[]) => void) {
  const { companyId } = useAuth();
  const live = !!ownerId;
  const [saved, setSaved] = useState<Saved[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [view, setView] = useState<AttachmentView | null>(null);
  /** แถวที่กำลังโหลดไฟล์มาเปิดดู (ให้การ์ดแสดง loading) */
  const [openingKey, setOpeningKey] = useState("");

  const post = useCallback(async (body: Record<string, any>) => {
    const res = await apiFetch("/api/attachments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, ...body }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.success) throw new Error(d.error || "ไม่สำเร็จ");
    return d;
  }, [companyId]);

  const reload = useCallback(async () => {
    if (!live || !companyId) { setSaved([]); return; }
    setSaved((await post({ action: "list", ownerType, ownerId })).files || []);
  }, [live, companyId, ownerType, ownerId, post]);
  useEffect(() => { reload().catch((e: any) => setError(`โหลดไฟล์แนบไม่สำเร็จ: ${e.message}`)); }, [reload]);

  // หน้าจออัปโหลดไฟล์ที่รอไว้เอง (เช่น หลังกดบันทึก) แล้วตัดออกจาก pending: โหลดรายการใหม่ให้ไฟล์ที่เพิ่งขึ้นแสดงทันที
  const pendingCount = useRef(pending.length);
  useEffect(() => {
    const shrank = pending.length < pendingCount.current;
    pendingCount.current = pending.length;
    if (shrank && live) reload().catch((e: any) => setError(`โหลดไฟล์แนบไม่สำเร็จ: ${e.message}`));
  }, [pending.length, live, reload]);

  /** เพิ่มไฟล์: ย่อรูป/ตรวจขนาด แล้วอัปโหลดทันที (บันทึกแล้ว) หรือเก็บรอ (ใบใหม่) */
  const addFiles = useCallback(async (list: File[]) => {
    if (!list.length) return;
    setError("");
    const prepared: PendingFile[] = [];
    const errors: string[] = [];
    for (const [i, f] of list.entries()) {
      setBusy(`กำลังเตรียมไฟล์ ${i + 1}/${list.length}…`);
      try { prepared.push(await prepareAttachment(f)); } catch (err: any) { errors.push(err.message); }
    }
    if (live && companyId && prepared.length) {
      // onProgress ถูกเรียกหลังแต่ละไฟล์เสร็จ: แสดงไฟล์ที่กำลังส่งอยู่ (n + 1)
      setBusy(`กำลังอัปโหลด 1/${prepared.length}…`);
      const progress = (n: number) => setBusy(n < prepared.length ? `กำลังอัปโหลด ${n + 1}/${prepared.length}…` : "กำลังโหลดรายการไฟล์…");
      try { await uploadAttachments(companyId, ownerType, ownerId!, prepared, progress); } catch (err: any) { errors.push(err.message); }
      await reload().catch((err: any) => errors.push(`โหลดไฟล์แนบไม่สำเร็จ: ${err.message}`));
    } else if (prepared.length) {
      onPending?.([...pending, ...prepared]);
    }
    setError(errors.join(" · "));
    setBusy("");
  }, [live, companyId, ownerType, ownerId, pending, onPending, reload]);

  const rows: AttachmentRow[] = [
    ...saved.map((f) => ({ key: f.id, name: f.name, mime: f.mime, size: f.size, pending: false, note: [f.uploadedByName, f.createdAt ? f.createdAt.slice(0, 10) : ""].filter(Boolean).join(" • ") })),
    ...pending.map((f, i) => ({ key: `pending-${i}-${f.name}`, name: f.name, mime: f.mime, size: f.size, pending: true, note: "รออัปโหลดเมื่อบันทึก" })),
  ];

  const open = useCallback(async (row: AttachmentRow) => {
    if (row.pending) {
      const f = pending[Number(row.key.split("-")[1])];
      if (f) setView({ name: f.name, mime: f.mime, data: f.data });
      return;
    }
    setOpeningKey(row.key);
    try { setView((await post({ action: "get", id: row.key })).file); } catch (err: any) { setError(err.message); } finally { setOpeningKey(""); }
  }, [pending, post]);

  const remove = useCallback(async (row: AttachmentRow) => {
    if (row.pending) { onPending?.(pending.filter((_, i) => i !== Number(row.key.split("-")[1]))); return; }
    try { await post({ action: "remove", id: row.key }); await reload(); } catch (err: any) { setError(err.message); }
  }, [pending, onPending, post, reload]);

  return { rows, busy, error, addFiles, open, openingKey, remove, view, closeView: () => setView(null) };
}
