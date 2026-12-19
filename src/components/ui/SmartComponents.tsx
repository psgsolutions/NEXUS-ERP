"use client";

import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { FloatingLayer } from "./FloatingLayer";
import { OverflowTip, useOverflowTip } from "./OverflowTip";
import { cn, controlSize, inputSize, PillButton, PillInput, PillSelect, SignatureGlow } from "@/components/ui/Base";
import { useNumberText } from "@/hooks/useNumberText";
import { Search, Plus, ChevronDown, Minus, ChevronUp } from "lucide-react";
import { useChoiceUsage } from "@/hooks/useChoiceUsage";
import { useBump } from "@/hooks/useMicroInteractions";

export { PillSelect, SignatureGlow };

/** =========================================================================
 * 1. SmartSelect: Searchable Dropdown with Add New button
 * ========================================================================== */
interface SmartSelectOption {
  value: string;
  label: string;
  description?: string;
  /** ป้ายกำกับสั้นท้ายแถว (เช่น "เคยบันทึก") */
  badge?: string;
}

interface SmartSelectProps {
  options: SmartSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  allowCustom?: boolean;
  onCreateOption?: (newOption: string) => void;
  onAddNew?: () => void;
  addNewLabel?: string;
  disabled?: boolean;
  className?: string;
  /** คลาสของช่องกรอก (เช่น "h-9" ให้สูงเท่าช่องข้างเคียง) */
  inputClassName?: string;
  /** ชื่อช่องสำหรับจำรายการที่เลือกบ่อย (ไม่ใส่ = ใช้ placeholder) */
  usageKey?: string;
  /** ไม่ยกรายการที่เลือกบ่อยขึ้นบน (รายการที่ลำดับมีความหมาย) */
  noUsageSort?: boolean;
  /** คลาสของเมนูลอย (เช่น ขยายกว้างกว่าช่องเมื่อรายการมีรายละเอียดหลายส่วน) */
  dropdownClassName?: string;
  /** ข้อความป้ายสั้นในช่องเมื่อพิมพ์ค่าใหม่ที่ไม่อยู่ในรายการ */
  customBadgeLabel?: string;
  /** ข้อความแถบแจ้งด้านบนดรอปดาวน์เมื่อพิมพ์ค่าใหม่ */
  customBannerMessage?: (typed: string) => string;
}

/** แสดงตัวเลือกครั้งละไม่เกินเท่านี้ (รายการยาว เช่น สินค้า ให้พิมพ์ค้นต่อ) */
const MAX_SHOWN = 100;

