"use client";

import React, { useState, useEffect } from "react";
import { 
  ArrowLeftRight, 
  Package, 
  ShieldCheck, 
  MapPin,
  X,
  Search
} from "lucide-react";
import { 
  PillButton, 
  PillInput, 
  PillSelect, 
  Modal, 
  FormCard,
  FormField,
  ReadonlyFieldValue,
} from "@/components/ui/Base";
import { useInventory } from "@/hooks/useInventory";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useSystemDialog } from "@/context/DialogContext";
import { cn } from "@/lib/utils";
import { SmartSelect } from "@/components/ui/SmartComponents";
import { productBaseUnit, unitsEnabled } from "@/lib/product-units";
import { onHandText } from "@/lib/stock-pieces";

interface StockTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (data: any) => Promise<void> | void;
}

export function StockTransferModal({ isOpen, onClose, onConfirm }: StockTransferModalProps) {
  const { showAlert, showConfirm } = useSystemDialog();
  const settings = useCompanySettings();

  const { products } = useInventory();
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({
    fromWarehouse: "MAIN",
    toWarehouse: "RAYONG",
    requester: "Kriangkrai M.",
    reason: "Stock Replenishment",
    productId: "",
    qty: 1
  });

  const selectedProduct = products.find(p => p.id === formData.productId);
  const selectedStock = selectedProduct
    ? onHandText(selectedProduct, settings.locale)
    : null;
  const selectedBaseUnit = selectedProduct
    ? (unitsEnabled(selectedProduct) ? productBaseUnit(selectedProduct) : (selectedProduct.unit || productBaseUnit(selectedProduct)))
    : "";

  useEffect(() => {
    if (isOpen && products.length > 0) {
      setFormData(prev => ({
        ...prev,
        productId: products[0]?.id || ""
      }));
    }
  }, [isOpen, products]);

  const handleConfirm = async () => {
    if (!formData.productId) return void showAlert("กรุณาเลือกพัสดุ");
    if (formData.qty <= 0) return void showAlert("จำนวนต้องมากกว่า 0");
    if (formData.fromWarehouse === formData.toWarehouse) return void showAlert("คลังต้นทางและปลายทางต้องไม่เหมือนกัน");
    
    if (selectedProduct && (selectedProduct.stockStatus?.onHand || 0) < formData.qty) {
      const st = onHandText(selectedProduct, settings.locale);
      return void showAlert(`สต็อกไม่เพียงพอในคลังต้นทาง (คงเหลือ: ${st.baseText ? `${st.text} / ${st.baseText}` : st.text})`);
    }

    setIsSaving(true);
    try {
      await onConfirm(formData);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal 
      isOpen={isOpen} 
      onClose={onClose} 
      title="ระบบโอนย้ายพัสดุระหว่างคลัง"
      maxWidth="max-w-[1600px]"
    >
      <div className="flex h-full divide-x divide-white/5 bg-surface-0">
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 custom-scrollbar">
          <div className="max-w-4xl mx-auto space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <FormCard title="1. เส้นทางการโอนย้าย" icon={<MapPin size={15} />} accent="blue">
                <div className="grid grid-cols-2 gap-3.5">
                  <FormField label="คลังต้นทาง">
                    <PillSelect 
                      usageKey="transfer-from"
                      value={formData.fromWarehouse}
                      onChange={(e) => setFormData({...formData, fromWarehouse: e.target.value})}
                      className="w-full h-9 text-danger"
                    >
                      <option value="MAIN">คลังสินค้าหลัก</option>
                      <option value="RAYONG">คลังหน้างาน (ระยอง)</option>
                    </PillSelect>
                  </FormField>
                  <FormField label="คลังปลายทาง">
                    <PillSelect 
                      usageKey="transfer-to"
                      value={formData.toWarehouse}
                      onChange={(e) => setFormData({...formData, toWarehouse: e.target.value})}
                      className="w-full h-9 text-nexus-teal"
                    >
                      <option value="RAYONG">คลังหน้างาน (ระยอง)</option>
                      <option value="MAIN">คลังสินค้าหลัก</option>
                    </PillSelect>
                  </FormField>
                </div>
                <FormField label="ผู้ทำรายการ">
                  <PillSelect 
                    usageKey="transfer-requester"
                    value={formData.requester}
                    onChange={(e) => setFormData({...formData, requester: e.target.value})}
                    className="w-full h-9"
                  >
                    <option value="Kriangkrai M.">เกรียงไกร ม.</option>
                    <option value="Somchai J.">สมชาย จ.</option>
                  </PillSelect>
                </FormField>
                <FormField label="วัตถุประสงค์">
                  <PillSelect 
                    usageKey="transfer-reason"
                    value={formData.reason}
                    onChange={(e) => setFormData({...formData, reason: e.target.value})}
                    className="w-full h-9"
                  >
                    <option value="Stock Replenishment">เติมสต็อกสินค้า</option>
                    <option value="Site Installation">เบิกใช้หน้างาน</option>
                    <option value="RMA / Return">ส่งคืน / เคลมสินค้า</option>
                  </PillSelect>
                </FormField>
              </FormCard>

              <FormCard title="2. รายการพัสดุ" icon={<Package size={15} />}>
                <FormField label="เลือกพัสดุ">
                  <SmartSelect allowCustom={false} inputClassName="h-9" value={formData.productId} onChange={(v) => setFormData({...formData, productId: v})} placeholder="พิมพ์ชื่อหรือรหัสพัสดุ" options={products.map(p => ({ value: p.id, label: `${p.name} (${p.sku})` }))} />
                </FormField>
                
                <div className="space-y-2.5 pt-1">
                  <p className="text-[11px] font-semibold text-white/45">รายละเอียดการโอน</p>
                  {selectedProduct && (
                    <div className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <p className="text-[14px] font-semibold text-white truncate">{selectedProduct.name}</p>
                        <p
                          className="text-[11px] text-white/45 font-medium break-words"
                          title={selectedStock ? (selectedStock.baseText ? `${selectedStock.text} (${selectedStock.baseText})` : selectedStock.text) : undefined}
                        >
                          คงเหลือในคลัง:{" "}
                          <span className="text-nexus-teal font-semibold mono-numbers">{selectedStock?.text}</span>
                          {selectedStock?.baseText && (
                            <span className="text-white/35 ml-1.5 mono-numbers">({selectedStock.baseText})</span>
                          )}
                        </p>
                      </div>
                      <FormField label="จำนวน" unit={selectedBaseUnit ? `(${selectedBaseUnit})` : undefined} className="w-28 shrink-0">
                        <PillInput 
                          type="number" 
                          value={formData.qty}
                          onChange={(e) => setFormData({...formData, qty: Number(e.target.value)})}
                          placeholder="0" 
                          className="w-full h-9 text-center font-mono font-bold" 
                        />
                      </FormField>
                    </div>
                  )}
                </div>
              </FormCard>
            </div>
          </div>
        </div>

        <div className="w-[340px] bg-surface-1 p-6 flex flex-col border-l border-white/5 overflow-y-auto custom-scrollbar">
          <div className="flex-1 space-y-5">
            <FormCard title="สรุปและตรวจสอบสิทธิ์" accent="blue" cleanForm={false}>
              <FormField label="สถานะการโอน">
                <ReadonlyFieldValue className="text-nexus-teal">พร้อมโอนย้าย</ReadonlyFieldValue>
              </FormField>
              <FormField label="ลำดับความสำคัญ">
                <ReadonlyFieldValue>ปกติ</ReadonlyFieldValue>
              </FormField>
            </FormCard>

            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5">
              <p className="text-[12px] text-white/55 leading-relaxed">
                รายการจะถูกจองชั่วคราวในคลังต้นทางทันทีที่กดยืนยัน และจะตัดสต็อกจริงเมื่อคลังปลายทางกดยืนยันการรับ
              </p>
            </div>
          </div>

          <div className="space-y-2.5 pt-4 border-t border-white/5">
            <PillButton 
              variant="confirm"
              className={cn("w-full h-9 text-xs font-bold", isSaving && "opacity-50 pointer-events-none")} 
              onClick={handleConfirm}
              disabled={isSaving}
            >
              <ShieldCheck size={16} className={isSaving ? "animate-pulse" : ""} />
              {isSaving ? "กำลังบันทึก..." : "ยืนยันการโอน"}
            </PillButton>
            <PillButton 
              variant="ghost" 
              className={cn("w-full h-9 text-xs", isSaving && "opacity-50 pointer-events-none")} 
              onClick={onClose}
              disabled={isSaving}
            >
              ยกเลิก
            </PillButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}
