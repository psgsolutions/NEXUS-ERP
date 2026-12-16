"use client";
import { useToday } from "@/hooks/useToday";
import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { normalizePoStatus } from "@/lib/procurement-status";
import { useSystemDialog } from "@/context/DialogContext";
import {
  Package,
  ShieldCheck,
  Truck,
  FileText
} from "lucide-react";
import {
  PillButton,
  PillInput,
  PillSelect,
  PillTextarea,
  PillTabs,
  FormCard,
  FormField,
  DocumentPageHeader,
  NexusDatePicker
} from "@/components/ui/Base";
import { DocumentItemsTable } from "@/components/commerce/DocumentItemsTable";
import { formatCurrency } from "@/lib/erp-logic";
import { WhatHappens } from "@/components/guide/Guidance";
import NexusPageLayout from "@/components/layout/NexusPageLayout";
import { useAuth } from "@/context/AuthContext";
import { useRealtimeCollection } from "@/hooks/useRealtimeCollection";
import { useCompanySettings } from "@/hooks/useCompanySettings";
import { useWarehouses } from "@/hooks/useWarehouses";
import { useSuppliers } from "@/hooks/useCustomers";
import { useProducts } from "@/hooks/useProducts";
import { purchaseLineForUnit, repricePurchaseLine, type PurchaseLineOptions } from "@/lib/line-units";
import { poLineUnitCost, receiptLinesFromPo, receiptSummary } from "@/lib/goods-receipt-calc";
import { apiFetch } from "@/lib/api-client";
import { SmartSelect } from "@/components/ui/SmartComponents";

const DEFAULT_WAREHOUSE = "Main Warehouse";

function NewInventoryInScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { showAlert, showConfirm } = useSystemDialog();
  const { user, companyId } = useAuth();

  // ข้อมูลจริงของบริษัท
  const { vatRate, loading: settingsLoading } = useCompanySettings();
  const { data: suppliers } = useSuppliers<any>();
  const { data: products = [] } = useProducts<any>();
  const { warehouses, myLocations } = useWarehouses();
  const { data: rootPOs } = useRealtimeCollection<any>("purchase_orders");
  const { data: companyPOs } = useRealtimeCollection<any>(`companies/${companyId}/purchase_orders`);
  const productById = useMemo(() => new Map<string, any>(products.map((p: any) => [p.id, p])), [products]);

  const [activeTab, setActiveTab] = useState("manual");
  const [items, setItems] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const today = useToday();
  const [header, setHeader] = useState({
    supplierId: "",
    poRef: "",
    poDocPath: "",
    warehouseId: "",
    date: today,
    reference: "",
    note: "",
    // ต้นทุนอื่นๆ ของบิล (ค่าส่ง ค่าขนย้าย ก่อน VAT) — กระจายเข้าต้นทุนต่อหน่วยตามสัดส่วนมูลค่า
    otherCosts: "",
  });

  // ตำแหน่งรับเข้า:
  //  - ยังไม่มีผังชั้นวาง → เลือกได้แค่คลัง และรับเข้าแบบไม่ระบุตำแหน่ง (ค่า "@WH-01" = ไม่สร้างยอดตามตำแหน่ง)
  //  - มีชั้นวางแล้ว → พื้นที่รับสินค้า (WH-xx-RECV) แล้วจัดเก็บเข้าชั้นภายหลัง หรือเลือกชั้นวางตรง
  const hasRacks = warehouses.some((w: any) => (w.racks || []).length > 0 || (w.zones || []).length > 0);
  const warehouseOptions = warehouses.length === 0
    ? [{ value: `@${DEFAULT_WAREHOUSE}`, label: "คลังหลัก (ยังไม่ได้ตั้งค่าคลังสินค้า)" }]
    : !hasRacks
      ? warehouses.map((w: any) => {
          const code = w.code || w.warehouseCode || w.id;
          return { value: `@${code}`, label: `${code} : ${w.name || w.warehouseName || code} (ไม่ระบุตำแหน่ง)` };
        })
      : myLocations.map((l) => ({ value: l.code, label: l.isReceiving ? `${l.label} (แนะนำ: จัดเก็บเข้าชั้นภายหลัง)` : `${l.code} • ${l.label}` }));
  const warehouseId = header.warehouseId || warehouseOptions[0].value;
  const receiveLocation = warehouseId.startsWith("@") ? "" : warehouseId;           // ส่งเป็นตำแหน่งสต็อก
  const receiveWarehouse = warehouseId.startsWith("@") ? warehouseId.slice(1) : warehouseId.split("-").slice(0, 2).join("-"); // รหัสคลังในเอกสาร

  // ใบสั่งซื้อที่ยังรับไม่ครบ (มีทั้งแบบเก็บที่ root และใต้บริษัท)
  const openPOs = useMemo(
    () => [
      ...rootPOs.map((po: any) => ({ ...po, _path: `purchase_orders/${po.id}` })),
      ...companyPOs.map((po: any) => ({ ...po, _path: `companies/${companyId}/purchase_orders/${po.id}` })),
    ].filter((po: any) => !po.isSample && ["APPROVED", "PARTIAL_RECEIVED"].includes(normalizePoStatus(po.status))),
    [rootPOs, companyPOs, companyId]
  ); // รับได้เฉพาะใบจริงที่อนุมัติแล้ว (ไม่รวมข้อมูลตัวอย่าง)
  const selectedPO = useMemo(
    () => (activeTab === "po" && header.poDocPath ? openPOs.find((p: any) => p._path === header.poDocPath) ?? null : null),
    [activeTab, header.poDocPath, openPOs]
  );
  const poLabel = (po: any) => po.poCode || po.documentNo || po.poNo || po.id;

  const supplierName = (id: string) => {
    const sup = suppliers.find((s: any) => s.id === id || s.supplierId === id);
    return sup ? (sup.name || sup.supplierName || sup.companyName || id) : "";
  };

  // โหมดรับเอง: ราคาซื้อเริ่มต้นตามผู้ขายที่เลือกและหน่วยสินค้า (เหมือนหน้าใบสั่งซื้อ)
  const purchaseOptions = useMemo<PurchaseLineOptions>(
    () => ({ supplierId: header.supplierId || undefined }),
    [header.supplierId]
  );

  const repriceAllLines = (nextSupplierId: string) => {
    const nextOpts: PurchaseLineOptions = { supplierId: nextSupplierId || undefined };
    setItems((prev) =>
      prev.map((line) => {
        const raw = line.productId ? productById.get(line.productId) : null;
        return raw ? repricePurchaseLine(line, raw, nextOpts) : line;
      })
    );
  };

  // โหมดรับจากใบสั่งซื้อ: บรรทัดที่มี poLineIndex ใช้หน่วยและราคาของใบสั่งซื้อเสมอ แก้ได้เฉพาะจำนวนที่รับ
  // บรรทัดนอกใบสั่งซื้อ (ไม่มี poLineIndex): เติมราคาซื้อเริ่มต้นจาก purchaseLineForUnit() แทนราคาขายจากตาราง
  const handlePoItemsChange = (newItems: any[]) => {
    setItems((prev) => {
      const prevById = new Map(prev.map((p) => [p.id, p]));
      return newItems.map((it) => {
        const orig = prevById.get(it.id);
        if (it.poLineIndex === null || it.poLineIndex === undefined) {
          const isNewProduct =
            Boolean(it.productId) &&
            (orig ? orig.productId !== it.productId : it.autoPrice === undefined || it.autoPrice === null);
          if (!isNewProduct) return it;
          const purch = purchaseLineForUnit(productById.get(it.productId), undefined, purchaseOptions);
          if (!purch) {
            return { ...it, price: 0, autoPrice: 0, priceSource: "NONE" as const };
          }
          return {
            ...it,
            unit: purch.unit,
            price: purch.price,
            autoPrice: purch.autoPrice,
            priceSource: purch.priceSource,
          };
        }
        if (orig) {
          return { ...it, unit: orig.unit, price: orig.price, cost: orig.cost };
        }
        const poLine = selectedPO ? (selectedPO.items || [])[Number(it.poLineIndex)] : null;
        if (poLine) {
          const cost = poLineUnitCost(selectedPO, Number(it.poLineIndex), vatRate) ?? it.price;
          return { ...it, unit: poLine.unit, price: cost, cost };
        }
        return it;
      });
    });
  };

  const handleBack = async () => {
    const isDirty = items.length > 0 || header.supplierId !== "" || header.poRef !== "";
    if (isDirty) {
      if (await showConfirm("คุณมีการกรอกข้อมูลค้างไว้ ต้องการย้อนกลับโดยไม่บันทึกใช่หรือไม่?")) {
        router.back();
      }
    } else {
      router.back();
    }
  };

  // ยอดสรุปทั้งหมดบนจอ (ต้นทุนหลังกระจาย ค่าสินค้า ต้นทุนอื่น มูลค่ารวม จำนวนเข้าคลัง และข้อความเตือนหน่วย)
  const summary = useMemo(
    () => receiptSummary(items, header.otherCosts, (id) => productById.get(id), selectedPO),
    [items, header.otherCosts, productById, selectedPO]
  );
  const lineErrors = useMemo(
    () => summary.lines.map((l) => l.error).filter((e): e is string => Boolean(e)),
    [summary.lines]
  );

  const handleSave = async () => {
    if (!companyId || !user) return void showAlert("ไม่พบข้อมูลผู้ใช้หรือรหัสบริษัท กรุณาเข้าสู่ระบบใหม่");
    if (activeTab === "po" && !header.poDocPath) return void showAlert("กรุณาเลือกใบสั่งซื้อ");
    if (activeTab === "manual" && !header.supplierId) return void showAlert("กรุณาเลือกผู้จัดจำหน่าย");
    if (summary.lines.length === 0) return void showAlert("กรุณาเพิ่มรายการสินค้าที่มีในระบบ และจำนวนมากกว่า 0 อย่างน้อย 1 รายการ");
    if (lineErrors.length > 0) return void showAlert(lineErrors.join("\n"));

    const lines = summary.lines.map(({ line, qty, unit, unitCost }) => ({
      productId: line.productId,
      sku: line.sku || "",
      name: line.name || "",
      unit,
      qtyReceived: qty,
      unitPrice: unitCost,
      poLineIndex: line.poLineIndex ?? null,
    }));

    setSaving(true);
    try {
      const res = await apiFetch("/api/inventory/goods-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          poRef: activeTab === "po" ? header.poRef : "",
          poDocPath: activeTab === "po" ? header.poDocPath : "",
          supplier: supplierName(header.supplierId) || header.supplierId,
          supplierId: header.supplierId || "",
          receiptDate: header.date,
          deliveryNote: header.reference,
          receivedBy: user.email || user.uid,
          warehouse: receiveLocation,
          warehouseCode: receiveWarehouse,
          otherCosts: summary.otherCosts,
          items: lines,
        }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || "บันทึกรับสินค้าไม่สำเร็จ");

      showAlert(`บันทึกรับสินค้าเข้าคลังเรียบร้อย (เลขที่ ${result.grId}) มูลค่า ${formatCurrency(result.totalAmount)}`);
      router.push(receiveLocation.endsWith("-RECV") ? "/inventory/putaway" : "/inventory");
    } catch (err: any) {
      console.error("[GR_SAVE_ERROR]", err);
      showAlert(`บันทึกไม่สำเร็จ: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const selectPO = (path: string) => {
    const po = openPOs.find((p: any) => p._path === path);
    if (!po) {
      setHeader((prev) => ({ ...prev, poDocPath: "", poRef: "", supplierId: "" }));
      setItems([]);
      return;
    }
    setHeader((prev) => ({ ...prev, poDocPath: path, poRef: poLabel(po), supplierId: po.supplierId || "" }));
    setItems(receiptLinesFromPo(po, vatRate));
  };

  // มาจากหน้าใบสั่งซื้อ (?po=companies/.../purchase_orders/PO-xxx): รอตั้งค่าบริษัทโหลดเสร็จก่อนแล้วค่อยเลือกใบสั่งซื้อเพื่อให้ใช้ vatRate ที่ถูก
  const poParam = searchParams.get("po") || "";
  useEffect(() => {
    if (!poParam || header.poDocPath || settingsLoading) return;
    if (openPOs.some((p: any) => p._path === poParam)) {
      setActiveTab("po");
      selectPO(poParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poParam, openPOs, settingsLoading]);

  // กรณีเลือกใบสั่งซื้อก่อนตั้งค่าบริษัทโหลดเสร็จ ให้ปรับราคาต่อหน่วยตาม vatRate จริงโดยคงจำนวนที่ผู้ใช้แก้ไว้
  useEffect(() => {
    if (activeTab !== "po" || !selectedPO || settingsLoading) return;
    const fresh = receiptLinesFromPo(selectedPO, vatRate);
    const byIdx = new Map<number, any>(fresh.map((l) => [Number(l.poLineIndex), l]));
    setItems((prev) => {
      let changed = false;
      const next = prev.map((it) => {
        if (it.poLineIndex === null || it.poLineIndex === undefined) return it;
        const src = byIdx.get(Number(it.poLineIndex));
        if (!src || (it.unit === src.unit && it.price === src.price && it.cost === src.cost)) return it;
        changed = true;
        return { ...it, unit: src.unit, price: src.price, cost: src.cost };
      });
      return changed ? next : prev;
    });
  }, [activeTab, selectedPO, vatRate, settingsLoading]);

  const headerContent = (
    <DocumentPageHeader
      title="บันทึกรับสินค้าเข้าคลัง"
      docNumber="GR-NEW"
      subtitle="รับสินค้าเข้าคลังสินค้า อ้างอิงใบสั่งซื้อหรือรับเข้าโดยตรง (ปรับสต็อก ต้นทุนเฉลี่ย และลงบัญชีสินค้าคงเหลือ/เจ้าหนี้)"
      onBack={handleBack}
      actions={
        <>
          <PillTabs
            tabs={[
              { id: "manual", label: "รับเข้าด้วยตนเอง", icon: <Package size={14} /> },
              { id: "po", label: "รับจากใบสั่งซื้อ (PO)", icon: <FileText size={14} /> }
            ]}
            activeTab={activeTab}
            onTabChange={(tab) => {
              setActiveTab(tab);
              setItems([]);
              setHeader(prev => ({ ...prev, poRef: "", poDocPath: "", supplierId: "" }));
            }}
          />
          <PillButton variant="glass" className="h-9 px-4 text-xs font-bold text-white/60" onClick={handleBack}>
            ยกเลิก
          </PillButton>
          <PillButton variant="save" className="h-9 px-5 font-bold text-xs" onClick={handleSave} disabled={saving}>
            <ShieldCheck size={14} className="mr-1.5" /> {saving ? "กำลังบันทึก..." : "บันทึกรับเข้าคลัง"}
          </PillButton>
        </>
      }
    />
  );

  const leftContent = (
    <div className="space-y-4">
      <FormCard title="ข้อมูลการรับสินค้า" icon={<Package size={15} />}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <FormField label="วันที่ทำรายการ" required>
            <NexusDatePicker value={header.date}
              onChange={(e) => setHeader({...header, date: e.target.value})}
              className="w-full h-9"
            />
          </FormField>
          <FormField label="ตำแหน่งรับเข้า">
            <PillSelect
              usageKey="warehouse"
              value={warehouseId}
              onChange={(e) => setHeader({...header, warehouseId: e.target.value})}
              className="w-full text-cyan-400 font-bold h-9"
            >
              {warehouseOptions.map((w) => (
                <option key={w.value} value={w.value}>{w.label}</option>
              ))}
            </PillSelect>
          </FormField>
        </div>

        {activeTab === "po" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <FormField label="อ้างอิงใบสั่งซื้อ" required>
              <PillSelect
                usageKey="po-ref"
                value={header.poDocPath}
                onChange={(e) => selectPO(e.target.value)}
                className="w-full text-amber-400 h-9 font-mono text-[12px]"
              >
                <option value="">{openPOs.length === 0 ? "-- ไม่มีใบสั่งซื้อที่รอรับสินค้า --" : "-- เลือกใบสั่งซื้อ --"}</option>
                {openPOs.map((po: any) => (
                  <option key={po._path} value={po._path}>{poLabel(po)} • {po.supplierName || supplierName(po.supplierId) || "-"}</option>
                ))}
              </PillSelect>
            </FormField>
            <FormField label="ผู้จัดจำหน่าย">
              <PillInput
                value={supplierName(header.supplierId) || "-- อ้างอิงจาก PO --"}
                readOnly
                className="w-full h-9 opacity-60"
              />
            </FormField>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <FormField label="ผู้จัดจำหน่าย" required>
              <SmartSelect
                allowCustom={false}
                inputClassName="h-9"
                value={header.supplierId}
                onChange={(v) => {
                  setHeader((prev) => ({ ...prev, supplierId: v }));
                  repriceAllLines(v);
                }}
                placeholder={suppliers.length === 0 ? "ยังไม่มีข้อมูลผู้จัดจำหน่าย" : "พิมพ์ชื่อหรือรหัสคู่ค้า"}
                options={suppliers.map((s: any) => ({ value: s.id, label: s.name || s.supplierName || s.companyName || s.id, description: [s.code || s.supplierCode, s.taxId].filter(Boolean).join(" • ") }))}
              />
            </FormField>
            <FormField label="เอกสารอ้างอิง">
              <PillInput
                value={header.reference}
                onChange={(e) => setHeader({...header, reference: e.target.value})}
                placeholder="เช่น เลขที่ใบส่งของของผู้จำหน่าย"
                className="w-full h-9 font-mono text-[12px]"
              />
            </FormField>
          </div>
        )}
      </FormCard>

      <FormCard title="รายการสินค้า" icon={<Truck size={15} />} accent="blue" cleanForm={false}>
        <p className="text-[11px] text-white/45">
          {activeTab === "po"
            ? "หน่วยและราคาตามใบสั่งซื้อ (หักส่วนลดและไม่รวม VAT แล้ว) แก้ได้เฉพาะจำนวนที่รับ · สินค้านอกใบสั่งซื้อแก้ราคาได้"
            : "ช่อง \"ราคา\" ในตาราง = ต้นทุนต่อหน่วยที่รับเข้า (เริ่มต้นจากราคาล่าสุดของผู้ขายหรือต้นทุนเฉลี่ย) ใช้คำนวณต้นทุนเฉลี่ยใหม่และลงบัญชีสินค้าคงเหลือ"}
        </p>
        <DocumentItemsTable
          items={items}
          onChange={activeTab === "po" ? handlePoItemsChange : setItems}
          unitMode={activeTab === "manual" ? "purchase" : undefined}
          purchaseOptions={activeTab === "manual" ? purchaseOptions : undefined}
        />
        {lineErrors.length > 0 && (
          <div role="alert" className="rounded-2xl border border-warning/40 bg-warning/10 px-3 py-2 space-y-1 text-[12px] text-warning">
            {lineErrors.map((msg, idx) => (
              <p key={idx} className="leading-snug break-words">{msg}</p>
            ))}
          </div>
        )}
      </FormCard>

      <FormCard title="ต้นทุนเพิ่มเติมและหมายเหตุ" accent="amber">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <FormField label="ต้นทุนอื่นๆ ของบิล (บาท ก่อน VAT)">
            <PillInput inputMode="decimal" value={header.otherCosts} onChange={(e) => setHeader({ ...header, otherCosts: e.target.value.replace(/[^\d.]/g, "") })}
              placeholder="ค่าส่ง ค่าขนย้าย ค่าภาษีนำเข้า" className="w-full h-9 text-right font-mono" />
          </FormField>
          <p className="text-[11px] text-white/45 md:pt-[22px] leading-snug">กระจายเข้าต้นทุนต่อหน่วยของสินค้าในบิลนี้ตามสัดส่วนมูลค่า แล้วเก็บเป็นต้นทุนของ Lot (ใช้คิดต้นทุนขายตอนขาย)</p>
        </div>
        {summary.otherCosts > 0 && summary.lines.length > 0 && (
          <div className="rounded-2xl border border-white/10 p-3 space-y-1.5" data-landed-preview>
            <p className="text-[12px] font-bold text-white/70">ต้นทุนต่อหน่วยหลังกระจาย</p>
            {summary.lines.map((entry, i) => (
              <div key={`${entry.line.id ?? entry.line.productId}-${i}`} className="flex items-center gap-3 text-[12px] min-w-0">
                <span className="flex-1 min-w-0 truncate text-white/80" title={entry.line.name || entry.line.sku}>
                  {entry.line.name || entry.line.sku}
                </span>
                <span className="font-mono text-white/50 shrink-0 whitespace-nowrap">{formatCurrency(entry.unitCost)}</span>
                <span className="text-white/40 shrink-0">→</span>
                <span className="font-mono text-white font-bold shrink-0 whitespace-nowrap text-right">
                  {formatCurrency(entry.landedCost)}{entry.unit ? ` / ${entry.unit}` : ""}
                </span>
              </div>
            ))}
          </div>
        )}
        <FormField label="หมายเหตุ">
          <PillTextarea
            rows={3}
            value={header.note}
            onChange={(e) => setHeader({...header, note: e.target.value})}
            placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)..."
          />
        </FormField>
      </FormCard>
    </div>
  );

  const rightSidebar = (
    <FormCard title="สรุปการรับเข้า" accent="emerald" cleanForm={false} className="sticky top-0 space-y-5">
      <WhatHappens items={[
        "สร้าง Lot ใหม่ต่อรายการ (เลข LOT-) เก็บผู้ขาย ใบรับ และต้นทุนต่อหน่วยจริง ใช้ตัดแบบเข้าก่อนออกก่อนตอนขาย",
        summary.otherCosts > 0 && `กระจายต้นทุนอื่นๆ ${formatCurrency(summary.otherCosts)} เข้าต้นทุนต่อหน่วยตามสัดส่วนมูลค่า`,
        activeTab === "po" && header.poRef && "ปรับสถานะใบสั่งซื้อเป็นรับครบ / รับบางส่วน",
        "ตั้งยอดเจ้าหนี้ผู้ขาย และส่งรายการบัญชี (สินค้าคงเหลือ / เจ้าหนี้) ให้ฝ่ายบัญชีอนุมัติ",
        "จ่ายเงินผู้ขายภายหลังที่ จัดซื้อ › บันทึกรายจ่าย แล้วไปที่ การเงินและบัญชี › จ่ายชำระ",
      ]} />

      <div className="space-y-3">
        <div className="flex justify-between items-center pb-3 border-b border-white/5">
          <span className="text-[12px] text-white/55 font-semibold">จำนวนรายการ</span>
          <span className="text-[14px] font-mono font-bold text-white">{summary.lines.length} รายการ</span>
        </div>
        <div className="pb-3 border-b border-white/5 space-y-2" data-stock-in-summary>
          <span className="text-[12px] text-white/55 font-semibold block">จำนวนที่จะเข้าคลัง</span>
          {summary.lines.length === 0 ? (
            <p className="text-[12px] text-white/40">ยังไม่มีรายการรับเข้า</p>
          ) : (
            <div className="space-y-2">
              {summary.lines.map((entry, i) => (
                <div key={`${entry.line.id ?? entry.line.productId}-${i}`} className="flex items-start justify-between gap-2 text-[12px] min-w-0">
                  <span className="flex-1 min-w-0 truncate text-white/80" title={entry.line.name || entry.line.sku}>
                    {entry.line.name || entry.line.sku}
                  </span>
                  <div className="shrink-0 text-right">
                    <div className="font-mono font-bold text-white whitespace-nowrap">{entry.stockIn.text}</div>
                    {entry.stockIn.baseText && (
                      <div className="text-[11px] font-mono text-white/50 whitespace-nowrap">{entry.stockIn.baseText}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        {summary.otherCosts > 0 && (
          <div className="flex justify-between items-center pb-3 border-b border-white/5">
            <span className="text-[12px] text-white/55 font-semibold">ค่าสินค้า + ต้นทุนอื่น</span>
            <span className="text-[12px] font-mono text-white/80">{formatCurrency(summary.goodsCost)} + {formatCurrency(summary.otherCosts)}</span>
          </div>
        )}
        <div className="flex justify-between items-center pt-1">
          <span className="text-[12px] text-white/80 font-semibold">มูลค่าต้นทุนรวม</span>
          <span className="text-xl font-mono font-black text-emerald-400 text-right">{formatCurrency(summary.totalCost)}</span>
        </div>
      </div>
    </FormCard>
  );

  return (
    <NexusPageLayout
      header={headerContent}
      leftContent={leftContent}
      rightSidebar={rightSidebar}
    />
  );
}

export default function NewInventoryInPage() {
  return (
    <Suspense fallback={<div className="p-10 text-white/40 text-sm">กำลังโหลด...</div>}>
      <NewInventoryInScreen />
    </Suspense>
  );
}
