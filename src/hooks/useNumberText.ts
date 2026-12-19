"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { parseNumberText, resolveNumberBlur } from "@/lib/item-draft";
import { cleanNumberText, groupDigits, typeNumber } from "@/lib/number-typing";

export interface UseNumberTextOptions {
  value: unknown;
  min?: number;
  max?: number;
  /** รูปแบบแสดงผลเมื่อไม่ได้โฟกัส (เช่น ใส่จุลภาคคั่นหลัก) */
  format?: (n: number) => string;
  /** แสดงเลข "0" แทนช่องว่างเมื่อค่าเป็น 0 (เหมาะกับ Stepper เช่น โอกาส 0%, ยืนราคา 0 วัน) */
  showZero?: boolean;
  /** ใส่ , คั่นหลักพันระหว่างพิมพ์ (ค่าเริ่มต้น: เปิดอัตโนมัติสำหรับช่องเงินและช่องที่รับค่าตั้งแต่ 1,000 ขึ้นไป) */
  group?: boolean;
  /** จำนวนทศนิยมสูงสุดระหว่างพิมพ์ (ไม่ระบุ = 6 เพื่อไม่ตัดราคา/ทุนต่อหน่วยย่อย) */
  decimals?: number;
  /** ติดลบได้ (ค่าเริ่มต้น: เปิดเมื่อ min < 0) */
  negative?: boolean;
  onType: (n: number) => void;
  onRevert?: (original: number) => void;
  /** มีได้ = ช่องนี้ว่างได้: ลบจนว่างแล้วออกจากช่อง หรือผ่านช่องที่ว่างอยู่ จะเรียก onEmpty แทนการใส่ 0 */
  onEmpty?: () => void;
}

/**
 * ช่องตัวเลขอัจฉริยะมาตรฐานเดียวกับตารางสินค้า (DocumentItemsTable):
 * - โฟกัสแล้วเลือกทั้งช่อง พิมพ์ทับได้ทันที
 * - ใส่ , คั่นหลักพันระหว่างพิมพ์ผ่าน typeNumber() พร้อมคงตำแหน่งเคอร์เซอร์
 * - ลบจนว่างได้ระหว่างพิมพ์ (ไม่บังคับเด้ง 0 ใส่ระหว่างกำลังลบ)
 * - ออกจากช่องโดยว่างหรือต่ำกว่าค่าต่ำสุด = คืนค่าเดิมตอนเข้าโฟกัส (หรือค่าที่ onRevert กำหนด)
 *   ยกเว้นช่องที่ว่างได้ (มี onEmpty): ออกจากช่องโดยว่าง = ว่าง (ไม่กลายเป็น 0)
 * - เปิดค่าเดิมแล้วออกโดยไม่ได้แก้จะไม่แตะค่าเดิม (ไม่ตัดทศนิยมของค่าที่บันทึกไว้แล้ว)
 */
export function useNumberText({
  value,
  min = 0,
  max,
  format,
  showZero = false,
  group,
  decimals = 6,
  negative,
  onType,
  onRevert,
  onEmpty,
}: UseNumberTextOptions) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const [edit, setEdit] = useState<{ text: string; tick: number } | null>(null);
  const original = useRef<number | null>(0);

  const hasNumeric = value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  const current = hasNumeric ? Number(value) : 0;
  const useGroup = group ?? (Boolean(format) || max === undefined || max >= 1000);
  const allowNeg = negative ?? min < 0;

  useLayoutEffect(() => {
    const pos = pendingCaretRef.current;
    if (pos === null) return;
    pendingCaretRef.current = null;
    const el = inputRef.current;
    if (el && document.activeElement === el) {
      try {
        el.setSelectionRange(pos, pos);
      } catch {
        // ignore when element cannot hold selection
      }
    }
  });

  const clamp = (n: number) => (max !== undefined ? Math.min(n, max) : n);
  const display =
    current !== 0 || (showZero && hasNumeric)
      ? format
        ? format(current)
        : useGroup
          ? groupDigits(current)
          : String(current)
      : "";

  return {
    ref: inputRef,
    type: "text" as const,
    inputMode: "decimal" as const,
    value: edit !== null ? edit.text : display,
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      const el = e.target;
      original.current = hasNumeric ? current : null;
      dirtyRef.current = false;
      const init =
        current !== 0 || (showZero && hasNumeric)
          ? useGroup
            ? groupDigits(current)
            : String(current)
          : "";
      setEdit({ text: init, tick: 0 });
      requestAnimationFrame(() => el.select());
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      dirtyRef.current = true;
      const res = typeNumber(e.target.value, e.target.selectionStart, {
        decimals,
        negative: allowNeg,
      });
      if (useGroup) {
        pendingCaretRef.current = res.caret;
        setEdit((prev) => ({ text: res.text, tick: (prev?.tick ?? 0) + 1 }));
      } else {
        setEdit((prev) => ({ text: res.value, tick: (prev?.tick ?? 0) + 1 }));
      }
      const n = parseNumberText(res.value, min);
      if (n !== null) onType(clamp(n));
    },
    onBlur: () => {
      if (edit !== null && dirtyRef.current) {
        const raw = cleanNumberText(edit.text, { decimals, negative: allowNeg });
        const r = resolveNumberBlur(raw, { original: original.current, min, max, nullable: !!onEmpty });
        if (r.action === "revert") (onRevert ?? onType)(r.value);
        else if (r.action === "set") {
          if (r.value === null) onEmpty?.();
          else onType(r.value);
        }
      }
      dirtyRef.current = false;
      setEdit(null);
    },
  };
}