export function SmartSelect({
  options,
  value,
  onChange,
  placeholder = "พิมพ์หรือเลือกข้อมูล...",
  searchable = true,
  allowCustom = true,
  onCreateOption,
  onAddNew,
  addNewLabel = "เพิ่มข้อมูลใหม่",
  disabled = false,
  className,
  inputClassName,
  usageKey,
  noUsageSort = false,
  dropdownClassName,
  customBadgeLabel = "รายการใหม่",
  customBannerMessage,
}: SmartSelectProps) {
  const usage = useChoiceUsage(usageKey || placeholder, noUsageSort);
  const [isOpen, setIsOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const initialValueRef = useRef<string>(value);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const floatingRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Fail-safe deduplication of options by value or label
  const uniqueOptions = useMemo(() => {
    const seenValues = new Set<string>();
    const seenLabels = new Set<string>();
    return options.filter((opt: SmartSelectOption) => {
      const v = opt.value || "";
      const l = opt.label?.trim() ? `${opt.label.trim()}|${opt.description || ""}`.toLowerCase() : "";
      if (v && seenValues.has(v)) return false;
      if (l && seenLabels.has(l)) return false;
      if (v) seenValues.add(v);
      if (l) seenLabels.add(l);
      return true;
    });
  }, [options]);

  const selectedOption = useMemo(() => {
    return uniqueOptions.find((opt: SmartSelectOption) => opt.value === value)
      || (value ? uniqueOptions.find((opt: SmartSelectOption) => opt.label.trim().toLowerCase() === value.trim().toLowerCase()) : undefined);
  }, [uniqueOptions, value]);

  useEffect(() => {
    if (!isFocused) {
      setSearchQuery(selectedOption ? selectedOption.label : (value || ""));
    }
  }, [value, selectedOption, isFocused]);

  useEffect(() => {
    if (isOpen) {
      initialValueRef.current = value;
    } else {
      setHighlightedIndex(-1);
    }
  }, [isOpen]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [searchQuery]);

  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && optionRefs.current[highlightedIndex]) {
      optionRefs.current[highlightedIndex]?.scrollIntoView({
        block: "nearest",
      });
    }
  }, [highlightedIndex, isOpen]);

  const commitValue = (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) {
      if (value) onChange("");
      setSearchQuery("");
      return;
    }

    const wanted = trimmed.toLowerCase();
    const matches = uniqueOptions.filter(
      (opt: SmartSelectOption) => opt.label.trim().toLowerCase() === wanted || opt.value.toLowerCase() === wanted
    );
    // ชื่อซ้ำกันได้ (เช่น หน่วยงานชื่อเดียวกัน): ที่เลือกอยู่ต้องคงเดิม และถ้ายังไม่ได้เลือก ช่องเลือกจากรายการต้องให้ผู้ใช้กดเลือกเอง
    const matchingOpt = matches.find((opt: SmartSelectOption) => opt.value === value) || (allowCustom || matches.length === 1 ? matches[0] : undefined);

    if (matchingOpt) {
      // ค่าเดิมไม่ต้องแจ้งซ้ำ: หลายหน้าล้างรายการที่กรอกไว้เมื่อค่าเปลี่ยน
      if (matchingOpt.value !== value) { usage.record(matchingOpt.value); onChange(matchingOpt.value); }
      setSearchQuery(matchingOpt.label);
    } else if (allowCustom) {
      if (onCreateOption) {
        onCreateOption(trimmed);
      } else {
        onChange(trimmed);
      }
      setSearchQuery(trimmed);
    } else {
      setSearchQuery(selectedOption ? selectedOption.label : "");
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const t = event.target as Node;
      // เมนูอยู่ในชั้นลอย (นอก container) จึงนับคลิกในชั้นลอยเป็นข้างในด้วย
      if (dropdownRef.current && !dropdownRef.current.contains(t) && !floatingRef.current?.contains(t)) {
        if (isOpen || isFocused) {
          commitValue(searchQuery);
          setIsOpen(false);
          setIsFocused(false);
        }
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [selectedOption, searchQuery, isOpen, isFocused, uniqueOptions, allowCustom, onCreateOption, onChange]);

  const isExistingOptionSelected = !!uniqueOptions.find((opt: SmartSelectOption) => opt.value === value);

  const isQueryMatchingSelectedLabel = !!(
    isExistingOptionSelected &&
    selectedOption &&
    searchQuery.trim().toLowerCase() === selectedOption.label.trim().toLowerCase()
  );

  // รายการที่ผู้ใช้คนนี้เลือกบ่อยขึ้นบนสุด (src/lib/choice-usage.ts) · ตอนค้นหาก็ยังอยู่บนในผลที่ตรง
  // eslint-disable-next-line react-hooks/exhaustive-deps -- usage.version แทนตัวนับการเลือก
  const ranked = useMemo(() => usage.rank(uniqueOptions, (o: SmartSelectOption) => o.value || ""), [uniqueOptions, usage.version]);
  const rankedOptions = ranked.items;
  const filteredOptions = useMemo(() => {
    if (!searchable) return rankedOptions;
    if (isQueryMatchingSelectedLabel || !searchQuery.trim()) return rankedOptions;
    const query = searchQuery.trim().toLowerCase();
    return rankedOptions.filter((opt: SmartSelectOption) =>
      opt.label.toLowerCase().includes(query) ||
      (opt.description && opt.description.toLowerCase().includes(query))
    );
  }, [searchable, isQueryMatchingSelectedLabel, searchQuery, rankedOptions]);
  const frequentEnd = filteredOptions === rankedOptions ? ranked.frequentEnd : -1;

  const isCustomTyped = useMemo(() => {
    if (!allowCustom) return false;
    const currentVal = (isFocused ? searchQuery : (selectedOption ? selectedOption.label : (value || searchQuery || ""))).trim();
    if (!currentVal) return false;
    const query = currentVal.toLowerCase();
    return !uniqueOptions.some(opt => opt.label.toLowerCase() === query || opt.value.toLowerCase() === query);
  }, [allowCustom, isFocused, searchQuery, selectedOption, value, uniqueOptions]);

  const handleSelect = (optValue: string) => {
    if (optValue !== value) usage.record(optValue);
    onChange(optValue);
    const chosen = uniqueOptions.find((o: SmartSelectOption) => o.value === optValue) || { value: optValue, label: optValue };
    setSearchQuery(chosen.label);
    setIsOpen(false);
    setIsFocused(false);
    setHighlightedIndex(-1);
  };

  const tip = useOverflowTip(inputRef as React.RefObject<HTMLElement | null>);
  const shownText = isFocused ? searchQuery : (selectedOption ? selectedOption.label : (value || searchQuery || ""));
  const hasClearable = !!(value || searchQuery) && !disabled;

  // ป้าย "ค่าใหม่" ขึ้นเฉพาะเมื่อข้อความและป้ายอยู่ในช่องได้ครบ ช่องแคบให้ข้อความก่อน (แถบในเมนูยังแจ้งว่าเป็นค่าใหม่)
  const badgeSpace = hasClearable ? 132 : 108;
  const [badgeFits, setBadgeFits] = useState(false);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!isCustomTyped || !el) return;
    const measure = () => {
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return;
      const style = getComputedStyle(el);
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      setBadgeFits(ctx.measureText(shownText).width + parseFloat(style.paddingLeft) + badgeSpace <= el.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isCustomTyped, shownText, badgeSpace]);
  const showBadge = isCustomTyped && badgeFits;

  return (
    <div className={cn("relative w-full", inputSize(className))} ref={dropdownRef}>
      {/* ชี้ช่องที่ข้อความยาวเกินช่อง → แสดงข้อความเต็ม */}
      <div
        data-has-tooltip
        data-smart-select=""
        data-filled={shownText ? "true" : "false"}
        data-open={isOpen ? "true" : "false"}
        className="relative w-full flex items-center group/select"
        onMouseEnter={tip.onMouseEnter}
        onMouseLeave={tip.onMouseLeave}
      >
        <PillInput
          ref={inputRef}
          type="text"
          disabled={disabled}
          placeholder={placeholder}
          value={shownText}
          onFocus={() => {
            setIsFocused(true);
            setIsOpen(true);
            const initText = selectedOption ? selectedOption.label : (value || "");
            setSearchQuery(initText);
            setTimeout(() => inputRef.current?.select(), 30);
          }}
          onChange={(e) => {
            const val = e.target.value;
            setSearchQuery(val);
            // เลือกจากรายการเท่านั้น: ข้อความที่กำลังพิมพ์ใช้กรอง ไม่ใช่ค่าที่เลือก (ลบจนว่าง = ล้างค่า)
            if (allowCustom || !val) onChange(val);
            if (!isOpen) setIsOpen(true);
          }}
          onBlur={() => {
            setTimeout(() => {
              if (
                document.activeElement !== inputRef.current &&
                (!dropdownRef.current || !dropdownRef.current.contains(document.activeElement)) &&
                !floatingRef.current?.contains(document.activeElement)
              ) {
                commitValue(searchQuery);
                setIsFocused(false);
                setIsOpen(false);
              }
            }, 150);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              if (!isOpen) {
                setIsOpen(true);
                setHighlightedIndex(0);
              } else {
                setHighlightedIndex((prev) => {
                  if (Math.min(filteredOptions.length, MAX_SHOWN) <= 0) return -1;
                  if (prev < 0 || prev >= Math.min(filteredOptions.length, MAX_SHOWN) - 1) return 0;
                  return prev + 1;
                });
              }
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              if (!isOpen) {
                setIsOpen(true);
                setHighlightedIndex(Math.min(filteredOptions.length, MAX_SHOWN) - 1);
              } else {
                setHighlightedIndex((prev) => {
                  if (Math.min(filteredOptions.length, MAX_SHOWN) <= 0) return -1;
                  if (prev <= 0) return Math.min(filteredOptions.length, MAX_SHOWN) - 1;
                  return prev - 1;
                });
              }
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (isOpen && highlightedIndex >= 0 && highlightedIndex < Math.min(filteredOptions.length, MAX_SHOWN)) {
                handleSelect(filteredOptions[highlightedIndex].value);
              } else {
                commitValue(searchQuery);
                setIsOpen(false);
                setIsFocused(false);
                setHighlightedIndex(-1);
              }
            } else if (e.key === "Escape") {
              e.preventDefault();
              const prevVal = initialValueRef.current;
              const restoredOpt = uniqueOptions.find((o) => o.value === prevVal || (prevVal && o.label.trim().toLowerCase() === prevVal.trim().toLowerCase()));
              const restoredText = restoredOpt ? restoredOpt.label : prevVal;
              setSearchQuery(restoredText);
              if (prevVal !== value) onChange(prevVal);
              setIsOpen(false);
              setIsFocused(false);
              setHighlightedIndex(-1);
              inputRef.current?.blur();
            }
          }}
          className={cn(
            "w-full h-8 pl-3 pr-7 rounded-full bg-white/5 border border-white/10",
            "text-[14px] font-medium transition-all duration-200",
            !value && !isFocused && "text-white/30 font-normal",
            (value || isFocused) && "text-white font-semibold",
            showBadge
              ? (hasClearable ? "pr-[132px]" : "pr-[108px]")
              : hasClearable && (isFocused || isOpen ? "pr-12" : "group-hover/select:pr-12"),
            isOpen && "border-nexus-teal ring-1 ring-nexus-teal/50 shadow-neon-teal bg-black/40",
            disabled && "opacity-50 cursor-not-allowed pointer-events-none",
            inputClassName
          )}
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 z-10">
          {showBadge && (
            <span
              title={customBannerMessage ? customBannerMessage(shownText.trim()) : `จะสร้าง "${shownText.trim()}" เป็นรายการใหม่เมื่อกดบันทึก`}
              className="text-[11px] leading-none px-2 py-0.5 rounded-full bg-nexus-teal/20 text-nexus-teal border border-nexus-teal/40 font-semibold whitespace-nowrap shrink-0"
            >
              {customBadgeLabel}
            </span>
          )}
          {hasClearable && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange("");
                setSearchQuery("");
                setIsOpen(false);
                setIsFocused(false);
              }}
              className={cn(
                "text-white/50 hover:text-white transition-opacity p-0.5 rounded-full bg-surface-2/85",
                isFocused || isOpen
                  ? "opacity-100 pointer-events-auto"
                  : "opacity-0 pointer-events-none group-hover/select:opacity-100 group-hover/select:pointer-events-auto"
              )}
              title="ล้างข้อมูล"
              aria-label="ล้างข้อมูล"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            data-select-chevron=""
            onClick={() => {
              if (isOpen) {
                commitValue(searchQuery);
                setIsOpen(false);
                setIsFocused(false);
              } else {
                inputRef.current?.focus();
              }
            }}
            className="text-white/40 hover:text-white transition-all p-0.5"
            aria-label="เปิดรายการตัวเลือก"
          >
            <ChevronDown size={14} className={cn("transition-transform duration-200", isOpen && "rotate-180 text-nexus-teal")} />
          </button>
        </div>
      </div>

      <FloatingLayer
        ref={floatingRef}
        anchorRef={dropdownRef}
        open={isOpen}
        fit
        gap={4}
        maxHeight={360}
        className={cn(
          "bg-surface-2/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-[0_30px_60px_-15px_rgba(0,0,0,0.9)] flex flex-col p-1.5",
          dropdownClassName
        )}
      >
          {isCustomTyped && (
            <div className="px-3 py-2 text-[12px] font-semibold text-nexus-teal bg-nexus-teal/15 border border-nexus-teal/35 backdrop-blur-md rounded-xl flex items-center justify-between mb-1">
              <span>
                {customBannerMessage
                  ? customBannerMessage((isFocused ? searchQuery : (selectedOption ? selectedOption.label : (value || searchQuery || ""))).trim())
                  : `จะสร้าง "${(isFocused ? searchQuery : (selectedOption ? selectedOption.label : (value || searchQuery || ""))).trim()}" เป็นรายการใหม่เมื่อกดบันทึก`}
              </span>
            </div>
          )}
          <div className="max-h-[260px] overflow-y-auto custom-scrollbar divide-y divide-white/10 p-0.5">
            {filteredOptions.length === 0 ? (
              // พิมพ์ชื่อใหม่: แสดงแค่แถบแจ้งด้านบนแถบเดียว (ไม่ซ้ำ)
              isCustomTyped ? null : <div className="p-3 text-center text-xs text-white/40 font-semibold">ไม่พบข้อมูลที่ค้นหา</div>
            ) : (
              filteredOptions.slice(0, MAX_SHOWN).map((opt: SmartSelectOption, index: number) => (
                <button
                  key={opt.value}
                  type="button"
                  ref={(el) => { optionRefs.current[index] = el; }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(opt.value);
                  }}
                  className={cn(
                    "w-full text-left px-3 py-2 rounded-xl text-[12px] transition-colors flex flex-col gap-0.5 border my-0.5 first:mt-0 last:mb-0",
                    highlightedIndex === index
                      ? "bg-white/15 border-nexus-teal/60 text-white font-bold ring-1 ring-nexus-teal/40 shadow-neon-teal"
                      : value === opt.value
                        ? "bg-nexus-teal/20 border-nexus-teal/30 text-nexus-teal font-bold"
                        : "border-transparent text-white/85 hover:bg-nexus-teal/15",
                    index === frequentEnd && index < Math.min(filteredOptions.length, MAX_SHOWN) - 1 && "mb-1.5 relative after:content-[''] after:absolute after:left-3 after:right-3 after:-bottom-1 after:h-px after:bg-white/15"
                  )}
                >
                  <span className="font-bold flex items-start justify-between gap-2 w-full min-w-0">
                    <span className="flex-1 min-w-0 break-words leading-snug">{opt.label}</span>
                    <span className="flex items-center gap-1 shrink-0">
                      {opt.badge && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/[0.06] text-white/60 border border-white/10 whitespace-nowrap">
                          {opt.badge}
                        </span>
                      )}
                      {value === opt.value && <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-nexus-teal/20 text-nexus-teal whitespace-nowrap">เลือกอยู่</span>}
                    </span>
                  </span>
                  {opt.description && (
                    <span className="text-[11px] text-white/55 font-normal line-clamp-1 leading-snug font-mono" title={opt.description}>{opt.description}</span>
                  )}
                </button>
              ))
            )}
            {filteredOptions.length > MAX_SHOWN && <div className="p-2 text-center text-[11px] text-white/40">แสดง {MAX_SHOWN} จาก {filteredOptions.length.toLocaleString("th-TH")} รายการ พิมพ์เพื่อค้นหา</div>}
          </div>

          {onAddNew && (
            <div className="p-2 border-t border-white/10 bg-surface-0">
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setIsOpen(false);
                  setIsFocused(false);
                  onAddNew();
                }}
                className={controlSize("w-full h-8 flex items-center justify-center gap-2 text-xs font-bold text-nexus-teal bg-nexus-teal/10 rounded-full border border-nexus-teal/20 hover:bg-nexus-teal/30 hover:text-white transition-colors")}
              >
                <Plus size={14} /> {addNewLabel}
              </button>
            </div>
          )}
      </FloatingLayer>
      <OverflowTip anchorRef={dropdownRef} open={tip.show && !isOpen} text={String(shownText || "")} />
    </div>
  );
}

