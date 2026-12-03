"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, Save } from "lucide-react";
import { Modal, PillButton, PillSelect } from "@/components/ui/Base";
import { useAuth } from "@/context/AuthContext";
import { IDLE_CHOICES, idleMinutes, isPosDevice, markActivity, setIdleMinutes } from "@/lib/session-guard";

const choiceLabel = (m: number) => (m === 0 ? "ไม่ออกอัตโนมัติ" : m < 60 ? `${m} นาที` : `${m / 60} ชั่วโมง`);

/** ตั้งเวลาออกจากระบบอัตโนมัติเมื่อไม่ใช้งาน — ของผู้ใช้คนนี้ บนเครื่องนี้ (เมนูผู้ใช้ › ความปลอดภัย) */
export function SecuritySettingsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const uid = user?.uid || "";
  const [minutes, setMinutes] = useState(30);
  const [pos, setPos] = useState(false);
  useEffect(() => { if (isOpen) { setMinutes(idleMinutes(uid)); setPos(isPosDevice()); } }, [isOpen, uid]);

  const save = () => {
    // นับเวลาใหม่ก่อน กันค่าที่สั้นลงทำให้หลุดทันทีที่บันทึก
    markActivity();
    setIdleMinutes(uid, minutes);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="ความปลอดภัย" maxWidth="max-w-[520px]">
      <div className="p-6 space-y-4" data-security-modal>
        <label className="block space-y-1">
          <span className="text-[12px] text-white/60">ออกจากระบบอัตโนมัติเมื่อไม่ใช้งาน</span>
          <PillSelect value={String(minutes)} onChange={(e) => setMinutes(Number(e.target.value))} className="h-9 w-full text-[14px]" aria-label="เวลาออกจากระบบอัตโนมัติ">
            {IDLE_CHOICES.map((m) => <option key={m} value={String(m)}>{choiceLabel(m)}{m === 30 ? " (ค่าเริ่มต้น)" : ""}</option>)}
          </PillSelect>
        </label>
        <p className="text-[12px] text-white/50">ใช้กับบัญชีของคุณบนเครื่องนี้เท่านั้น · เตือนก่อนออก 2 นาที · ปิดแท็บของระบบทุกแท็บแล้วยังต้องเข้าสู่ระบบใหม่เสมอ</p>
        {minutes === 0 && (
          <p className="flex gap-2 text-[12px] text-warning" data-security-warning>
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />ถ้าเปิดระบบทิ้งไว้ คนอื่นที่ใช้เครื่องนี้จะทำรายการในชื่อคุณได้ ไม่ควรปิดบนเครื่องที่ใช้ร่วมกัน
          </p>
        )}
        {pos && <p className="text-[12px] text-nexus-teal">เครื่องนี้ตั้งเป็นเครื่อง POS อยู่ จึงไม่ออกอัตโนมัติไม่ว่าจะเลือกค่าใด</p>}
        <div className="flex justify-end gap-2">
          <PillButton variant="glass" className="h-9 px-4 text-xs" onClick={onClose}>ยกเลิก</PillButton>
          <PillButton variant="primary" className="h-9 px-4 text-xs" onClick={save} data-security-save><Save size={13} /> บันทึก</PillButton>
        </div>
      </div>
    </Modal>
  );
}
