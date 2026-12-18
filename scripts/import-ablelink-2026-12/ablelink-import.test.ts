// @ts-nocheck
/**
 * นำเข้าสินค้า Able Link (เว็บ ablelink.co.th 4 หมวด 1,905 รายการ) เข้าบริษัท COM-NEXUS-01 ฐานข้อมูลจริง
 * ผ่าน /api/master-data ของ dev server :3000 (ตรรกะเดียวกับหน้านำเข้าข้อมูล) · ผู้ใช้สั่งนำเข้า Firestore 2026-12-17
 *
 * หลัก: ตรวจซ้ำกับฐานจริงก่อน · ตัวที่มีอยู่แล้วเติมเฉพาะช่องที่ว่าง ไม่ทับของเดิม · ไม่พบ = สร้างใหม่
 *  - ต้นทุน (costPrice) = ราคาเว็บ −60% เป็นค่าประมาณ บันทึก costEstimate ไว้ให้หาแล้วแทนด้วยราคาจริงทีหลัง
 *    supplierConfig.latestCost = 0 เพราะยังไม่เคยซื้อจริง (ไม่ให้ค่าประมาณกลายเป็นราคาซื้อล่าสุด)
 *  - ผูกผู้ขาย "Able Link" (supplierId จากข้อมูลกลาง) + รหัสสินค้าของผู้ขาย = รหัสบนเว็บ เช่น FFB-450
 *  - ชื่อ หน่วย สถานะ ราคาขายที่ต่างจากไฟล์ ของสินค้าเดิม: ไม่แก้ แค่รายงานใน abl-plan.txt
 * STEP (env ABL_STEP): snapshot (อ่านครั้งเดียว) → plan (ไม่แตะฐานข้อมูล) → apply (เขียน, รันซ้ำได้ ทำต่อจาก abl-done.json) → verify
 * apply เขียนครั้งละไม่เกิน ABL_MAX ตัว (ค่าเริ่มต้น 700 ≈ 5,000 writes) เพื่อไม่ให้โควตารายวันหมด · หยุดทันทีเมื่อ RESOURCE_EXHAUSTED
 */
import fs from "node:fs";
import path from "node:path";
const S = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")) + "/";
// โค้ดใช้ของโฟลเดอร์ที่สคริปต์นี้อยู่ · .env.local อ่านจาก NEXUS_ENV_DIR (ค่าเริ่มต้น D:/NEXUS-ERP)
const R = (process.env.NEXUS_ENV_DIR || "D:/NEXUS-ERP").replace(/\\/g, "/");
import { loadEnvConfig } from "@next/env";
const _env = process.env.NODE_ENV; (process.env as any).NODE_ENV = "development"; loadEnvConfig(R, true); (process.env as any).NODE_ENV = _env;
import { IMPORT_TEMPLATES, mapHeaders, parseRows, toCreateRequest } from "@/lib/import/templates";
import { boxedCableData, boxMeters, canFillPrice, normalizeUnit } from "./units";

const C = "COM-NEXUS-01", G = "COM-NEXUS-01", API = "http://localhost:3000";
const STEP = process.env.ABL_STEP || "plan";
const MAX = Number(process.env.ABL_MAX || 700);
const AT = "2026-12-17", BASIS = "ราคาเว็บ Able Link (SI Price ก่อน VAT) −60% (ประมาณการ รอราคาจริงจาก Able Link)";
// ชื่อผู้ขายในระบบเป็นภาษาไทย "บริษัท เอเบิลลิ้งค์ (ประเทศไทย) จำกัด" (SUP-2611-0028 ตรวจกับฐานจริง 2026-12-17) · ตั้ง ABL_VENDOR_ID เพื่อระบุเองได้
const VENDOR_ID = process.env.ABL_VENDOR_ID || "";
const isVendor = (n) => /able\s*link|เอเบิ้?ลลิ้?งค์|เอเบิลลิงค์/i.test(String(n || ""));
// รุ่นที่น่าจะซ้ำกับสินค้าเดิมที่ไม่ได้กรอกรุ่น (ตรวจด้วยตา) ไม่สร้างใหม่
const SKIP = new Set(["R-FS-40-B/G"]);
const U = (v) => String(v ?? "").trim().toUpperCase();
const K = (v) => U(v).replace(/[^A-Z0-9]/g, "");
const empty = (v) => v === undefined || v === null || v === "" || (typeof v === "number" && !(v > 0));
const rj = (f, d = null) => { try { return JSON.parse(fs.readFileSync(S + f, "utf8")); } catch { return d; } };
const wj = (f, v) => fs.writeFileSync(S + f, JSON.stringify(v, null, 1));
const quota = (e) => /RESOURCE_EXHAUSTED|Quota|โควตา/i.test(String(e?.message || e));
// cost/sellPrice ของ costEstimate เป็นต่อหน่วยในไฟล์ (สายแบบกล่อง = ต่อกล่อง)
const estimate = (v) => ({ cost: v.cost, sellPrice: v.price, unit: v.unit, basis: BASIS, at: AT });