/** =========================================================================
 * SciFiDropdownPortal: A reusable component to render dropdowns outside their containers
 * ========================================================================== */
interface SciFiDropdownPortalProps {
  trigger: React.ReactNode;
  children: React.ReactNode;
  isOpen: boolean;
  onClose: () => void;
  align?: "left" | "right";
  className?: string;
}

export function SciFiDropdownPortal({
  trigger,
  children,
  isOpen,
  onClose,
  align = "left",
  className,
}: SciFiDropdownPortalProps) {
  const triggerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const t = event.target as Node;
      if (isOpen && !dropdownRef.current?.contains(t) && !triggerRef.current?.contains(t)) {
        onClose();
      }
    };
    if (isOpen) document.addEventListener("mousedown", handleClickOutside, { capture: true });
    return () => document.removeEventListener("mousedown", handleClickOutside, { capture: true });
  }, [isOpen, onClose]);

  return (
    <>
      <div ref={triggerRef} className="w-full">
        {trigger}
      </div>
      <FloatingLayer
        ref={dropdownRef}
        anchorRef={triggerRef}
        open={isOpen}
        align={align}
        matchWidth={false}
        maxHeight={420}
        className={cn(
          "rounded-xl flex flex-col bg-surface-1 border border-white/10 shadow-[0_30px_60px_-15px_rgba(0,0,0,0.8)]",
          className
        )}
      >
        {children}
      </FloatingLayer>
    </>
  );
}

