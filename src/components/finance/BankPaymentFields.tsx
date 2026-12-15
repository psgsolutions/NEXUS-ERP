"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { FormField, PillInput, PillSelect } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { ChoiceInput } from "@/components/ui/ChoiceInput";
import { THAI_BANKS } from "@/lib/choices";
import { normalizeAccountType } from "@/lib/payment-channels";

/** บัญชีธนาคาร / e-Wallet + ข้อมูลเช็คของเอกสารรับ/จ่ายเงิน (ใช้ในใบเสร็จ ใบสำคัญจ่าย คืนเงินลูกค้า และมัดจำ) */
export interface BankValue { bankAccountId: string; bankAccount: string; chequeNo: string; chequeDate: string; chequeBank: string }
export const emptyBank = (): BankValue => ({ bankAccountId: "", bankAccount: "", chequeNo: "", chequeDate: "", chequeBank: "" });

/** ตรวจก่อนส่ง: คืนข้อความผิดพลาด หรือ "" ถ้าครบ */
export function bankError(method: string, v: BankValue, purpose: string): string {
  if (method === "CASH") return "";
  if (method === "EWALLET") {
    if (!v.bankAccountId) return `กรุณาเลือกบัญชี e-Wallet ที่${purpose}`;
    return "";
  }
  if (!v.bankAccountId && !v.bankAccount.trim()) return `กรุณาเลือกบัญชีธนาคารที่${purpose}`;
  if (method === "CHEQUE" && !v.chequeNo.trim()) return "กรุณาระบุเลขที่เช็ค";
  if (method === "CHEQUE" && !v.chequeDate) return "กรุณาระบุวันที่หน้าเช็ค";
  return "";
}

export function bankPayload(method: string, v: BankValue) {
  if (method === "CASH") return {};
  return {
    bankAccountId: v.bankAccountId, bankAccount: method === "EWALLET" ? "" : v.bankAccount,
    ...(method === "CHEQUE" ? { chequeNo: v.chequeNo.trim(), chequeDate: v.chequeDate, chequeBank: v.chequeBank.trim() } : {}),
  };
}

export function BankPaymentFields({ method, value, onChange, purpose, chequeIncoming }: {
  method: string; value: BankValue; onChange: (v: BankValue) => void;
  /** เช่น "รับเงิน" / "จ่ายเงิน" / "คืนเงิน" */
  purpose: string;
  /** เช็ครับจากลูกค้า: ระบุธนาคารผู้ออกเช็ค */
  chequeIncoming?: boolean;
}) {
  const { companyId } = useAuth();
  const { data: accounts } = useRealtimeCollection<any>(companyId ? `companies/${companyId}/bank_accounts` : "");
  const isWallet = method === "EWALLET";
  const active = accounts
    .filter((a: any) => a.active !== false && (normalizeAccountType(a.accountType) === "EWALLET") === isWallet)
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name), "th"));

  // เปลี่ยนวิธีข้ามธนาคาร/e-Wallet -> ล้างบัญชีที่เลือกไว้ถ้าชนิดไม่ตรงกับวิธีใหม่
  useEffect(() => {
    if (method === "CASH" || !value.bankAccountId || accounts.length === 0) return;
    if (!active.some((a: any) => a.id === value.bankAccountId)) {
      onChange({ ...value, bankAccountId: "", bankAccount: "" });
    }
  }, [method, value.bankAccountId, accounts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (method === "CASH") return null;
  const set = (patch: Partial<BankValue>) => onChange({ ...value, ...patch });

  return (
    <>
      <FormField
        label={isWallet ? `บัญชี e-Wallet ที่${purpose}` : `บัญชีธนาคารที่${purpose}`}
        required
        hint={
          !isWallet && active.length === 0 ? (
            <>ยังไม่มีทะเบียนบัญชีธนาคาร · <Link href="/finance/subledgers?tab=bank" className="text-nexus-teal hover:underline">เพิ่มบัญชีธนาคาร</Link> เพื่อให้สมุดเงินฝากแยกตามบัญชีได้</>
          ) : undefined
        }
      >
        {active.length > 0 ? (
          <PillSelect usageKey={isWallet ? "ewallet-account" : "bank-account"} value={value.bankAccountId} onChange={(e) => set({ bankAccountId: e.target.value, bankAccount: "" })} className="w-full h-9 text-sm">
            <option value="">{isWallet ? "เลือกบัญชี e-Wallet..." : "เลือกบัญชีธนาคาร..."}</option>
            {active.map((a: any) => <option key={a.id} value={a.id}>{a.name} {a.accountNo}</option>)}
          </PillSelect>
        ) : isWallet ? (
          <div className="space-y-1">
            <PillSelect value="" onChange={() => {}} disabled className="w-full h-9 text-sm opacity-60">
              <option value="">ยังไม่มีบัญชี e-Wallet ในทะเบียน</option>
            </PillSelect>
            <p className="text-[11px] text-white/50 ml-1">
              ต้องเลือกจากทะเบียนบัญชี · <Link href="/finance/subledgers?tab=bank" className="text-nexus-teal hover:underline">เพิ่มบัญชี e-Wallet</Link> (ลงบัญชี 1114-00)
            </p>
          </div>
        ) : (
          <PillInput value={value.bankAccount} onChange={(e) => set({ bankAccount: e.target.value, bankAccountId: "" })} placeholder="เช่น กสิกรไทย 123-4-56789-0" className="w-full h-9 text-sm" />
        )}
      </FormField>
      {method === "CHEQUE" && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 xl:col-span-2">
          <FormField label="เลขที่เช็ค" required>
            <PillInput value={value.chequeNo} onChange={(e) => set({ chequeNo: e.target.value })} className="w-full h-9 text-sm font-mono" />
          </FormField>
          <FormField label="วันที่หน้าเช็ค" required>
            <PillInput type="date" value={value.chequeDate} onChange={(e) => set({ chequeDate: e.target.value })} className="w-full h-9 text-sm" />
          </FormField>
          <FormField label={chequeIncoming ? "ธนาคารผู้ออกเช็ค" : "ธนาคาร/สาขาของเช็ค"}>
            <ChoiceInput historyKey="finance.bankName" value={value.chequeBank} onChange={(v) => set({ chequeBank: v })} options={THAI_BANKS} placeholder={chequeIncoming ? "เช่น ไทยพาณิชย์ สาขาสีลม" : "ถ้ามี"} className="w-full" />
          </FormField>
        </div>
      )}
    </>
  );
}
