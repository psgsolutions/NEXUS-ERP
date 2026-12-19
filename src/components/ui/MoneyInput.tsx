"use client";

import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import { PillInput, cn } from "./Base";
import { groupDigits, typeNumber, type NumberTypingOptions } from "@/lib/number-typing";

export interface MoneyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue" | "onChange">,
    NumberTypingOptions {
  /** ค่าตัวเลขหรือข้อความตัวเลข (ไม่มี ,) */
  value?: string | number | null;
  /** เรียกเมื่อผู้ใช้พิมพ์ ลบ หรือวาง — คืนข้อความตัวเลขที่ไม่มี , เสมอ */
  onValueChange?: (value: string) => void;
  /** รองรับรูปแบบ event เดิม — e.target.value จะเป็นค่าที่ไม่มี , เสมอ */
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

/**
 * ช่องกรอกจำนวนเงิน/ตัวเลขมาตรฐาน: ใส่ , คั่นหลักพันระหว่างพิมพ์และคงตำแหน่งเคอร์เซอร์
 * - หน้าตาและความสูงเท่า PillInput เดิม · ชิดขวา tabular-nums
 * - ส่งออกค่าที่ไม่มี , เสมอ เพื่อให้สูตรและการส่ง API คงเดิมทุกช่อง
 * - แสดงค่าจาก props ด้วย groupDigits() โดยไม่ตัดทศนิยมของค่าที่บันทึกไว้แล้ว
 * - ระหว่างโฟกัสไม่ทับข้อความที่พิมพ์ค้าง เช่น "12." หรือ "0.0"
 */
export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      value,
      onValueChange,
      onChange,
      onFocus,
      onBlur,
      decimals = 2,
      negative = false,
      className,
      ...rest
    },
    forwardedRef
  ) => {
    const innerRef = useRef<HTMLInputElement | null>(null);
    const setRefs = useCallback(
      (el: HTMLInputElement | null) => {
        innerRef.current = el;
        if (typeof forwardedRef === "function") forwardedRef(el);
        else if (forwardedRef) forwardedRef.current = el;
      },
      [forwardedRef]
    );

    const externalStr = value === null || value === undefined ? "" : String(value);
    const [edit, setEdit] = useState<{ text: string; tick: number } | null>(null);
    const focusedRef = useRef(false);
    const pendingCaretRef = useRef<number | null>(null);
    const lastPropRef = useRef(externalStr);
    const lastEmittedRef = useRef<string | null>(null);

    // ถ้าค่าจากภายนอกเปลี่ยนขณะโฟกัส (เช่น ปุ่มเติมยอดอัตโนมัติ/ดับเบิลคลิก) ให้ซิงก์ค่าที่แสดง
    // แต่ถ้าเป็นค่าที่สะท้อนกลับจากสิ่งที่ผู้ใช้เพิ่งพิมพ์ (เช่น พิมพ์ "12." แล้ว state แปลงเป็น 12) ให้คงข้อความค้างไว้
    useLayoutEffect(() => {
      if (externalStr === lastPropRef.current) return;
      lastPropRef.current = externalStr;
      if (!focusedRef.current) return;
      const emitted = lastEmittedRef.current;
      const matchesEmitted =
        emitted !== null &&
        (externalStr === emitted ||
          ((emitted === "" || emitted === "-") && externalStr === "0") ||
          (emitted !== "" && externalStr !== "" && Number(emitted) === Number(externalStr)));
      if (!matchesEmitted) {
        lastEmittedRef.current = null;
        setEdit({ text: groupDigits(externalStr), tick: 0 });
      }
    }, [externalStr]);

    // คืนตำแหน่งเคอร์เซอร์หลัง React วาดข้อความที่มี , ใหม่ เพื่อไม่ให้เคอร์เซอร์กระโดดไปท้ายช่อง
    useLayoutEffect(() => {
      const pos = pendingCaretRef.current;
      if (pos === null) return;
      pendingCaretRef.current = null;
      const el = innerRef.current;
      if (el && document.activeElement === el) {
        try {
          el.setSelectionRange(pos, pos);
        } catch {
          // บางเบราว์เซอร์ไม่รองรับเมื่อ input ถูก disabled ระหว่างเรนเดอร์
        }
      }
    });

    const shown = edit !== null ? edit.text : groupDigits(externalStr);

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
      focusedRef.current = true;
      lastPropRef.current = externalStr;
      lastEmittedRef.current = null;
      setEdit({ text: groupDigits(externalStr), tick: 0 });
      onFocus?.(e);
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      focusedRef.current = false;
      lastEmittedRef.current = null;
      setEdit(null);
      onBlur?.(e);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const res = typeNumber(e.target.value, e.target.selectionStart, { decimals, negative });
      pendingCaretRef.current = res.caret;
      lastEmittedRef.current = res.value;
      setEdit((prev) => ({ text: res.text, tick: (prev?.tick ?? 0) + 1 }));
      onValueChange?.(res.value);
      if (onChange) {
        const cleanTarget = new Proxy(e.target, {
          get(target, prop) {
            if (prop === "value") return res.value;
            const v = Reflect.get(target, prop, target);
            return typeof v === "function" ? v.bind(target) : v;
          },
        });
        onChange({ ...e, target: cleanTarget, currentTarget: cleanTarget } as React.ChangeEvent<HTMLInputElement>);
      }
    };

    return (
      <PillInput
        {...rest}
        ref={setRefs}
        type="text"
        inputMode="decimal"
        value={shown}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onChange={handleChange}
        className={cn("text-right font-mono tabular-nums", className)}
      />
    );
  }
);
MoneyInput.displayName = "MoneyInput";