/** =========================================================================
 * 2. NumberInput: Stepper with formatting and font-mono
 * ========================================================================== */
interface NumberInputProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  className?: string;
  formatCurrency?: boolean;
}

export function NumberInput({
  value,
  onChange,
  min = 0,
  max = 999999999,
  step = 1,
  disabled = false,
  className,
  formatCurrency = false
}: NumberInputProps) {
  
  const [isFocused, setIsFocused] = useState(false);
  const [localValue, setLocalValue] = useState(value.toString());

  // Sync prop value to local value when not typing
  useEffect(() => {
    if (!isFocused) {
      setLocalValue(value.toString());
    }
  }, [value, isFocused]);

  const handleIncrement = () => {
    if (disabled) return;
    const nextVal = Math.min(value + step, max);
    onChange(nextVal);
  };

  const handleDecrement = () => {
    if (disabled) return;
    const nextVal = Math.max(value - step, min);
    onChange(nextVal);
  };

  const handleBlur = () => {
    setIsFocused(false);
    let parsed = parseFloat(localValue);
    if (isNaN(parsed)) parsed = min;
    parsed = Math.max(min, Math.min(parsed, max));
    onChange(parsed);
    setLocalValue(parsed.toString());
  };

  const displayValue = isFocused 
    ? localValue 
    : (formatCurrency ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : value.toLocaleString('en-US'));

  return (
    <div className={cn(
      "relative flex items-center h-8 bg-black/20 border border-white/20 rounded-full px-1 overflow-hidden group/stepper transition-colors",
      isFocused && "border-nexus-teal ring-1 ring-nexus-teal/50 shadow-neon-teal",
      disabled && "opacity-50 pointer-events-none",
      className
    )}>
      <input
        type="text"
        value={displayValue}
        onChange={(e) => setLocalValue(e.target.value.replace(/[^\d.-]/g, ''))}
        onFocus={(e) => {
          setIsFocused(true);
          const el = e.target;
          setTimeout(() => el.select(), 0);
        }}
        onBlur={handleBlur}
        disabled={disabled}
        className="flex-1 w-full h-full bg-transparent border-none text-center text-[12px] font-mono font-bold text-white focus:outline-none px-2"
      />
      
      {!disabled && (
        <div className="absolute right-1 top-0 bottom-0 flex flex-col justify-center items-center w-5 opacity-0 group-hover/stepper:opacity-100 transition-opacity">
          <button 
            type="button" 
            onClick={handleIncrement}
            className="h-1/2 w-full flex items-end justify-center text-white/40 hover:text-nexus-teal transition-colors pb-0.5"
          >
            <ChevronUp size={12} strokeWidth={3} />
          </button>
          <button 
            type="button" 
            onClick={handleDecrement}
            className="h-1/2 w-full flex items-start justify-center text-white/40 hover:text-nexus-teal transition-colors pt-0.5"
          >
            <ChevronDown size={12} strokeWidth={3} />
          </button>
        </div>
      )}
    </div>
  );
}

