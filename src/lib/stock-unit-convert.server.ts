import * as admin from "firebase-admin";
import { adminDb } from "@/lib/firebase-admin";
import { ApiAuthError } from "@/lib/api-auth";
import { groupIdOfCompany } from "@/lib/company-group.server";
import { getProductTx } from "@/lib/product-store.server";
import { assertPeriodOpen } from "@/lib/period-close-service";
import { OPEN_JOB_STATUSES } from "@/lib/jobs";
import { OPEN_QUOTATION_STATUSES } from "@/lib/price-alerts";
import { stampModelUnit } from "@/lib/product-units.server";
import { planUnitConversion, stockUnitOf, type ConvertInput, type ConvertPlan } from "@/lib/stock-unit-convert";

/**
 * แปลงสต็อกเดิมเป็นหน่วยเล็กสุดและเปิดใช้หลายหน่วย (ข้อยกเว้นเดียวที่เขียนสต็อกนอก processStockMovements:
 * มูลค่าไม่เปลี่ยน ไม่มีของเข้า/ออก และต้องคงเลข Lot วันที่รับ และลำดับ FIFO เดิมไว้)
 * อ่าน ตรวจ และเขียนในทรานแซกชันเดียว: มีรับ/เบิก/แก้เอกสารระหว่างแปลง = เริ่มใหม่จากยอดล่าสุด หรือหยุดถ้ายอดไม่ตรงกับที่ผู้ใช้ยืนยัน
 */
const MAX_WRITES = 450;
const SO_DONE = ["DELIVERED", "COMPLETED", "CANCELLED", "Delivered", "Completed", "Cancelled"];
const PO_DONE = ["RECEIVED", "CLOSED", "COMPLETED", "CANCELLED", "Cancelled", "cancelled"];

export interface ConvertExpect { onHand: number; reserved: number; factor: number }

