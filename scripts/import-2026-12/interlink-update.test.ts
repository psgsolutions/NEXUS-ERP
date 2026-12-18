// @ts-nocheck
/**
 * อัปเดตสินค้า InterLink (Price List 2569 คัดตามงาน 677 รายการ) เข้าบริษัท COM-NEXUS-01 ฐานข้อมูลจริง
 * ผ่าน /api/master-data ของ dev server :3000 (ตรรกะเดียวกับหน้านำเข้าข้อมูล) · ผู้ใช้อนุมัติเขียนจริง 2026-12-17
 *
 * หลัก: เติมเฉพาะช่องที่ยังว่าง ไม่ทับข้อมูลที่มีอยู่
 *  - ต้นทุน (costPrice) = List −15% เติมเฉพาะสินค้าที่ยังไม่มีต้นทุนเลย (costPrice/latestCost/quotedCost ว่าง)
 *    และบันทึก costEstimate ไว้ เพื่อหาแล้วแทนด้วยราคาจริงจาก InterLink ทีหลัง
 *  - ราคาขาย (unitPrice/pricing) เติมเฉพาะที่ยังเป็น 0 · รหัสผู้ขาย รุ่น ยี่ห้อ หมวด สเปก เติมเฉพาะที่ว่าง
 *  - ชื่อ หน่วย สถานะ ราคาขายที่ต่างจากไฟล์: ไม่แก้ แค่รายงานใน upd-plan.txt
 *  - ไม่พบในระบบ = สร้างใหม่ตามไฟล์
 * STEP (env UPD_STEP): snapshot (อ่านครั้งเดียว) → plan (ไม่แตะฐานข้อมูล) → apply (เขียน, รันซ้ำได้) → verify (อ่านเฉพาะตัวที่แก้)
 * หยุดทันทีเมื่อโควตาเต็ม (RESOURCE_EXHAUSTED)
 */
import fs from "node:fs";
import path from "node:path";
const R = (process.env.NEXUS_ROOT || "D:/NEXUS-ERP").replace(/\\/g, "/");
import { loadEnvConfig } from "@next/env";
const _env = process.env.NODE_ENV; (process.env as any).NODE_ENV = "development"; loadEnvConfig(R, true); (process.env as any).NODE_ENV = _env;
import { IMPORT_TEMPLATES, mapHeaders, parseRows, toCreateRequest } from "@/lib/import/templates";

const S = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")) + "/";
const C = "COM-NEXUS-01", G = "COM-NEXUS-01", API = "http://localhost:3000";
const STEP = process.env.UPD_STEP || "plan";
const AT = "2026-12-17", BASIS = "InterLink Price List 2569 ราคา List −15% (ประมาณการ รอราคาจริงจาก InterLink)";
const U = (v) => String(v ?? "").trim().toUpperCase();
const K = (v) => U(v).replace(/[^A-Z0-9]/g, "");
const empty = (v) => v === undefined || v === null || v === "" || (typeof v === "number" && !(v > 0));
const rj = (f, d = null) => { try { return JSON.parse(fs.readFileSync(S + f, "utf8")); } catch { return d; } };
const wj = (f, v) => fs.writeFileSync(S + f, JSON.stringify(v, null, 1));
const quota = (e) => /RESOURCE_EXHAUSTED|Quota|โควตา/i.test(String(e?.message || e));