/** =========================================================================
 * 2.5 StepperInput: ช่องตัวเลขพร้อมปุ่มเพิ่ม/ลดแนวตั้งแบบกะทัดรัด (มาตรฐานเดียวกับตารางสินค้า)
 * ========================================================================== */
export function StepperInput({ 
  value, 
  onChange, 
  className = "", 
  min, 
  max, 
  step,
  onKeyDown,
  autoFocus,
  suffix,
  placeholder,
  disabled = false,
  format,
}: { 
  value?: number | null, 
  onChange: (v: any) => void, 
  className?: string, 
  min?: number, 
  max?: number, 
  step?: number,
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void,
  autoFocus?: boolean,
  suffix?: string,
  placeholder?: string,
  disabled?: boolean,
  format?: (n: number) => string,
}) {
  const field = useNumberText({
    value,
    min: min ?? 0,
    max,
    format,
    showZero: value !== null && value !== undefined,
    onType: onChange,
    onRevert: onChange,
    // ช่องว่างได้เหมือนเดิม: ลบจนว่างหรือผ่านช่องที่ว่างอยู่ = null ไม่ใช่ 0
    onEmpty: () => onChange(null),
  });
  const bumped = useBump(value ?? "");
  return (
    <div
      data-stepper-input=""
      data-filled={value !== null && value !== undefined ? "true" : "false"}
      data-disabled={disabled ? "true" : undefined}
      className={cn(
        "nexus-input flex items-center gap-1 group/stepper w-full h-[var(--control-h-sm)] pl-2.5 pr-1 rounded-full bg-white/[0.03] border border-white/10 focus-within:border-nexus-teal/40 focus-within:bg-white/[0.06] transition-colors",
        disabled && "opacity-50"
      )}
    >
      {/* className ของผู้เรียก (สี/การจัดแนว เช่น text-danger, text-right) ใส่ที่ช่องกรอก ให้ทับค่าเริ่มต้น text-white/text-center ได้ */}
      <input
        {...field}
        type="text"
        disabled={disabled}
        placeholder={placeholder}
        onKeyDown={onKeyDown}
        autoFocus={autoFocus}
        className={cn(
          "flex-1 min-w-0 h-full bg-transparent text-white font-mono tabular-nums text-center text-[12px] leading-[1.9] focus:outline-none disabled:cursor-not-allowed",
          bumped && "mi-num-bump",
          className
        )}
      />
      {suffix && (
        <span className="shrink-0 text-[11px] font-bold text-white/45 font-sans whitespace-nowrap select-none">
          {suffix}
        </span>
      )}
      {!disabled && (
        <div className="shrink-0 flex flex-col items-center justify-between w-4 h-[calc(100%-4px)] opacity-0 group-hover/stepper:opacity-100 group-focus-within/stepper:opacity-100 transition-opacity bg-black/40 rounded-full overflow-hidden border border-white/10">
          <button 
            type="button"
            onClick={() => {
              const current = Number(value) || 0;
              const inc = step ?? 1;
              const next = Math.min(Number((current + inc).toFixed(4)), max ?? Infinity);
              onChange(next);
            }} 
            className="mi-press mi-focus w-full h-1/2 flex items-center justify-center text-nexus-teal hover:text-white hover:bg-nexus-teal/20"
            tabIndex={-1}
            aria-label="เพิ่มค่า"
          >
            <ChevronUp size={9} strokeWidth={3} />
          </button>
          <button 
            type="button"
            onClick={() => {
              const current = Number(value) || 0;
              const dec = step ?? 1;
              const next = Math.max(min ?? 0, Number((current - dec).toFixed(4)));
              onChange(next);
            }} 
            className="mi-press mi-focus w-full h-1/2 flex items-center justify-center text-nexus-teal hover:text-white hover:bg-nexus-teal/20"
            tabIndex={-1}
            aria-label="ลดค่า"
          >
            <ChevronDown size={9} strokeWidth={3} />
          </button>
        </div>
      )}
    </div>
  );
}

