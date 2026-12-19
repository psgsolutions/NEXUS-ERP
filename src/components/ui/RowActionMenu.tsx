"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MoreVertical } from "lucide-react";
import { cn, PillButton } from "./Base";
import { FloatingLayer } from "./FloatingLayer";

export interface RowActionItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick?: () => void;
  href?: string;
  tone?: "default" | "teal" | "warning" | "danger";
  disabled?: boolean;
  title?: string;
  /** เส้นคั่นเหนือรายการนี้ */
  dividerBefore?: boolean;
}

export interface RowActionMenuProps {
  items: readonly (RowActionItem | null | undefined | false)[];
  label?: string;
  align?: "left" | "right";
  className?: string;
}

const TONE_CLASS: Record<NonNullable<RowActionItem["tone"]>, string> = {
  default: "text-white/85 hover:bg-white/[0.06] hover:text-white",
  teal: "text-nexus-teal hover:bg-nexus-teal/10",
  warning: "text-warning hover:bg-warning/10",
  danger: "text-danger hover:bg-danger/10",
};

/**
 * เมนูคำสั่งรองในแถวตาราง (Row Context Menu ⋮)
 * - ใช้ FloatingLayer (portal บน document.body) จึงไม่ถูกการ์ดหรือตารางตัดขอบ
 * - หยุดการส่งคลิกขึ้นไปยังแถวตาราง (ไม่ไปเปิดรายละเอียดแถวโดยไม่ตั้งใจ)
 * - รองรับ Escape และปุ่มลูกศรขึ้น/ลง
 */
export function RowActionMenu({
  items,
  label = "ตัวเลือกเพิ่มเติม",
  align = "right",
  className,
}: RowActionMenuProps) {
  const validItems = items.filter((item): item is RowActionItem => Boolean(item));
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<"first" | "last" | null>(null);

  const getMenuItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]):not([aria-disabled="true"])'
      ) || []
    );

  useEffect(() => {
    if (!open) {
      pendingFocusRef.current = null;
      return;
    }
    let frame = 0;
    const focusTarget = pendingFocusRef.current;
    if (focusTarget) {
      pendingFocusRef.current = null;
      const focusItem = () => {
        const nodes = getMenuItems();
        const el = focusTarget === "last" ? nodes[nodes.length - 1] : nodes[0];
        if (el) {
          el.focus();
          return true;
        }
        return false;
      };
      if (!focusItem()) {
        frame = requestAnimationFrame(() => {
          focusItem();
        });
      }
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.querySelector("button")?.focus();
      } else if (e.key === "Tab") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (validItems.length === 0) return null;

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const nodes = getMenuItems();
    if (!nodes.length) return;
    if (e.key === "Home") {
      nodes[0]?.focus();
      return;
    }
    if (e.key === "End") {
      nodes[nodes.length - 1]?.focus();
      return;
    }
    const idx = nodes.indexOf(document.activeElement as HTMLElement);
    const next =
      idx < 0
        ? e.key === "ArrowDown"
          ? 0
          : nodes.length - 1
        : e.key === "ArrowDown"
          ? (idx + 1) % nodes.length
          : (idx - 1 + nodes.length) % nodes.length;
    nodes[next]?.focus();
  };

  return (
    <div
      ref={triggerRef}
      data-row-action-menu=""
      onClick={(e) => e.stopPropagation()}
      className={cn("inline-flex items-center", className)}
    >
      <PillButton
        type="button"
        variant="glass"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            e.stopPropagation();
            if (!open) {
              pendingFocusRef.current = e.key === "ArrowUp" ? "last" : "first";
              setOpen(true);
            } else {
              const nodes = getMenuItems();
              (e.key === "ArrowUp" ? nodes[nodes.length - 1] : nodes[0])?.focus();
            }
          } else if (!open && (e.key === "Enter" || e.key === " ")) {
            pendingFocusRef.current = "first";
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (!open && e.detail === 0) {
            pendingFocusRef.current = "first";
          }
          setOpen((v) => !v);
        }}
        className="h-8 w-8 px-0 rounded-full text-white/70 hover:text-white"
      >
        <MoreVertical size={14} aria-hidden="true" />
      </PillButton>

      <FloatingLayer
        ref={menuRef}
        anchorRef={triggerRef}
        open={open}
        align={align}
        fit
        minWidth={184}
        maxHeight={320}
        className="rounded-2xl border border-white/15 bg-surface-1/95 backdrop-blur-xl shadow-2xl p-1.5"
      >
        <div
          role="menu"
          aria-label={label}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={handleMenuKeyDown}
          className="flex flex-col gap-0.5"
        >
          {validItems.map((item) => {
            const toneClass = TONE_CLASS[item.tone || "default"];
            const sharedClass = cn(
              "mi-focus flex items-center gap-2.5 w-full rounded-xl px-3 py-2 text-left text-[12px] font-semibold transition-colors whitespace-nowrap",
              toneClass,
              item.disabled && "opacity-40 pointer-events-none"
            );
            return (
              <React.Fragment key={item.key}>
                {item.dividerBefore && <div className="my-1 border-t border-white/10" role="separator" />}
                {item.href && !item.disabled ? (
                  <Link
                    href={item.href}
                    role="menuitem"
                    title={item.title}
                    onClick={() => setOpen(false)}
                    className={sharedClass}
                  >
                    {item.icon && <span className="shrink-0 inline-flex items-center">{item.icon}</span>}
                    <span>{item.label}</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    aria-disabled={item.disabled || undefined}
                    title={item.title}
                    onClick={() => {
                      if (item.disabled) return;
                      setOpen(false);
                      item.onClick?.();
                    }}
                    className={sharedClass}
                  >
                    {item.icon && <span className="shrink-0 inline-flex items-center">{item.icon}</span>}
                    <span>{item.label}</span>
                  </button>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </FloatingLayer>
    </div>
  );
}