function fileRows() {
  const f = rj("ablelink-2026-12.json"), t = IMPORT_TEMPLATES.products;
  return parseRows(t, f.rows, mapHeaders(t, f.headers).index).map((r) => ({ row: r.rowNo, v: { ...r.values, unit: normalizeUnit(r.values.unit) }, errors: r.errors || [] }));
}

let TOKEN = "";
async function token() {
  if (TOKEN) return TOKEN;
  const { adminAuth } = await import("@/lib/firebase-admin");
  const u = await adminAuth.getUserByEmail(process.env.IMPORT_AS || "sadmin@admin.com");
  const r = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: await adminAuth.createCustomToken(u.uid), returnSecureToken: true }) })).json();
  TOKEN = r.idToken; return TOKEN;
}
async function post(url, body) {
  const tries = body?.action === "create" ? 1 : 3; // สร้างแล้วตอบหาย = ห้ามส่งซ้ำ
  let res;
  for (let i = 1; ; i++) {
    try { res = await fetch(API + url, { method: "POST", signal: AbortSignal.timeout(120000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify({ companyId: C, ...body }) }); break; }
    catch (e) { if (i >= tries) throw e; console.log(`   ลองใหม่ (${e.message})`); await new Promise((r) => setTimeout(r, 5000)); }
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.success === false) throw new Error(`${d.error || res.status}`);
  return d;
}

const GF = ["sku", "name", "unit", "baseUnit", "model", "mainModel", "partNumber", "brand", "category", "subCategory", "description", "technicalSpecs", "isDeleted"];
const LF = ["sku", "isDeleted", "unit", "baseUnit", "conversions", "unitPricing", "unitPrice", "pricing", "costPrice", "supplierConfig", "lifecycleStatus", "costEstimate"];
async function snapshot() {
  const { adminDb: db } = await import("@/lib/firebase-admin");
  const pick = (d, f) => Object.fromEntries([["id", d.id], ...f.map((k) => [k, d.get(k) ?? ""])]);
  const [gp, cp, sp] = await Promise.all([
    db.collection(`groups/${G}/products`).select(...GF).get(),
    db.collection(`companies/${C}/products`).select(...LF).get(),
    db.collection(`groups/${G}/suppliers`).select("name", "supplierName", "isDeleted").get(),
  ]);
  wj("abl-db.json", { at: new Date().toISOString(), group: gp.docs.map((d) => pick(d, GF)), local: cp.docs.map((d) => pick(d, LF)), suppliers: sp.docs.map((d) => pick(d, ["name", "supplierName", "isDeleted"])) });
  console.log(`SNAPSHOT group ${gp.size} · company ${cp.size} · suppliers ${sp.size} · reads ≈ ${gp.size + cp.size + sp.size}`);
}

function db() {
  const s = rj("abl-db.json"); if (!s) throw new Error("ยังไม่มี abl-db.json — รัน ABL_STEP=snapshot ก่อน");
  const local = new Map(s.local.map((p) => [p.id, p]));
  const prods = s.group.filter((p) => local.has(p.id)).map((p) => ({ ...p, L: local.get(p.id) })).filter((p) => p.isDeleted !== true && p.L.isDeleted !== true);
  const vendors = s.suppliers.filter((x) => x.isDeleted !== true && (VENDOR_ID ? x.id === VENDOR_ID : [x.name, x.supplierName].some(isVendor)));
  return { at: s.at, prods, vendors };
}

function plan() {
  const rows = fileRows(), { at, prods, vendors } = db();
  if (vendors.length !== 1) throw new Error(`หาผู้ขาย Able Link ในข้อมูลกลางได้ ${vendors.length} ราย (ต้องเจอ 1 ราย): ${vendors.map((x) => x.id).join(", ")}`);
  const vendorId = vendors[0].id;
  const idx = new Map(); const add = (k, p) => { if (!k || k.length < 3) return; (idx.get(k) || idx.set(k, new Set()).get(k)).add(p); };
  for (const p of prods) {
    for (const k of [p.model, p.mainModel, p.partNumber]) add("M:" + K(k), p);
    for (const c of Array.isArray(p.L.supplierConfig) ? p.L.supplierConfig : []) { add("M:" + K(c?.mpn), p); add("V:" + K(c?.supplierSku), p); add("M:" + K(c?.supplierSku), p); }
    add("S:" + K(p.sku || p.L.sku), p);
  }
  const out = [], notes = [];
  for (const { row, v, errors } of rows) {
    const pn = v.model, code = v.supplierSku, sku = v.sku;
    if (SKIP.has(pn)) { out.push({ row, pn, action: "ข้าม-อาจซ้ำกับสินค้าเดิม (NW-FCM-FS40B)" }); continue; }
    if (errors.length) { out.push({ row, pn, action: "ข้าม-ข้อมูลไม่ครบ", errors }); continue; }
    // จับคู่: รุ่น (model/partNumber/mpn/รหัสผู้ขาย) ก่อน แล้วรหัส Able Link แล้ว SKU
    let hit = [...(idx.get("M:" + K(pn)) || [])];
    const byCode = [...(idx.get("V:" + K(code)) || [])], bySku = [...(idx.get("S:" + K(sku)) || [])];
    for (const alt of [byCode, bySku]) { if (!hit.length) hit = alt; else if (hit.length > 1 && alt.length === 1 && hit.includes(alt[0])) hit = alt; }
    if (hit.length > 1) { out.push({ row, pn, action: "ข้าม-พบหลายตัว", ids: hit.map((p) => `${p.sku} ${p.id}`) }); continue; }
    if (!hit.length) { out.push({ row, pn, sku, code, action: "สร้าง", ...(boxMeters(v) ? { box: boxMeters(v) } : {}) }); continue; }
    const p = hit[0], L = p.L, g = {}, l = {};
    const cfg = Array.isArray(L.supplierConfig) ? L.supplierConfig : [];
    const hasCost = !empty(L.costPrice) || cfg.some((c) => !empty(c?.latestCost) || !empty(c?.quotedCost));
    const sameUnit = canFillPrice(L, p, v.unit);
    if (!sameUnit && v.price > 0) notes.push(`ไม่เติมต้นทุน/ราคา ${p.sku} (${pn}): หน่วยในระบบไม่ตรงกับไฟล์ (${v.unit} ละ ${v.price})`);
    if (sameUnit && !hasCost && v.cost > 0) { l.costPrice = v.cost; l.costEstimate = estimate(v); }
    const curPrice = Number(L.unitPrice || L.pricing?.pricePOS || 0);
    if (!sameUnit) { /* ราคาคนละหน่วย ไม่เติมและไม่เทียบ */ }
    else if (!(curPrice > 0) && v.price > 0) { l.unitPrice = v.price; l.wholesalePrice = v.price; l.pricing = { ...(L.pricing || {}), pricePOS: v.price, priceProject: v.price, priceWholesale: v.price }; }
    else if (v.price > 0 && Math.abs(curPrice - v.price) >= 0.01) notes.push(`ราคาขายต่าง ${p.sku} (${pn}): ระบบ ${curPrice} · เว็บ Able Link ${v.price} — ไม่แก้`);
    if (empty(p.model) && empty(p.mainModel)) { g.model = pn; g.mainModel = pn; }
    if (empty(p.brand) && v.brand) g.brand = v.brand;
    if (empty(p.category) || p.category === "general") { if (v.category) g.category = v.category; }
    if (empty(p.subCategory) && v.subCategory) g.subCategory = v.subCategory;
    if (empty(p.description) && empty(p.technicalSpecs) && v.description) { g.description = v.description; g.technicalSpecs = v.description; }
    // ผูกผู้ขาย Able Link: เพิ่มแถวผู้ขายใหม่ ไม่แตะแถวผู้ขายเดิม
    if (!cfg.some((c) => c?.supplierId === vendorId)) l.supplierConfig = [...cfg, { supplierId: vendorId, supplierSku: code, mpn: pn, latestCost: 0, leadTimeDays: 0, isPrimary: !cfg.length }];
    const u = normalizeUnit(L.unit || p.unit || p.baseUnit);
    if (u && v.unit && u !== v.unit) notes.push(`หน่วยต่าง ${p.sku} (${pn}): ระบบ ${u} · ไฟล์ ${v.unit} — ไม่แก้`);
    const n = Object.keys(g).length + Object.keys(l).length;
    out.push({ row, pn, id: p.id, sku: p.sku, action: n ? "เติม" : "ครบแล้ว", g, l });
  }
  const cnt = out.reduce((a, x) => ((a[x.action] = (a[x.action] || 0) + 1), a), {});
  const fill = out.filter((x) => x.action === "เติม"), fc = (k) => fill.filter((x) => k in x.l || k in x.g).length;
  const txt = [
    `แผนนำเข้า Able Link ${rows.length} แถว · ฐานข้อมูล ณ ${at} · ผู้ขาย Able Link = ${vendorId}`,
    Object.entries(cnt).map(([k, n]) => `${k} ${n}`).join(" · "),
    `สินค้าเดิมที่เติม: ต้นทุนประมาณ ${fc("costPrice")} · ราคาขาย ${fc("unitPrice")} · รุ่น ${fc("model")} · ยี่ห้อ ${fc("brand")} · หมวด ${fc("category")} · หมวดย่อย ${fc("subCategory")} · สเปก ${fc("description")} · ผูกผู้ขาย ${fc("supplierConfig")}`,
    "", "สายแลนแบบกล่อง สร้างเป็นหลายหน่วย (หน่วยหลัก กล่อง · หน่วยย่อย เมตร):", ...out.filter((x) => x.box).map((x) => `  ${x.pn} 1 กล่อง = ${x.box.meters} เมตร${x.box.assumed ? " (ค่าสมมติ เว็บไม่ระบุ)" : ""}`),
    "", "พบในระบบแล้ว (เติมช่องว่าง/ครบแล้ว):", ...out.filter((x) => x.action === "เติม" || x.action === "ครบแล้ว").map((x) => `  ${x.pn} → ${x.sku} ${x.action}`),
    "", "ข้าม:", ...out.filter((x) => x.action.startsWith("ข้าม")).map((x) => `  ${x.pn} ${x.action} ${(x.ids || x.errors || []).join(", ")}`),
    "", "ไม่แก้ (รายงานเท่านั้น):", ...notes.map((s) => "  " + s),
  ].join("\n");
  wj("abl-plan.json", { vendorId, items: out }); fs.writeFileSync(S + "abl-plan.txt", txt);
  console.log(txt.split("\n").slice(0, 3).join("\n"));
}

async function apply() {
  const P = rj("abl-plan.json"); if (!P) throw new Error("ยังไม่มี abl-plan.json — รัน plan ก่อน");
  const rows = new Map(fileRows().map((r) => [r.row, r.v]));
  const done = rj("abl-done.json", { updated: {}, created: {}, failed: {} });
  let n = 0;
  for (const x of P.items) {
    if (n >= MAX) { console.log(`ครบ ${MAX} ตัวต่อรอบแล้ว หยุดไว้ก่อน (รันซ้ำวันถัดไป หรือเพิ่ม ABL_MAX)`); break; }
    const key = `${x.row}:${x.pn}`;
    try {
      if (x.action === "เติม" && !done.updated[key]) {
        if (Object.keys(x.g).length) await post("/api/master-data", { action: "update", entity: "products", id: x.id, scope: "group", changes: x.g });
        if (Object.keys(x.l).length) await post("/api/master-data", { action: "update", entity: "products", id: x.id, scope: "company", changes: x.l });
        done.updated[key] = x.id;
      } else if (x.action === "สร้าง" && !done.created[key]) {
        const v = rows.get(x.row), req = toCreateRequest("products", v);
        req.data.supplierConfig = [{ supplierId: P.vendorId, supplierSku: v.supplierSku || "", mpn: v.model || "", latestCost: 0, leadTimeDays: 0, isPrimary: true }];
        if (v.cost > 0) req.data.costEstimate = estimate(v);
        if (x.box) Object.assign(req.data, boxedCableData(v, x.box.meters));
        req.data.importedFrom = "ablelink-web-2026-12";
        // id คงที่ตามรหัส Able Link: โควตาหมดหรือคำตอบหายแล้วรันซ้ำได้ ไม่เกิดสินค้าซ้ำ (มีอยู่แล้ว = รอบก่อนสร้างสำเร็จ)
        const id = `PROD-ABL-${v.supplierSku}`;
        await post("/api/master-data", { action: "create", entity: "products", id, autoSku: !v.sku, ...req })
          .catch((e) => { if (String(e.message) !== `รหัส ${id} มีอยู่แล้ว`) throw e; });
        done.created[key] = id;
      } else continue;
      delete done.failed[key];
    } catch (e) { done.failed[key] = String(e.message || e); wj("abl-done.json", done); if (quota(e)) throw e; console.log(`✗ ${key}: ${e.message}`); continue; }
    if (++n % 25 === 0) { wj("abl-done.json", done); console.log(`… ${n}`); }
  }
  wj("abl-done.json", done);
  const todo = P.items.filter((x) => (x.action === "เติม" && !done.updated[`${x.row}:${x.pn}`]) || (x.action === "สร้าง" && !done.created[`${x.row}:${x.pn}`])).length;
  console.log(`เติมแล้ว ${Object.keys(done.updated).length} · สร้างแล้ว ${Object.keys(done.created).length} · ผิดพลาด ${Object.keys(done.failed).length} · เหลือ ${todo}`);
}

async function verify() {
  const { adminDb: db } = await import("@/lib/firebase-admin");
  const P = rj("abl-plan.json"), done = rj("abl-done.json", { updated: {}, created: {} });
  const byId = new Map(P.items.filter((x) => x.id).map((x) => [x.id, x]));
  const ids = [...Object.values(done.updated), ...Object.values(done.created)];
  let ok = 0; const bad = [];
  for (let i = 0; i < ids.length; i += 100) {
    const refs = ids.slice(i, i + 100).map((id) => db.doc(`companies/${C}/products/${id}`));
    for (const d of await db.getAll(...refs, { fieldMask: ["costPrice", "unitPrice", "supplierConfig"] })) {
      const x = byId.get(d.id) || { l: {} };
      const cfg = d.exists ? d.get("supplierConfig") || [] : [];
      if (!d.exists) bad.push(`${d.id} ไม่พบ`);
      else if (x.l?.costPrice && Math.abs(Number(d.get("costPrice")) - x.l.costPrice) > 0.001) bad.push(`${d.id} ต้นทุนไม่ตรง`);
      else if (!cfg.some((c) => c?.supplierId === P.vendorId)) bad.push(`${d.id} ไม่ได้ผูกผู้ขาย Able Link`);
      else ok++;
    }
  }
  console.log(`VERIFY ตรง ${ok}/${ids.length}${bad.length ? "\n" + bad.join("\n") : ""} · reads ≈ ${ids.length}`);
}

test(`ablelink-import ${STEP}`, async () => {
  if (STEP === "snapshot") await snapshot();
  else if (STEP === "plan") plan();
  else if (STEP === "apply") await apply();
  else if (STEP === "verify") await verify();
  else throw new Error(`ABL_STEP ไม่รู้จัก: ${STEP}`);
});