/** =========================================================================
 * 2.6 DiscountInput: ช่องส่วนลดรวมปุ่มสลับ % / ฿ ในแคปซูลเดียว (เหมือนคอลัมน์ส่วนลดในตารางสินค้า)
 * ========================================================================== */
export function DiscountInput({
  type,
  value,
  onTypeChange,
  onValueChange,
  disabled = false,
  className,
}: {
  type: "PERCENT" | "AMOUNT";
  value: number;
  onTypeChange: (next: "PERCENT" | "AMOUNT") => void;
  onValueChange: (next: number) => void;
  disabled?: boolean;
  className?: string;
}) {
  const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const field = useNumberText({
    value,
    min: 0,
    max: type === "PERCENT" ? 100 : undefined,
    format: type === "AMOUNT" ? money : undefined,
    onType: onValueChange,
    onRevert: () => onValueChange(0),
  });
  return (
    <div
      data-discount-input=""
      data-filled={value > 0 ? "true" : "false"}
      className={cn(
        "flex items-center w-full h-[max(var(--control-h-sm),30px)] border border-white/15 bg-black/20 rounded-full p-0.5 transition-colors hover:border-white/30 focus-within:border-nexus-teal focus-within:bg-white/[0.04] group/discount",
        disabled && "opacity-50 pointer-events-none",
        className
      )}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => onTypeChange(type === "AMOUNT" ? "PERCENT" : "AMOUNT")}
        className={cn(
          "w-6 h-6 rounded-full text-[12px] font-black flex items-center justify-center transition-colors shrink-0",
          "bg-nexus-teal/15 hover:bg-nexus-teal/30 text-nexus-teal"
        )}
        title="สลับประเภทส่วนลด (% หรือ บาท)"
        aria-label="สลับประเภทส่วนลด"
      >
        {type === "AMOUNT" ? "฿" : "%"}
      </button>
      <input
        {...field}
        disabled={disabled}
        placeholder={type === "AMOUNT" ? "0.00" : "0"}
        className="w-full min-w-0 h-full bg-transparent text-right font-mono text-[12px] font-bold text-nexus-teal px-2.5 focus:outline-none"
      />
    </div>
  );
}

