import { NextResponse } from "next/server";
import { requireApiUser, authErrorResponse, ApiAuthError } from "@/lib/api-auth";
import { can } from "@/lib/permissions";
import { auditServer } from "@/services/audit.server";
import { convertStockUnit } from "@/lib/stock-unit-convert.server";
import type { ConvertPlan } from "@/lib/stock-unit-convert";

/**
 * [API-SERVER] แปลงสต็อกเดิมเป็นหน่วยเล็กสุด และเปิดใช้หลายหน่วย — POST /api/inventory/unit-convert
 * body: { companyId, productId, action, baseUnit, conversions, stockUnit?, unitPricing?, expect? }
 *  - action "preview"  ตัวอย่างก่อน/หลัง + สิ่งที่ต้องแก้ก่อน (blockers) + ข้อควรตรวจ (warnings) · ไม่เขียนข้อมูล
 *  - action "apply"    แปลงจริง ต้องส่ง expect { onHand, reserved, factor } จากตัวอย่าง · ยอดเปลี่ยนไปแล้ว = 409
 * stockUnit = หน่วยที่ยอดคงเหลือตอนนี้นับอยู่ (ว่าง = หน่วยของสินค้า) · unitPricing ว่าง = คิดจากราคา/ต้นทุนเดิม
 * แปลงได้ครั้งเดียวต่อสินค้า ไม่ลงบัญชี (มูลค่าเท่าเดิม)
 */
const str = (v: any, max = 120) => String(v ?? "").trim().slice(0, max);

/** ส่งกลับเฉพาะที่หน้าจอใช้ (ไม่ส่งเนื้อเอกสารทั้งใบ) */
const view = (p: ConvertPlan) => ({
  ok: p.ok, blockers: p.blockers, warnings: p.warnings, factor: p.factor, fromUnit: p.fromUnit, toUnit: p.toUnit, before: p.before, after: p.after, units: p.units,
  unitPricing: p.product.unitPricing, lots: p.lots.length, locations: p.balances.length,
  documents: [...p.salesOrders, ...p.purchaseOrders].map((d) => d.docNo),
  expect: { onHand: p.before.onHand, reserved: p.before.reserved, factor: p.factor },
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = str(body.companyId, 80), productId = str(body.productId);
    if (!companyId) throw new ApiAuthError(400, "ไม่พบรหัสบริษัท");
    const user = await requireApiUser(request, companyId);
    if (!can(user.roles, "inventory:edit")) throw new ApiAuthError(403, "แปลงหน่วยสต็อกได้เฉพาะผู้ดูแลคลังสินค้า");
    if (!productId || productId.includes("/")) throw new ApiAuthError(400, "ไม่ระบุสินค้า");
    const action = str(body.action, 20);
    if (action !== "preview" && action !== "apply") throw new ApiAuthError(400, "คำสั่งไม่ถูกต้อง");
    const e = body.expect && typeof body.expect === "object" ? { onHand: Number(body.expect.onHand), reserved: Number(body.expect.reserved), factor: Number(body.expect.factor) } : undefined;

    const plan = await convertStockUnit(companyId, productId,
      { baseUnit: str(body.baseUnit, 40), conversions: body.conversions, stockUnit: str(body.stockUnit, 40), unitPricing: body.unitPricing },
      { apply: action === "apply", expect: e, user: { uid: user.uid, name: user.email || user.uid } });
    if (action === "apply") await auditServer.logUpdate(user.uid, companyId, "STOCK_UNIT_CONVERT", productId, { unit: plan.fromUnit, ...plan.before }, { unit: plan.toUnit, factor: plan.factor, ...plan.after, documents: view(plan).documents });
    return NextResponse.json({ success: true, applied: action === "apply", ...view(plan) });
  } catch (err: any) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    const msg = String(err?.message || "");
    if (/งวด|ปิดงบ/.test(msg)) return NextResponse.json({ success: false, error: msg }, { status: 409 });
    console.error("[UNIT_CONVERT]", err);
    return NextResponse.json({ success: false, error: "แปลงหน่วยสต็อกไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
  }
}
