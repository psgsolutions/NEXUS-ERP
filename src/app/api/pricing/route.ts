import { NextResponse } from "next/server";
import * as admin from "firebase-admin";
import { requireApiUser, authErrorResponse } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { can } from "@/lib/permissions";
import { getProduct } from "@/lib/product-store.server";
import { allocateLots, fifoOrder } from "@/lib/stock-lots";
import { markupFor, normalizePricing, priceSuggestions, scaleBaseInputs, PRICE_BASES } from "@/lib/price-bases";
import { getCompanySettings } from "@/lib/company-settings.server";
import { getRecords } from "@/lib/master-store.server";
import { roundBaht } from "@/lib/money";
import { productBaseUnit, productUnitChain, rateOf, unitPrice, unitsEnabled } from "@/lib/product-units";
import { supplierPriceRecords } from "@/lib/supplier-price-history";
import { exVat, vatIncludedRate } from "@/lib/vat-markup";
import { auditServer } from "@/services/audit.server";

/**
 * ราคาขายแนะนำ — POST /api/pricing { companyId, action, ... }
 *  bases    { productId, qty, unit?, customerId? }  ราคาแนะนำทุกฐาน (ต่อหน่วยที่ส่งมา) + GP% จริงจาก Lot ที่จะถูกตัด (FIFO)
 *  supplierPrices { productId, unit?, exchangeRate?, vatInclusive? }  ราคาล่าสุดต่อผู้ขาย (ราคาทุน: เฉพาะจัดซื้อ/การเงิน/ผู้ดูต้นทุนได้)
 *  settings                                   กฎ markup ตามหมวด/ยี่ห้อ · GP เป้าหมาย · ฐานตั้งต้น
 *  saveSettings { pricing }                   บันทึกกฎ (สิทธิ์ settings:manage)
 * ต้นทุนและ GP% แสดงเฉพาะผู้มีสิทธิ์ดูต้นทุน (sales:cost) — คนอื่นเห็นเฉพาะราคาแนะนำ
 */