function fileRows() {
  const f = rj("interlink-2569-filtered.json"), t = IMPORT_TEMPLATES.products;
  return parseRows(t, f.rows, mapHeaders(t, f.headers).index).map((r) => ({ row: r.rowNo, v: r.values, errors: r.errors || [] }));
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
const LF = ["sku", "isDeleted", "unitPrice", "pricing", "costPrice", "supplierConfig", "lifecycleStatus", "costEstimate", "description", "category", "subCategory"];
async function snapshot() {
  const { adminDb: db } = await import("@/lib/firebase-admin");
  const pick = (d, f) => Object.fromEntries([["id", d.id], ...f.map((k) => [k, d.get(k) ?? ""])]);
  const [gp, cp] = await Promise.all([db.collection(`groups/${G}/products`).select(...GF).get(), db.collection(`companies/${C}/products`).select(...LF).get()]);
  wj("upd-db.json", { at: new Date().toISOString(), group: gp.docs.map((d) => pick(d, GF)), local: cp.docs.map((d) => pick(d, LF)) });
  console.log(`SNAPSHOT group ${gp.size} · company ${cp.size} · reads ≈ ${gp.size + cp.size}`);
}

function dbProducts() {
  const s = rj("upd-db.json"); if (!s) throw new Error("ยังไม่มี upd-db.json — รัน UPD_STEP=snapshot ก่อน");
  const local = new Map(s.local.map((p) => [p.id, p]));
  return s.group.filter((p) => local.has(p.id)).map((p) => ({ ...p, L: local.get(p.id) })).filter((p) => p.isDeleted !== true && p.L.isDeleted !== true);
}

function plan() {
  const rows = fileRows(), prods = dbProducts();
  const idx = new Map(); const add = (k, p) => { if (!k) return; (idx.get(k) || idx.set(k, new Set()).get(k)).add(p); };
  for (const p of prods) {
    for (const k of [p.model, p.mainModel, p.partNumber]) add("M:" + K(k), p);
    for (const c of Array.isArray(p.L.supplierConfig) ? p.L.supplierConfig : []) add("M:" + K(c?.supplierSku), p);
    add("S:" + K(p.sku || p.L.sku), p);
  }
  const out = [], notes = [];
  for (const { row, v, errors } of rows) {
    if (errors.length) { out.push({ row, pn: v.model, action: "ข้าม-ข้อมูลไม่ครบ", errors }); continue; }
    const pn = v.model, sku = v.sku;
    let hit = [...(idx.get("M:" + K(pn)) || [])];
    if (hit.length !== 1) { const bySku = [...(idx.get("S:" + K(sku)) || [])]; if (!hit.length) hit = bySku; else if (bySku.length === 1 && hit.includes(bySku[0])) hit = bySku; }
    if (hit.length > 1) { out.push({ row, pn, action: "ข้าม-พบหลายตัว", ids: hit.map((p) => `${p.sku} ${p.id}`) }); continue; }
    if (!hit.length) { out.push({ row, pn, sku, action: "สร้าง" }); continue; }
    const p = hit[0], L = p.L, g = {}, l = {};
    const cfg = Array.isArray(L.supplierConfig) ? L.supplierConfig : [];
    const hasCost = !empty(L.costPrice) || cfg.some((c) => !empty(c?.latestCost) || !empty(c?.quotedCost));
    if (!hasCost && v.cost > 0) { l.costPrice = v.cost; l.costEstimate = { cost: v.cost, listPrice: v.price, basis: BASIS, at: AT }; }
    const curPrice = Number(L.unitPrice || L.pricing?.pricePOS || 0);
    if (!(curPrice > 0) && v.price > 0) { l.unitPrice = v.price; l.wholesalePrice = v.price; l.pricing = { ...(L.pricing || {}), pricePOS: v.price, priceProject: v.price, priceWholesale: v.price }; }
    else if (v.price > 0 && Math.abs(curPrice - v.price) >= 0.01) notes.push(`ราคาขายต่าง ${p.sku} (${pn}): ระบบ ${curPrice} · Price List ${v.price} — ไม่แก้`);
    if (empty(p.model) && empty(p.mainModel)) { g.model = pn; g.mainModel = pn; }
    if (empty(p.brand) && v.brand) g.brand = v.brand;
    if (empty(p.category) || p.category === "general") { if (v.category) g.category = v.category; }
    if (empty(p.subCategory) && v.subCategory) g.subCategory = v.subCategory;
    if (empty(p.description) && empty(p.technicalSpecs) && v.description) { g.description = v.description; g.technicalSpecs = v.description; }
    if (!cfg.some((c) => K(c?.supplierSku) === K(pn))) {
      if (!cfg.length) l.supplierConfig = [{ supplierId: "", supplierSku: pn, mpn: "", latestCost: 0, leadTimeDays: 0, isPrimary: true }];
      else if (cfg.some((c) => empty(c?.supplierSku))) l.supplierConfig = cfg.map((c, i) => (empty(c?.supplierSku) && i === cfg.findIndex((x) => empty(x?.supplierSku)) ? { ...c, supplierSku: pn } : c));
    }
    const u = String(p.unit || p.baseUnit || "").trim();
    if (u && v.unit && u !== v.unit) notes.push(`หน่วยต่าง ${p.sku} (${pn}): ระบบ ${u} · ไฟล์ ${v.unit} — ไม่แก้`);
    const n = Object.keys(g).length + Object.keys(l).length;
    out.push({ row, pn, id: p.id, sku: p.sku, action: n ? "เติม" : "ครบแล้ว", g, l });
  }
  const cnt = out.reduce((a, x) => ((a[x.action] = (a[x.action] || 0) + 1), a), {});
  const fill = out.filter((x) => x.action === "เติม"), fc = (k) => fill.filter((x) => k in x.l || k in x.g).length;
  const txt = [
    `แผนอัปเดต InterLink ${rows.length} แถว · ฐานข้อมูล ณ ${rj("upd-db.json").at}`,
    Object.entries(cnt).map(([k, n]) => `${k} ${n}`).join(" · "),
    `เติมต้นทุนประมาณ ${fc("costPrice")} · ราคาขาย ${fc("unitPrice")} · รุ่น ${fc("model")} · ยี่ห้อ ${fc("brand")} · หมวด ${fc("category")} · หมวดย่อย ${fc("subCategory")} · สเปก ${fc("description")} · รหัสผู้ขาย ${fc("supplierConfig")}`,
    "", "สร้างใหม่:", ...out.filter((x) => x.action === "สร้าง").map((x) => `  ${x.sku} (${x.pn})`),
    "", "ข้าม:", ...out.filter((x) => x.action.startsWith("ข้าม")).map((x) => `  ${x.pn} ${x.action} ${(x.ids || x.errors || []).join(", ")}`),
    "", "ไม่แก้ (รายงานเท่านั้น):", ...notes.map((s) => "  " + s),
  ].join("\n");
  wj("upd-plan.json", out); fs.writeFileSync(S + "upd-plan.txt", txt);
  console.log(txt.split("\n").slice(0, 3).join("\n"));
}

async function apply() {
  const P = rj("upd-plan.json"); if (!P) throw new Error("ยังไม่มี upd-plan.json — รัน plan ก่อน");
  const rows = new Map(fileRows().map((r) => [r.row, r.v]));
  const done = rj("upd-done.json", { updated: {}, created: {}, failed: {} });
  const creates = P.filter((x) => x.action === "สร้าง").length;
  // แผนรอบนี้คาดว่าเกือบทุกตัวมีในระบบแล้ว (นำเข้าเมื่อ 28–29 พ.ย.) สร้างใหม่เยอะ = จับคู่ผิด ให้หยุดตรวจก่อน
  if (creates > 50 && process.env.UPD_ALLOW_CREATE !== "1") throw new Error(`แผนจะสร้างสินค้าใหม่ ${creates} ตัว มากผิดปกติ — ตรวจ upd-plan.txt ก่อน (อนุญาตด้วย UPD_ALLOW_CREATE=1)`);
  let n = 0;
  for (const x of P) {
    const key = String(x.pn);
    try {
      if (x.action === "เติม" && !done.updated[key]) {
        if (Object.keys(x.g).length) await post("/api/master-data", { action: "update", entity: "products", id: x.id, scope: "group", changes: x.g });
        if (Object.keys(x.l).length) await post("/api/master-data", { action: "update", entity: "products", id: x.id, scope: "company", changes: x.l });
        done.updated[key] = x.id;
      } else if (x.action === "สร้าง" && !done.created[key]) {
        const v = rows.get(x.row), req = toCreateRequest("products", v);
        if (v.cost > 0) req.data.costEstimate = { cost: v.cost, listPrice: v.price, basis: BASIS, at: AT };
        const d = await post("/api/master-data", { action: "create", entity: "products", id: `PROD-${Date.now()}-${x.row}`, autoSku: !v.sku, ...req });
        done.created[key] = d.id;
      } else continue;
      delete done.failed[key];
    } catch (e) { done.failed[key] = String(e.message || e); wj("upd-done.json", done); if (quota(e)) throw e; console.log(`✗ ${key}: ${e.message}`); continue; }
    if (++n % 25 === 0) { wj("upd-done.json", done); console.log(`… ${n}`); }
  }
  wj("upd-done.json", done);
  console.log(`เติมแล้ว ${Object.keys(done.updated).length} · สร้าง ${Object.keys(done.created).length} · ผิดพลาด ${Object.keys(done.failed).length}`);
}

async function verify() {
  const { adminDb: db } = await import("@/lib/firebase-admin");
  const P = rj("upd-plan.json"), done = rj("upd-done.json", { updated: {}, created: {} });
  const ids = [...Object.values(done.updated), ...Object.values(done.created)];
  let ok = 0; const bad = [];
  for (let i = 0; i < ids.length; i += 100) {
    const refs = ids.slice(i, i + 100).map((id) => db.doc(`companies/${C}/products/${id}`));
    for (const d of await db.getAll(...refs, { fieldMask: ["costPrice", "unitPrice"] })) {
      const x = P.find((y) => y.id === d.id) || { l: {} };
      if (!d.exists) bad.push(`${d.id} ไม่พบ`); else if (x.l?.costPrice && Math.abs(Number(d.get("costPrice")) - x.l.costPrice) > 0.001) bad.push(`${d.id} ต้นทุนไม่ตรง`); else ok++;
    }
  }
  console.log(`VERIFY ตรง ${ok}/${ids.length}${bad.length ? "\n" + bad.join("\n") : ""} · reads ≈ ${ids.length}`);
}

test(`interlink-update ${STEP}`, async () => {
  if (STEP === "snapshot") await snapshot();
  else if (STEP === "plan") plan();
  else if (STEP === "apply") await apply();
  else if (STEP === "verify") await verify();
  else throw new Error(`UPD_STEP ไม่รู้จัก: ${STEP}`);
});
