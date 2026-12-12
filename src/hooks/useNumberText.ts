"use client";

import { useRef, useState } from "react";
import { cleanNumberText, parseNumberText, resolveNumberBlur } from "@/lib/item-draft";

export interface UseNumberTextOptions {
  value: unknown;
  min?: number;
  max?: number;
  /** รูปแบบแสดงผลเมื่อไม่ได้โฟกัส (เช่น ใส่จุลภาคคั่นหลัก) */
  format?: (n: number) => string;
  /** แสดงเลข "0" แทนช่องว่างเมื่อค่าเป็น 0 (เหมาะกับ Stepper เช่น โอกาส 0%, ยืนราคา 0 วัน) */
  showZero?: boolean;
  onType: (n: number) => void;
  onRevert?: (original: number) => void;
  /** มีได้ = ช่องนี้ว่างได้: ลบจนว่างแล้วออกจากช่อง หรือผ่านช่องที่ว่างอยู่ จะเรียก onEmpty แทนการใส่ 0 */
  onEmpty?: () => void;
}

/**
 * ช่องตัวเลขอัจฉริยะมาตรฐานเดียวกับตารางสินค้า (DocumentItemsTable):
 * - โฟกัสแล้วเลือกทั้งช่อง พิมพ์ทับได้ทันที
 * - ลบจนว่างได้ระหว่างพิมพ์ (ไม่บังคับเด้ง 0 ใส่ระหว่างกำลังลบ)
 * - ออกจากช่องโดยว่างหรือต่ำกว่าค่าต่ำสุด = คืนค่าเดิมตอนเข้าโฟกัส (หรือค่าที่ onRevert กำหนด)
 *   ยกเว้นช่องที่ว่างได้ (มี onEmpty): ออกจากช่องโดยว่าง = ว่าง (ไม่กลายเป็น 0)
 * - ไม่รับค่าติดลบ และจัดรูปแบบตัวเลข (เช่น จุลภาค) อัตโนมัติเมื่อไม่ได้โฟกัส
 */
export function useNumberText({
  value,
  min = 0,
  max,
  format,
  showZero = false,
  onType,
  onRevert,
  onEmpty,
}: UseNumberTextOptions) {
  const [text, setText] = useState<string | null>(null);
  const original = useRef<number | null>(0);
  const hasNumeric = value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  const current = hasNumeric ? Number(value) : 0;

  const clamp = (n: number) => (max !== undefined ? Math.min(n, max) : n);
  const display =
    current !== 0 || (showZero && hasNumeric)
      ? format
        ? format(current)
        : String(current)
      : "";

  return {
    type: "text" as const,
    inputMode: "decimal" as const,
    value: text ?? display,
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      const el = e.target;
      original.current = hasNumeric ? current : null;
      setText(current !== 0 || (showZero && hasNumeric) ? String(current) : "");
      requestAnimationFrame(() => el.select());
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = cleanNumberText(e.target.value);
      setText(next);
      const n = parseNumberText(next, min);
      if (n !== null) onType(clamp(n));
    },
    onBlur: () => {
      if (text !== null) {
        const r = resolveNumberBlur(text, { original: original.current, min, max, nullable: !!onEmpty });
        if (r.action === "revert") (onRevert ?? onType)(r.value);
        else if (r.action === "set") {
          if (r.value === null) onEmpty?.();
          else onType(r.value);
        }
      }
      setText(null);
    },
  };
}