/** =========================================================================
 * 3. SmartTable: Enterprise Responsive Table with right-aligned numbers
 * ========================================================================== */
export interface SmartTableColumn<T> {
  id: string;
  header: string | React.ReactNode;
  accessorKey?: keyof T;
  cell?: (row: T, index: number) => React.ReactNode;
  width?: string;
  align?: "left" | "center" | "right";
  isNumeric?: boolean; // Auto-aligns right and uses font-mono
}

interface SmartTableProps<T> {
  data: T[];
  columns: SmartTableColumn<T>[];
  onRowClick?: (row: T) => void;
  emptyMessage?: string;
  className?: string;
  itemsPerPage?: number;
}

export function SmartTable<T extends Record<string, any>>({ 
  data, 
  columns, 
  onRowClick,
  emptyMessage = "ไม่มีข้อมูล",
  className,
  itemsPerPage = 10
}: SmartTableProps<T>) {
  
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  // Filter data based on search term
  const filteredData = React.useMemo(() => {
    if (!searchTerm) return data;
    const lowerSearch = searchTerm.toLowerCase();
    return data.filter(row => 
      Object.values(row).some(val => 
        String(val).toLowerCase().includes(lowerSearch)
      )
    );
  }, [data, searchTerm]);

  // Calculate pagination
  const totalItems = filteredData.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
  
  // Ensure current page is valid
  React.useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [totalPages, currentPage]);

  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, totalItems);
  const currentData = filteredData.slice(startIndex, endIndex);

  return (
    <div className={cn("w-full overflow-hidden rounded-2xl border border-white/10 bg-surface-0 flex flex-col", className)}>
      {/* Search Header */}
      <div className="p-4 border-b border-white/10 flex items-center bg-black/20">
        <div className="relative w-full max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
          <input
            type="text"
            placeholder="ค้นหาข้อมูล..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1); // Reset to page 1 on search
            }}
            className="w-full h-8 pl-10 pr-4 bg-white/5 border border-white/10 rounded-full text-[12px] text-white placeholder-white/40 focus:outline-none focus:border-nexus-blue"
          />
        </div>
      </div>

      <div className="w-full overflow-x-auto custom-scrollbar flex-1">
        <table className="w-full text-left border-collapse min-w-max">
          <thead>
            <tr className="bg-white/5 border-b border-white/10">
              {columns.map((col) => (
                <th 
                  key={col.id} 
                  className={cn(
                    "px-4 py-3 text-xs font-black text-white/60 uppercase tracking-widest",
                    (col.align === "right" || col.isNumeric) && "text-right",
                    col.align === "center" && "text-center",
                    col.isNumeric && "font-mono",
                    col.width === "full" ? "w-full" : (!col.width && "w-px whitespace-nowrap")
                  )}
                  style={col.width && col.width !== "full" ? { width: col.width } : undefined}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {currentData.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center text-white/40 text-[12px]">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              currentData.map((row, rowIndex) => (
                <tr 
                  key={rowIndex}
                  onClick={() => onRowClick?.(row)}
                  className={cn(
                    "group transition-colors",
                    rowIndex % 2 === 0 ? "bg-transparent" : "bg-white/[0.02]",
                    onRowClick && "cursor-pointer hover:bg-nexus-teal/10"
                  )}
                >
                  {columns.map((col) => {
                    const alignmentClass = 
                      (col.align === "right" || col.isNumeric) ? "text-right" : 
                      col.align === "center" ? "text-center" : "text-left";
                    
                    const cellValue = col.cell 
                      ? col.cell(row, rowIndex)
                      : col.accessorKey ? String(row[col.accessorKey] || "") : "";

                    return (
                      <td 
                        key={col.id} 
                        className={cn(
                          "px-4 py-3 text-[12px] text-white/90",
                          alignmentClass,
                          col.isNumeric && "font-mono",
                          onRowClick && "group-hover:text-white",
                          col.width === "full" ? "w-full break-words" : (!col.width && "w-px whitespace-nowrap")
                        )}
                      >
                        {cellValue}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination & Summary */}
      <div className="px-6 py-4 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 bg-black/40">
        <p className="text-xs text-slate-400 font-medium tracking-wide">
          แสดง {totalItems === 0 ? 0 : startIndex + 1}-{endIndex} จาก {totalItems} รายการ
        </p>
        
        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <button
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              className="px-3 py-1.5 text-xs font-bold rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-white"
            >
              ก่อนหน้า
            </button>
            <span className="text-xs text-white/60 font-mono font-black px-2">
              {currentPage} / {totalPages}
            </span>
            <button
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              className="px-3 py-1.5 text-xs font-bold rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-white"
            >
              ถัดไป
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