export async function convertStockUnit(
  companyId: string, productId: string, input: ConvertInput,
  opts: { apply: boolean; expect?: ConvertExpect; user: { uid: string; name: string } },
): Promise<ConvertPlan> {
  const groupId = await groupIdOfCompany(companyId);
  const base = `companies/${companyId}`;
  const col = (name: string) => adminDb.collection(`${base}/${name}`);
  const live = (d: admin.firestore.QueryDocumentSnapshot) => d.get("isDeleted") !== true;
  const withId = (d: admin.firestore.QueryDocumentSnapshot): Record<string, any> => ({ ...d.data(), id: d.id });

  // ใช้เตือนอย่างเดียว จึงอ่านนอกทรานแซกชัน
  const [quotes, kits] = await Promise.all([
    col("quotations").where("productIds", "array-contains", productId).limit(100).get(),
    adminDb.collection("kits").where("companyId", "==", companyId).get(),
  ]);
  const openQuotations = quotes.docs.filter((d) => live(d) && OPEN_QUOTATION_STATUSES.includes(String(d.get("status")))).map((d) => String(d.get("documentNo") || d.id));
  const kitNames = kits.docs.filter((d) => live(d) && (d.get("components") || []).some((c: any) => c?.productId === productId)).map((d) => String(d.get("name") || d.id));

  const run = async (tx: admin.firestore.Transaction) => {
    const h = await getProductTx(tx, companyId, groupId, productId);
    if (!h) throw new ApiAuthError(404, "ไม่พบสินค้า");
    const [lots, balances, sos, pos, prs, jobs, alerts, serials] = await Promise.all([
      tx.get(col("stock_lots").where("productId", "==", productId)),
      tx.get(col("inventory_balance").where("productId", "==", productId)),
      tx.get(col("sales_orders").where("status", "not-in", SO_DONE)),
      tx.get(col("purchase_orders").where("status", "not-in", PO_DONE)),
      tx.get(col("purchase_requests").where("status", "in", ["PENDING_APPROVAL", "APPROVED"])),
      tx.get(col("jobs").where("status", "in", OPEN_JOB_STATUSES)),
      tx.get(col("price_alerts").where("productId", "==", productId)),
      tx.get(col("serial_numbers").where("productId", "==", productId).limit(1)),
    ]);
    const plan = planUnitConversion({
      product: { ...h.data, id: productId },
      lots: lots.docs.filter(live).map(withId), balances: balances.docs.filter(live).map(withId),
      salesOrders: sos.docs.filter(live).map(withId), purchaseOrders: pos.docs.filter(live).map(withId),
      purchaseRequests: prs.docs.filter(live).map(withId), jobs: jobs.docs.filter(live).map(withId),
      alerts: alerts.docs.filter((d) => d.get("status") === "open").map(withId),
      hasSerials: !serials.empty, openQuotations, kits: kitNames,
    }, input);
    const writes = 2 + plan.lots.length + plan.balances.length + plan.salesOrders.length + plan.purchaseOrders.length + plan.alerts.length;
    if (writes > MAX_WRITES) { plan.ok = false; plan.blockers.push({ doc: "สินค้า", reason: `ข้อมูลที่ต้องแปลง ${writes} รายการ เกินที่ทำได้ในครั้งเดียว (${MAX_WRITES}) — แจ้งผู้ดูแลระบบ` }); }
    return { plan, h };
  };

  if (!opts.apply) return (await adminDb.runTransaction(run, { readOnly: true })).plan;

  await assertPeriodOpen(companyId);
  const expect = opts.expect;
  if (!expect) throw new ApiAuthError(400, "ตรวจตัวอย่างก่อนยืนยันแปลงหน่วย");
  const now = admin.firestore.FieldValue.serverTimestamp();
  const same = (a: number, b: number) => Math.abs(Number(a) - Number(b)) < 1e-6;
  const check = (plan: ConvertPlan) => {
    if (!plan.ok) throw new ApiAuthError(409, `แปลงหน่วยไม่ได้: ${plan.blockers.slice(0, 5).map((b) => `${b.doc}: ${b.reason}`).join(" · ")}`);
    if (!same(plan.before.onHand, expect.onHand) || !same(plan.before.reserved, expect.reserved) || !same(plan.factor, expect.factor)) {
      throw new ApiAuthError(409, `ยอดเปลี่ยนไปจากตัวอย่าง (คงเหลือ ${plan.before.onHand} จอง ${plan.before.reserved} ${plan.fromUnit}) — ดูตัวอย่างใหม่แล้วยืนยันอีกครั้ง`);
    }
  };

  let stamped = false;
  return adminDb.runTransaction(async (tx) => {
    const { plan, h } = await run(tx);
    check(plan);
    // สินค้ากลาง (BOM) ที่ผูกรุ่นนี้ไว้: จำหน่วยเดิม — เป็นข้อเท็จจริงเดิม จึงบันทึกแยกได้แม้ทรานแซกชันนี้ต้องลองใหม่
    if (!stamped) { await stampModelUnit(companyId, productId, stockUnitOf(h.data)); stamped = true; }
    const by = opts.user.uid, meta = { updatedAt: now, updatedBy: by };
    const p = h.data;
    tx.update(h.ref, {
      ...plan.product,
      // สินค้ารุ่นเก่าที่ยังไม่ย้ายเข้าข้อมูลกลาง: หน่วยอยู่ในเอกสารเดียวกัน · ที่ย้ายแล้ว หน่วยของบริษัทมาจาก baseUnit (mergeRecord)
      ...(h.migrated ? {} : { unit: plan.toUnit }),
      unitConversion: {
        factor: plan.factor, fromUnit: plan.fromUnit, toUnit: plan.toUnit, at: now, by,
        // ค่าก่อนแปลง ไว้ตรวจย้อนหลัง
        before: JSON.parse(JSON.stringify({ ...plan.before, unit: p.unit || "", pricing: p.pricing || {}, unitPrice: p.unitPrice ?? null, inventoryControl: p.inventoryControl || {}, supplierConfig: p.supplierConfig || [] })),
      },
      ...meta,
    });
    for (const l of plan.lots) tx.update(col("stock_lots").doc(l.id), { ...l.data, updatedAt: now });
    for (const b of plan.balances) tx.update(col("inventory_balance").doc(b.id), { ...b.data, updatedAt: now });
    for (const d of plan.salesOrders) tx.update(col("sales_orders").doc(d.id), { ...d.data, ...meta });
    for (const d of plan.purchaseOrders) tx.update(col("purchase_orders").doc(d.id), { ...d.data, ...meta });
    for (const a of plan.alerts) tx.update(col("price_alerts").doc(a.id), a.data);
    // รหัสเอกสารตายตัวต่อสินค้า + create = แปลงซ้ำไม่ได้ แม้ธงที่สินค้าหาย
    const moveId = `CONVERT-${productId}`;
    tx.create(col("stock_movements").doc(moveId), {
      transactionId: moveId, companyId, productId, type: "CONVERT", quantity: plan.after.onHand, referenceId: `แปลงหน่วย 1 ${plan.fromUnit} = ${plan.factor} ${plan.toUnit}`,
      factor: plan.factor, fromUnit: plan.fromUnit, toUnit: plan.toUnit,
      unitCost: plan.after.costWAC, totalValue: plan.after.value, oldWAC: plan.before.costWAC, newWAC: plan.after.costWAC,
      previousOnHand: plan.before.onHand, newOnHand: plan.after.onHand, userId: opts.user.name, timestamp: now, isDeleted: false,
    });
    return plan;
  });
}