const OPEN_QT = ["SENT", "APPROVED", "ACCEPTED", "WON"];
const n = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = String(body.companyId || "");
    const user = await requireApiUser(request, companyId);
    const settingsRef = adminDb.doc(`companies/${companyId}/settings/pricing`);
    const action = String(body.action || "");

    if (action === "settings") {
      if (!can(user.roles, "sales:view")) return NextResponse.json({ success: false, error: "สิทธิ์การใช้งานไม่เพียงพอ" }, { status: 403 });
      return NextResponse.json({ success: true, pricing: normalizePricing((await settingsRef.get()).data()), bases: PRICE_BASES });
    }
    if (action === "saveSettings") {
      if (!can(user.roles, "settings:manage")) return NextResponse.json({ success: false, error: "ตั้งค่ากฎราคาได้เฉพาะผู้ดูแลระบบ" }, { status: 403 });
      const next = normalizePricing(body.pricing);
      const before = (await settingsRef.get()).data() || {};
      await settingsRef.set({ ...next, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: user.uid });
      await auditServer.logUpdate(user.uid, companyId, "PRICING_RULES", companyId, normalizePricing(before), next);
      return NextResponse.json({ success: true, pricing: next });
    }

    if (action === "supplierPrices") {
      if (!can(user.roles, "sales:cost") && !can(user.roles, "procurement:view") && !can(user.roles, "finance:view")) return NextResponse.json({ success: false, error: "สิทธิ์การใช้งานไม่เพียงพอ" }, { status: 403 });
      const productId = String(body.productId || "");
      if (!productId || productId.includes("/")) return NextResponse.json({ success: false, error: "ไม่ระบุสินค้า" }, { status: 400 });
      const [h, settings, poSnap] = await Promise.all([
        getProduct(companyId, productId), getCompanySettings(companyId),
        // productIds มีในใบสั่งซื้อที่ออกตั้งแต่ 2026-12-15 · ใบเก่าใช้ราคาที่รับจริงใน supplierConfig แทน (ไม่อ่านใบสั่งซื้อทั้งบริษัท)
        adminDb.collection(`companies/${companyId}/purchase_orders`).where("productIds", "array-contains", productId).limit(30).get(),
      ]);
      if (!h) return NextResponse.json({ success: false, error: "ไม่พบสินค้า" }, { status: 404 });
      const records = supplierPriceRecords(productId, h.data, poSnap.docs.map((d) => d.data()), {
        unit: String(body.unit || ""), exchangeRate: n(body.exchangeRate), vatRate: settings.vatRate, ...(body.vatInclusive === true ? { vatInclusiveRate: settings.vatRate } : {}),
      });
      if (!records) return NextResponse.json({ success: false, error: "หน่วยนี้ไม่อยู่ในหน่วยของสินค้า" }, { status: 400 });
      const names = await getRecords("suppliers", companyId, records.filter((r) => !r.supplierName).map((r) => r.supplierId));
      return NextResponse.json({ success: true, records: records.map((r) => ({ ...r, supplierName: r.supplierName || String(names.get(r.supplierId)?.name || names.get(r.supplierId)?.supplierName || "ไม่พบชื่อผู้จำหน่าย") })) });
    }

    if (action === "bases") {
      if (!can(user.roles, "sales:view")) return NextResponse.json({ success: false, error: "สิทธิ์การใช้งานไม่เพียงพอ" }, { status: 403 });
      const productId = String(body.productId || "");
      const qty = Math.max(1, n(body.qty) || 1);
      if (!productId || productId.includes("/")) return NextResponse.json({ success: false, error: "ไม่ระบุสินค้า" }, { status: 400 });
      const [h, settings, settingsSnap, lotSnap] = await Promise.all([
        getProduct(companyId, productId), getCompanySettings(companyId), settingsRef.get(),
        adminDb.collection(`companies/${companyId}/stock_lots`).where("productId", "==", productId).limit(500).get(),
      ]);
      if (!h) return NextResponse.json({ success: false, error: "ไม่พบสินค้า" }, { status: 404 });
      const p = h.data;
      // สินค้าหลายหน่วย: Lot และราคาซื้อเก็บต่อหน่วยเล็กสุด ต้องคิดกลับเป็นหน่วยของบรรทัด
      const multi = unitsEnabled(p), chain = productUnitChain(p), baseUnit = productBaseUnit(p);
      const unit = multi ? String(body.unit || "").trim() || baseUnit : String(body.unit || "").trim() || baseUnit;
      const rate = multi ? rateOf(unit, chain) : 1;
      if (!rate) return NextResponse.json({ success: false, error: "หน่วยนี้ไม่อยู่ในหน่วยของสินค้า" }, { status: 400 });
      const baseQty = Number((qty * rate).toPrecision(12));
      const pricing = normalizePricing(settingsSnap.data());
      const lots = lotSnap.docs.map((d) => d.data()).filter((l) => !l.isDeleted);
      const open = fifoOrder(lots.filter((l) => n(l.qtyRemaining) > 0).map((l) => ({ lotNo: String(l.lotNo), remaining: n(l.qtyRemaining), unitCost: n(l.unitCost), receivedDate: String(l.receivedDate || "") })));
      const wac = n(p.pricing?.costWAC ?? p.costPrice);
      const alloc = open.length ? allocateLots(open, baseQty) : null;
      const fifoCost = alloc ? alloc.allocations.reduce((s, a) => s + a.qty * a.unitCost, 0) + alloc.short * wac : wac > 0 ? wac * baseQty : null;
      const allLots = fifoOrder(lots.map((l) => ({ lotNo: String(l.lotNo), remaining: n(l.qtyRemaining), unitCost: n(l.unitCost), receivedDate: String(l.receivedDate || "") })));
      // ราคาซื้อล่าสุด: ผู้ขายที่รับล่าสุด → Lot ใหม่สุด → ต้นทุนตั้งต้นของสินค้า
      const sup = (Array.isArray(p.supplierConfig) ? p.supplierConfig : []).filter((c: any) => n(c?.latestCost) > 0).sort((a: any, b: any) => String(b.lastReceivedAt || "").localeCompare(String(a.lastReceivedAt || "")))[0];
      const lastPurchase = sup ? n(sup.latestCost) : allLots.length ? allLots[allLots.length - 1].unitCost : n(p.costPrice) || null;
      // ราคาล่าสุดที่ขายลูกค้ารายนี้ (ใบเสนอราคาที่ส่ง/ได้งานแล้ว)
      let lastSold: { price: number; docNo: string } | null = null;
      const customerId = String(body.customerId || "");
      if (customerId && !customerId.includes("/")) {
        const qs = (await adminDb.collection(`companies/${companyId}/quotations`).where("productIds", "array-contains", productId).limit(100).get()).docs
          .map((d) => ({ ref: d.ref, ...d.data() } as any)).filter((q) => q.customerId === customerId && OPEN_QT.includes(String(q.status)) && !q.isDeleted)
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        for (const q of qs.slice(0, 5)) {
          // สินค้าหลายหน่วย: ใช้เฉพาะบรรทัดที่ขายเป็นหน่วยเดียวกัน (ราคาต่อขดไม่ใช่ราคาต่อเมตร × ความยาว)
          const line = (await q.ref.collection("lines").where("productId", "==", productId).limit(multi ? 10 : 1).get()).docs.map((d: any) => d.data()).find((l: any) => !multi || String(l.uom || "").trim() === unit);
          const sold = line ? exVat(line.unitPrice, vatIncludedRate(q.taxType, n(q.vatRate) || settings.vatRate)) : 0;
          if (sold > 0) { lastSold = { price: sold, docNo: String(q.documentNo || "") }; break; }
        }
      }
      const category = String(p.skuCategory || p.category || String(p.sku || "").split("-")[0] || "");
      const markup = markupFor({ brand: p.brand, category }, pricing);
      const project = n(p.pricing?.priceProject);
      const listPrice = project > 0 ? roundBaht(project * rate) : (multi ? unitPrice(chain, p.unitPricing, unit) : null) ?? (rate === 1 ? n(p.pricing?.pricePOS) || null : null);
      const suggestions = priceSuggestions(scaleBaseInputs({
        fifoCost, pickedUnitCosts: alloc ? alloc.allocations.map((a) => a.unitCost) : [],
        newestLotCost: open.length ? open[open.length - 1].unitCost : null, oldestLotCost: open.length ? open[0].unitCost : null,
        lastPurchaseCost: lastPurchase, listPrice, lastSoldPrice: lastSold?.price ?? null, qty,
      }, rate), markup.pct, pricing.targetGpPct);
      const seeCost = can(user.roles, "sales:cost");
      return NextResponse.json({
        success: true, unit, baseUnit, defaultBase: pricing.defaultBase, markupPct: markup.pct, markupSource: markup.source, targetGpPct: pricing.targetGpPct,
        lastSoldDoc: lastSold?.docNo || "", stock: n(p.stockStatus?.onHand), shortQty: alloc?.short ?? (open.length ? 0 : baseQty),
        ...(seeCost ? { unitCost: fifoCost === null ? null : roundBaht(fifoCost / qty), lots: alloc?.allocations || [] } : {}),
        suggestions: suggestions.map((s) => (seeCost ? s : { ...s, base: s.key === "list" || s.key === "lastSold" ? s.base : null, gpPct: null })),
      });
    }

    return NextResponse.json({ success: false, error: "ไม่รู้จักคำสั่ง" }, { status: 400 });
  } catch (err: any) {
    const authRes = authErrorResponse(err);
    if (authRes) return authRes;
    console.error("[PRICING_API]", err);
    return NextResponse.json({ success: false, error: err.message || "ทำรายการไม่สำเร็จ" }, { status: 500 });
  }
}
