"use client";

import React, { useMemo } from "react";
import { SmartSelect } from "@/components/ui/SmartComponents";
import { mergeChoices } from "@/lib/choices";
import { useFieldHistory } from "@/components/ui/FieldHistory";

/**
 * ช่องเลือกค่ากลางมาตรฐาน: เลือกจากรายการ หรือพิมพ์เพิ่มเองได้
 * - เมื่อระบุ `historyKey` ระบบจะจำค่าที่พิมพ์ใหม่แยกเฉพาะผู้ใช้คนนี้เมื่อกดบันทึกเอกสารสำเร็จ
 * - รายการที่ผู้ใช้นี้เคยบันทึกไว้จะแสดงด้านบนพร้อมป้าย "เคยบันทึก" และค่าใหม่จะขึ้นแถบแจ้งชัดเจนก่อนบันทึก
 */
export function ChoiceInput({
  value,
  onChange,
  options,
  placeholder = "เลือกหรือพิมพ์เพิ่มเอง",
  disabled,
  className,
  inputClassName,
  dropdownClassName,
  historyKey,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<string | undefined | null>;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  dropdownClassName?: string;
  /** ชื่อช่องสำหรับจำค่าที่ผู้ใช้นี้เคยบันทึกไว้ใช้ครั้งหน้า (เช่น "quotation.projectName") */
  historyKey?: string;
}) {
  const history = useFieldHistory(historyKey, value);
  const list = useMemo(() => {
    const historySet = new Set(history.map((h) => h.trim().toLowerCase()).filter(Boolean));
    // แสดงค่าที่ผู้ใช้นี้เคยบันทึกไว้ก่อน (พร้อมป้าย "เคยบันทึก") ตามด้วยตัวเลือกตั้งต้น/จากระบบโดยไม่ซ้ำกัน
    return mergeChoices(history, options).map((v) => ({
      value: v,
      label: v,
      badge: historySet.has(v.trim().toLowerCase()) ? "เคยบันทึก" : undefined,
    }));
  }, [options, history]);

  return (
    <SmartSelect
      options={list}
      value={value || ""}
      onChange={onChange}
      allowCustom
      placeholder={placeholder}
      disabled={disabled}
      className={className}
      inputClassName={inputClassName}
      dropdownClassName={dropdownClassName}
      usageKey={historyKey}
      customBadgeLabel={historyKey ? "ค่าใหม่" : "พิมพ์เอง"}
      customBannerMessage={
        historyKey
          ? (typed) => `จะจำ "${typed}" ไว้ให้คุณเลือกใช้ครั้งหน้าเมื่อกดบันทึก`
          : (typed) => `ใช้ค่าที่พิมพ์เอง "${typed}"`
      }
    />
  );
}
