// @ts-nocheck
/**
 * นำเข้าชุดไฟล์ D:\NEXUS-ERP\file เข้าบริษัท COM-NEXUS-01 แบบไม่ซ้ำ — ผ่าน API เดียวกับหน้าจอ (dev server :3000, ฐานข้อมูลจริง)
 * STEP (env IMPORT_STEP):
 *   snapshot  อ่านฐานข้อมูลครั้งเดียว (เลือกเฉพาะช่องที่ใช้) → imp-db.json
 *   plan      เทียบไฟล์กับ imp-db.json (ไม่อ่านฐานข้อมูล) → imp-plan.json + imp-plan.txt
 *   suppliers / products / ref / prices   เขียนจริงตามแผน (ต้องได้รับอนุมัติ) · บันทึกผลใน imp-done.json (รันซ้ำ = ทำต่อจากที่ค้าง)
 * หยุดทันทีเมื่อโควตาเต็ม
 */
import * as XLSX from "D:/NEXUS-ERP/node_modules/xlsx";
import fs from "node:fs";
import { loadEnvConfig } from "D:/NEXUS-ERP/node_modules/@next/env";
const _env = process.env.NODE_ENV; (process.env as any).NODE_ENV = "development"; loadEnvConfig("D:/NEXUS-ERP", true); (process.env as any).NODE_ENV = _env;
import { IMPORT_TEMPLATES, mapHeaders, parseRows, toCreateRequest } from "@/lib/import/templates";
import { parseRefRows, isServiceCategory, sameUnit } from "@/lib/ref-prices";
import { parseSupplierPriceSheet, priceInProductUnit } from "@/lib/supplier-prices";

const S = "D:/NEXUS-ERP/scripts/import-2026-11/"; // ไฟล์สถานะอยู่ในโฟลเดอร์นี้ (imp-*.json)
const F = "D:/NEXUS-ERP/file/", C = "COM-NEXUS-01", G = "COM-NEXUS-01", API = "http://localhost:3000";
const STEP = process.env.IMPORT_STEP || "plan";
const IMP = "NEXUS-นำเข้า-สินค้า-ผู้ขาย-InterLink-2026-11-24_Rev2.xlsx";
const aoa = (f, n) => XLSX.utils.sheet_to_json(XLSX.readFile(F + f).Sheets[n], { header: 1, defval: "" });
const U = (v) => String(v ?? "").trim().toUpperCase();
const N = (v) => String(v ?? "").toLowerCase().replace(/บริษัท|จำกัด|\(มหาชน\)|ห้างหุ้นส่วน|\(ประเทศไทย\)|[\s.,()\-&]/g, "");
const rj = (f, d = null) => { try { return JSON.parse(fs.readFileSync(S + f, "utf8")); } catch { return d; } };
const wj = (f, v) => fs.writeFileSync(S + f, JSON.stringify(v, null, 1));
const quota = (e) => /RESOURCE_EXHAUSTED|Quota|โควตา/i.test(String(e?.message || e));

/** ชื่อในไฟล์ราคาผู้ขาย → คำค้นในชื่อผู้ขายในระบบ (ชื่อไทยเต็ม) */
const SUPPLIER_HINTS = { "interlink": ["อินเตอร์ลิ้งค์", "interlink"], "sis": ["ซิส", "เอสไอเอส", "sis"], "macrocare": ["มาโครแคร์", "macro"], "luckydigital": ["ลัคกี้", "lucky"], "มั่นคงสตีล": ["มั่นคง"], "cminor": ["ไมเนอร์", "c-minor", "cminor", "ซี-ไมเนอร์"], "ไอเดียฟิลด์": ["ไอเดีย", "idea"], "ablelink": ["เอเบิล", "able"] };

// ---------- ไฟล์ ----------
function fileData() {
  const sa = aoa(IMP, "ผู้ขาย"), st = IMPORT_TEMPLATES.suppliers;
  const suppliers = parseRows(st, sa.slice(1), mapHeaders(st, sa[0]).index).map((r) => ({ row: r.rowNo, v: r.values }));
  const pa = aoa(IMP, "สินค้า-บริการ"), pt = IMPORT_TEMPLATES.products;
  const products = parseRows(pt, pa.slice(1), mapHeaders(pt, pa[0]).index).map((r) => ({ row: r.rowNo, v: { ...r.values } }));
  // ชื่อเหมือนกันทุกตัวอักษร → เติมรุ่นท้ายชื่อ (ผู้ใช้สั่ง 2026-11-26)
  const byName = new Map(); for (const p of products) { const k = String(p.v.name).toLowerCase().replace(/\s+/g, " ").trim(); (byName.get(k) || byName.set(k, []).get(k)).push(p); }
  let renamed = 0;
  for (const g of byName.values()) if (g.length > 1) for (const p of g) { const m = String(p.v.model || p.v.sku).trim(); if (m && !p.v.name.includes(m)) { p.v.name = `${p.v.name} (${m})`; renamed++; } }
  const ref = parseRefRows(aoa("NEXUS-ราคากลาง-2026-11-24.xlsx", "ราคากลาง"));
  const bind = aoa("NEXUS-ราคากลาง-2026-11-24.xlsx", "ผูกสินค้า").slice(1).filter((r) => r[0] && r[4]).map((r) => ({ code: String(r[0]).trim(), unit: r[2], sku: U(r[4]), cost: Number(r[6]) || 0 }));
  const prices = parseSupplierPriceSheet(aoa("NEXUS-ราคาผู้ขาย-2026-11-24_Rev1.xlsx", "ราคาผู้ขาย")).rows;
  return { suppliers, products, renamed, ref, bind, prices };
}

// ---------- API ----------
let TOKEN = "";
async function token() {
  if (TOKEN) return TOKEN;
  const { adminAuth } = await import("@/lib/firebase-admin");
  const u = await adminAuth.getUserByEmail("sadmin@admin.com");
  const r = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: await adminAuth.createCustomToken(u.uid), returnSecureToken: true }) })).json();
  TOKEN = r.idToken; return TOKEN;
}
async function post(url, body, tries = 3) {
  // หมดเวลา 2 นาที/ครั้ง ลองใหม่ 3 ครั้ง (รอบก่อนค้าง 3 ชม. เพราะคำขอค้างไม่มีกำหนดเวลา)
  let res;
  if (body?.action === "create") tries = 1; // สร้างแล้วตอบหาย = ห้ามส่งซ้ำ (กันสร้างซ้ำ) — ตรวจตอน verify
  for (let i = 1; ; i++) {
    try { res = await fetch(API + url, { method: "POST", signal: AbortSignal.timeout(120000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${await token()}` }, body: JSON.stringify({ companyId: C, ...body }) }); break; }
    catch (e) { if (i >= tries) throw e; console.log(`   ลองใหม่ ${url} (${e.message})`); await new Promise((r) => setTimeout(r, 5000)); }
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.success === false) throw new Error(`${d.error || res.status}`);
  return d;
}

// ---------- ขั้นตอน ----------
async function snapshot() {
  const { adminDb: db } = await import("@/lib/firebase-admin");
  const pick = (d, f) => Object.fromEntries([["id", d.id], ...f.map((k) => [k, d.get(k) ?? ""])]);
  const PF = ["sku", "name", "unit", "baseUnit", "model", "isDeleted", "bomCode", "price", "packageUnit", "conversionRate"];
  const SF = ["name", "supplierName", "taxId", "shortName", "legalName", "taxInvoiceName", "nameAliases", "isDeleted", "createdAt"];
  const [gp, cp, gs, cs, rp, rs] = await Promise.all([
    db.collection(`groups/${G}/products`).select(...PF).get(), db.collection(`companies/${C}/products`).select("isDeleted", "bomCode", "sku").get(),
    db.collection(`groups/${G}/suppliers`).select(...SF).get(), db.collection(`companies/${C}/suppliers`).select("isDeleted", "nameAliases").get(),
    db.collection("products").where("companyId", "==", C).select(...PF).get(), db.collection("suppliers").where("companyId", "==", C).select(...SF).get(),
  ]);
  const snap = { at: new Date().toISOString(), groupProducts: gp.docs.map((d) => pick(d, PF)), companyProducts: cp.docs.map((d) => pick(d, ["isDeleted", "bomCode", "sku"])), rootProducts: rp.docs.map((d) => pick(d, PF)),
    groupSuppliers: gs.docs.map((d) => pick(d, SF)), companySuppliers: cs.docs.map((d) => pick(d, ["isDeleted", "nameAliases"])), rootSuppliers: rs.docs.map((d) => pick(d, SF)) };
  wj("imp-db.json", snap);
  console.log(`SNAPSHOT products group ${gp.size} company ${cp.size} root ${rp.size} · suppliers group ${gs.size} company ${cs.size} root ${rs.size} · reads ≈ ${gp.size + cp.size + gs.size + cs.size + rp.size + rs.size}`);
}

function dbView() {
  const s = rj("imp-db.json"); if (!s) throw new Error("ยังไม่มี imp-db.json — รัน snapshot ก่อน");
  const done = rj("imp-done.json", { suppliers: {}, products: {}, renamed: {}, ref: false, prices: 0 });
  const local = new Map(s.companyProducts.map((p) => [p.id, p]));
  const products = [...s.groupProducts.filter((p) => local.has(p.id)).map((p) => ({ ...p, ...local.get(p.id), sku: p.sku || local.get(p.id).sku })), ...s.rootProducts].filter((p) => p.isDeleted !== true);
  for (const [sku, id] of Object.entries({ ...done.products, ...(done.extra || {}) })) if (!products.some((p) => U(p.sku) === sku)) products.push({ id, sku, _new: true });
  // ลบสินค้าซ้ำแล้ว = ไม่ใช้ · Snap-in เปลี่ยนรหัสแล้ว
  const gone = new Set(Object.keys(done.fix?.dups || {}).filter((k) => !String(done.fix.dups[k]).startsWith("ไม่ได้")));
  for (let i = products.length - 1; i >= 0; i--) if (gone.has(products[i].id)) products.splice(i, 1);
  if (done.fix?.sku) { const p = products.find((x) => x.id === done.fix.sku); if (p) p.sku = "CB-LNK-UF2200"; }
  for (const [id, v] of Object.entries(done.fix?.units || {})) { const p = products.find((x) => x.id === id); if (p && !String(v).startsWith("skip")) p.unit = String(v).split("→")[1]; }
  const lsup = new Set(s.companySuppliers.map((x) => x.id));
  const suppliers = [...s.groupSuppliers.filter((x) => lsup.has(x.id)), ...s.rootSuppliers].filter((x) => x.isDeleted !== true);
  for (const [name, id] of Object.entries(done.suppliers)) if (!suppliers.some((x) => x.id === id)) suppliers.push({ id, name, _new: true });
  return { s, done, products, suppliers };
}
/** SKU ในไฟล์ → สินค้าในระบบ: SKU ตรง · รุ่นตรง (imp-dupmap.json) · รายการ "มีในระบบแล้ว" ในรายงาน (รหัสในระบบ) */
function skuIndex(products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const m = new Map(products.map((p) => [U(p.sku), p]));
  // ผลจับคู่แบบเข้ม (analyze-dup): SKU ในไฟล์ → สินค้าระบบ (ทับ SKU ตรง เพราะบาง SKU ระบบเป็นคนละสินค้า) · แถวใหม่จริง = ไม่ใช้ SKU ระบบที่ชนกัน
  const im = rj("imp-map.json", { map: {}, none: [] });
  for (const [fsku, v] of Object.entries(im.map)) if (byId.has(v[0])) m.set(U(fsku), { ...byId.get(v[0]), _via: v[1] === "รุ่น" && U(byId.get(v[0]).sku) === U(fsku) ? "SKU" : v[1] });
  // แถวใหม่จริง: ใช้สินค้าที่สร้างในรอบนี้ (imp-done) · ยังไม่สร้าง = ไม่ใช้สินค้าระบบที่ SKU ชนกัน
  const created = rj("imp-done.json", { products: {} }).products || {};
  for (const fsku of im.none) { const id = created[U(fsku)]; if (id) m.set(U(fsku), byId.get(id) || { id, sku: fsku, _new: true }); else m.delete(U(fsku)); }
  for (const [a, b] of Object.entries(EXTRA_ALIAS)) { const p = products.find((x) => U(x.sku) === b); if (p) m.set(a, { ...p, _via: "รุ่น" }); }
  const rep = aoa("รายงานตรวจสอบ-นำเข้า-InterLink-2026-11-24_Rev2.xlsx", "มีในระบบแล้ว").slice(1).filter((r) => r[0] && r[5]);
  for (const r of rep) if (!m.has(U(r[5])) && byId.has(r[4])) m.set(U(r[5]), { ...byId.get(r[4]), _via: "รายงาน" });
  return m;
}
const supNames = (x) => [x.name, x.supplierName, x.shortName, x.legalName, x.taxInvoiceName, ...(Array.isArray(x.nameAliases) ? x.nameAliases : [])].filter(Boolean);

function plan() {
  const f = fileData(), { products, suppliers, done } = dbView();
  const L = []; const log = (...a) => L.push(a.join(" "));
  const bySku = skuIndex(products);
  // ผู้ขาย: ซ้ำในระบบ
  const dupSup = new Map(); for (const x of suppliers) { const k = N(x.name); (dupSup.get(k) || dupSup.set(k, []).get(k)).push(x); }
  const dups = [...dupSup.values()].filter((v) => v.length > 1);
  log(`ระบบ: สินค้า ${products.length} · ผู้ขาย ${suppliers.length} · ผู้ขายชื่อซ้ำ ${dups.length} กลุ่ม`);
  for (const v of dups) log(`   ผู้ขายซ้ำ: ${v.map((x) => `${x.id} "${x.name}" ภาษี ${x.taxId || "-"}`).join("  |  ")}`);
  // 1) ผู้ขายใหม่ 11 ราย
  const supPlan = f.suppliers.map((r) => { const hit = suppliers.find((x) => (r.v.taxId && x.taxId === r.v.taxId) || supNames(x).some((n) => N(n) === N(r.v.name))); return { row: r.row, name: r.v.name, action: hit ? "มีแล้ว" : "สร้าง", id: hit?.id || "" }; });
  log(`\n1) ผู้ขาย 11 ราย: สร้าง ${supPlan.filter((x) => x.action === "สร้าง").length} · มีแล้ว ${supPlan.filter((x) => x.action === "มีแล้ว").map((x) => `${x.name}=${x.id}`).join(", ") || "-"}`);
  // 2) สินค้า
  const pPlan = f.products.map((p) => { const e = bySku.get(U(p.v.sku)); return { row: p.row, sku: U(p.v.sku), name: p.v.name, action: !e ? "สร้าง" : e._new ? "สร้างแล้ว" : (e.name !== p.v.name ? "มีแล้ว-แก้ชื่อ" : "มีแล้ว"), via: e?._via || (e ? "SKU" : ""), id: e?.id || "", dbSku: e?.sku || "", dbName: e?.name || "", dbUnit: e?.unit || "", unit: p.v.unit }; });
  const cnt = (a) => pPlan.filter((x) => x.action === a).length;
  log(`\n2) สินค้า ${pPlan.length} แถว (เติมรุ่นท้ายชื่อ ${f.renamed} แถว): สร้าง ${cnt("สร้าง")} · มีแล้ว ${cnt("มีแล้ว")} · มีแล้วแต่ชื่อต่าง ${cnt("มีแล้ว-แก้ชื่อ")} · สร้างแล้วรอบนี้ ${cnt("สร้างแล้ว")}`);
  for (const x of pPlan.filter((x) => x.action === "มีแล้ว-แก้ชื่อ").slice(0, 15)) log(`   ${x.sku}: ระบบ "${x.dbName}" → ไฟล์ "${x.name}"`);
  const unitDiff = pPlan.filter((x) => x.id && x.dbUnit && x.unit && !sameUnit(x.dbUnit, x.unit));
  log(`   หน่วยในระบบต่างจากไฟล์ ${unitDiff.length} ${unitDiff.slice(0, 8).map((x) => `${x.sku}:${x.dbUnit}≠${x.unit}`).join(" ")}`);
  // สินค้าในระบบชื่อเหมือนกับสินค้าใหม่ แต่ SKU ต่าง (กันซ้ำข้ามรหัส)
  const byName = new Map(products.map((p) => [String(p.name || "").toLowerCase().trim(), p]));
  const sameName = pPlan.filter((x) => x.action === "สร้าง" && byName.has(x.name.toLowerCase().trim()));
  log(`   ⚠ จะสร้างใหม่แต่มีชื่อเดียวกันในระบบ (SKU ต่าง) ${sameName.length} ${sameName.slice(0, 8).map((x) => `${x.sku}~${byName.get(x.name.toLowerCase().trim()).sku}`).join(" ")}`);
  // 3) ราคากลาง
  const fileProd = new Map(f.products.map((p) => [U(p.v.sku), p.v]));
  const refPlan = f.ref.map((r) => {
    const has = products.find((p) => p.bomCode === r.code);
    if (has) return { code: r.code, action: "มีแล้ว", sku: has.sku };
    const b = f.bind.find((x) => x.code === r.code);
    if (b) {
      const p = bySku.get(b.sku), fp = fileProd.get(b.sku);
      const unit = p?.unit || fp?.unit || "";
      const per = unit && !sameUnit(r.unit, unit) ? Math.round((Number(fp?.price || p?.price) || 0) / (b.cost || r.cost || 1)) || 0 : 1;
      if (!p && !fp) return { code: r.code, action: isServiceCategory(r.category) ? "สร้างงานบริการกลาง" : "สร้างสินค้ากลาง", name: r.name, unit: r.unit, note: `สินค้าตามชีต ${b.sku} ไม่มีในระบบ` };
      return { code: r.code, action: "ผูก", sku: b.sku, productUnit: unit, refUnit: r.unit, per: per > 1 ? per : 1, ok: true };
    }
    return { code: r.code, action: isServiceCategory(r.category) ? "สร้างงานบริการกลาง" : "สร้างสินค้ากลาง", name: r.name, unit: r.unit };
  });
  const rc = (a) => refPlan.filter((x) => x.action === a).length;
  log(`\n3) ราคากลาง ${refPlan.length} รหัส: มีแล้ว ${rc("มีแล้ว")} · ผูกสินค้าจริงตามชีต ${rc("ผูก")} · สร้างสินค้ากลาง ${rc("สร้างสินค้ากลาง")} · สร้างงานบริการกลาง ${rc("สร้างงานบริการกลาง")}`);
  for (const x of refPlan.filter((x) => x.action === "ผูก" && x.per !== 1)) log(`   หน่วยต่างกัน ${x.code} (${x.refUnit}) → ${x.sku} (${x.productUnit}) : 1 ${x.productUnit} = ${x.per} ${x.refUnit}`);
  for (const x of refPlan.filter((x) => x.action === "ผูก" && !x.ok)) log(`   ⚠ ผูกไม่ได้ ${x.code} → ${x.sku}`);
  // 4) ราคาผู้ขาย
  const supMap = {};
  for (const name of [...new Set(f.prices.map((r) => r.supplierName))]) {
    const n = N(name), newOne = supPlan.find((x) => N(x.name) === n);
    let hit = suppliers.filter((x) => supNames(x).some((y) => N(y) === n));
    if (!hit.length) { const hints = SUPPLIER_HINTS[n] || []; hit = suppliers.filter((x) => supNames(x).some((y) => hints.some((h) => String(y).toLowerCase().includes(h.toLowerCase())))); }
    supMap[name] = { ids: hit.map((x) => x.id), names: hit.map((x) => x.name), isNew: !!newOne && !hit.length };
  }
  const extraSup = Object.entries(supMap).filter(([, v]) => !v.isNew && !v.ids.length).map(([k]) => k);
  log(`\n1b) ผู้ขายในไฟล์ราคาที่ไม่มีในระบบ (สร้างใหม่ ชื่ออย่างเดียว): ${extraSup.join(", ") || "-"}`);
  log(`\n4) ราคาผู้ขาย: จับคู่ชื่อในไฟล์ → ผู้ขายในระบบ`);
  for (const [k, v] of Object.entries(supMap)) log(`   ${k} → ${v.isNew ? "(สร้างในขั้น 1)" : v.ids.length === 1 ? `${v.ids[0]} ${v.names[0]}` : v.ids.length ? `⚠ ${v.ids.length} ราย: ${v.ids.map((id, i) => `${id} ${v.names[i]}`).join(" | ")}` : "⚠ ไม่พบ"}`);
  for (const k of extraSup) supMap[k].isNew = true;
  const prodAfter = (sku) => bySku.get(U(sku)) || (fileProd.get(U(sku)) ? { ...fileProd.get(U(sku)), _file: true } : null);
  const st = { ok: 0, noSku: 0, invalid: 0, unit: 0, noProduct: 0 }; const noProd = new Set();
  for (const r of f.prices) { if (r.errors.length) { st.invalid++; continue; } const p = prodAfter(r.sku); if (!p) { st.noProduct++; noProd.add(r.sku); continue; } if (priceInProductUnit(r.price, r.unit, p) === null) { st.unit++; continue; } st.ok++; }
  log(`   แถว ${f.prices.length}: นำเข้าได้ ${st.ok} · ข้อมูลไม่ครบ (ไม่มี SKU/ราคา) ${st.invalid} · หน่วยไม่ตรง ${st.unit} · ไม่พบสินค้าในระบบ ${st.noProduct} ${[...noProd].slice(0, 15).join(" ")}`);
  wj("imp-plan.json", { supPlan, pPlan, refPlan, supMap, extraSup, renamed: f.renamed });
  fs.writeFileSync(S + "imp-plan.txt", L.join("\n"));
  console.log(L.join("\n"));
}

async function stepSuppliers() {
  const f = fileData(), P = rj("imp-plan.json"), { done } = dbView();
  for (const sp of P.supPlan.filter((x) => x.action === "สร้าง")) {
    if (done.suppliers[sp.name]) continue;
    const v = f.suppliers.find((r) => r.row === sp.row).v;
    const req = toCreateRequest("suppliers", v);
    const { id } = await post("/api/master-data", { action: "create", entity: "suppliers", ...req });
    await post("/api/master-data", { action: "create", entity: "contractors", id, ...req }).catch((e) => console.log(`   ผู้รับเหมา ${id}: ${e.message}`));
    done.suppliers[sp.name] = id; wj("imp-done.json", done); console.log("ผู้ขาย", sp.name, id);
  }
  for (const name of P.extraSup || []) {
    if (done.suppliers[name]) continue;
    const req = toCreateRequest("suppliers", { name, category: "COMPANY", note: "สร้างจากไฟล์ราคาผู้ขาย 2026-11-24 (ยังไม่มีเลขภาษี/ที่อยู่)" });
    const { id } = await post("/api/master-data", { action: "create", entity: "suppliers", ...req });
    await post("/api/master-data", { action: "create", entity: "contractors", id, ...req }).catch((e) => console.log(`   ผู้รับเหมา ${id}: ${e.message}`));
    done.suppliers[name] = id; wj("imp-done.json", done); console.log("ผู้ขาย (เพิ่ม)", name, id);
  }
}

async function stepProducts() {
  const f = fileData(), P = rj("imp-plan.json"), { done } = dbView();
  const todo = P.pPlan.filter((x) => x.action === "สร้าง" && !done.products[x.sku]);
  const fix = P.pPlan.filter((x) => x.action === "มีแล้ว-แก้ชื่อ" && !done.renamed[x.sku]);
  console.log(`สร้าง ${todo.length} · แก้ชื่อ ${fix.length}`);
  let n = 0;
  for (const x of todo) {
    const v = f.products.find((p) => p.row === x.row).v;
    const req = toCreateRequest("products", v);
    try {
      const d = await post("/api/master-data", { action: "create", entity: "products", id: `PROD-${Date.now()}-${x.row}`, autoSku: !v.sku, ...req });
      done.products[x.sku] = d.id;
    } catch (e) { if (quota(e)) { wj("imp-done.json", done); throw e; } console.log(`✗ แถว ${x.row} ${x.sku}: ${e.message}`); continue; }
    if (++n % 25 === 0) { wj("imp-done.json", done); console.log(`… ${n}/${todo.length}`); }
  }
  wj("imp-done.json", done);
  for (const x of fix) {
    const name = f.products.find((p) => p.row === x.row).v.name;
    try { await post("/api/master-data", { action: "update", entity: "products", id: x.id, scope: "group", changes: { name, productName: name } }); done.renamed[x.sku] = x.id; }
    catch (e) { if (quota(e)) { wj("imp-done.json", done); throw e; } console.log(`✗ แก้ชื่อ ${x.sku}: ${e.message}`); }
  }
  wj("imp-done.json", done);
  console.log(`สร้างแล้วรวม ${Object.keys(done.products).length} · แก้ชื่อ ${Object.keys(done.renamed).length}`);
}

async function stepRef() {
  const f = fileData(), P = rj("imp-plan.json"), { done, products } = dbView();
  const idx = skuIndex(products), bySku = new Map([...idx].map(([k, p]) => [k, p.id]));
  done.refCreated = done.refCreated || {};
  const items = [];
  for (const x of P.refPlan) {
    if (x.action === "มีแล้ว") continue;
    const r = f.ref.find((y) => y.code === x.code);
    let pid = "";
    if (x.action === "ผูก") pid = bySku.get(x.sku) || "";
    else {
      pid = done.refCreated[x.code] || "";
      if (!pid) {
        const svc = isServiceCategory(r.category), unit = r.unit;
        const d = await post("/api/master-data", { action: "create", entity: "products", autoSku: true, data: { name: r.name, productName: r.name, description: r.nameEn, category: r.category || (svc ? "งานบริการ" : "general"), unit, baseUnit: unit, itemType: svc ? "SERVICE" : "PRODUCT", productType: svc ? "SERVICE" : "PHYSICAL", lifecycleStatus: "ACTIVE", isActive: true, taxType: "VAT_7", vatType: "VAT_7" } });
        pid = done.refCreated[x.code] = d.id; wj("imp-done.json", done);
      }
    }
    if (!pid) { console.log(`✗ ไม่พบสินค้าของ ${x.code} (${x.sku})`); continue; }
    items.push({ row: r, productId: pid, per: x.per || 1 });
  }
  const d = await post("/api/inventory/ref-prices", { action: "apply", items });
  done.ref = true; wj("imp-done.json", done);
  console.log(`ราคากลาง ผูก ${d.linked} · ถอดรหัสซ้ำ ${d.unlinked} · สร้างสินค้ากลาง ${Object.keys(done.refCreated).length}`);
}

async function stepPrices() {
  const f = fileData(), P = rj("imp-plan.json"), { done, products } = dbView();
  const bySku = skuIndex(products);
  const sid = (name) => { const m = P.supMap[name]; return m?.isNew ? done.suppliers[name] : m?.ids.length === 1 ? m.ids[0] : (rj("imp-supplier-choice.json", {})[name] || ""); };
  const items = [], aliases = []; const skip = {};
  for (const r of f.prices) {
    const why = r.errors.length ? "ข้อมูลไม่ครบ" : !sid(r.supplierName) ? "ไม่มีผู้ขาย" : !bySku.get(U(r.sku)) ? "ไม่พบสินค้า" : null;
    const p = bySku.get(U(r.sku)), price = !why ? priceInProductUnit(r.price, r.unit, p) : null;
    if (why || price === null) { const k = why || "หน่วยไม่ตรง"; skip[k] = (skip[k] || 0) + 1; continue; }
    items.push({ productId: p.id, supplierId: sid(r.supplierName), supplierSku: r.supplierSku, kind: r.kind, price, priceDate: r.priceDate, ref: r.ref, note: r.note, project: r.project });
  }
  for (const name of Object.keys(P.supMap)) { const id = sid(name); if (id && !P.supMap[name].isNew) aliases.push({ name, supplierId: id }); }
  let applied = 0, skipped = 0;
  for (let i = done.prices || 0; i < items.length; i += 300) {
    const d = await post("/api/procurement/supplier-prices", { action: "apply", items: items.slice(i, i + 300), aliases: i === 0 ? aliases : [] });
    applied += d.applied; skipped += d.skipped.length; done.prices = i + 300; wj("imp-done.json", done);
    console.log(`… ${Math.min(i + 300, items.length)}/${items.length}`);
  }
  console.log(`ราคาผู้ขาย บันทึก ${applied} · ข้าม ${skipped} · ไม่ส่ง ${JSON.stringify(skip)} · ชื่อที่จำไว้ ${aliases.length}`);
}

/** แก้ข้อมูลเดิม (ผู้ใช้อนุมัติ 2026-11-28): รหัส Snap-in ชน · หน่วยตามไฟล์ (ไม่มีความเคลื่อนไหวสต็อก) · ลบสินค้าที่นำเข้าซ้ำ 25 พ.ย. (เก็บของเดิม ใช้ชื่อ/รุ่นที่สะอาดกว่า) */
async function stepFix() {
  const { adminDb: db } = await import("@/lib/firebase-admin");
  const P = rj("imp-plan.json"), { s, done } = dbView(), im = rj("imp-map.json");
  done.fix = done.fix || {};
  const byId = new Map(s.groupProducts.map((p) => [p.id, p]));
  // 1) Snap-in Plate: OT-LNK-2200 → CB-LNK-UF2200 (คืนรหัส OT-LNK-2200 ให้งาน Fusion Splice ตามไฟล์)
  const snap = s.groupProducts.find((p) => U(p.sku) === "OT-LNK-2200" && p.isDeleted !== true);
  if (snap && !done.fix.sku) { await post("/api/master-data", { action: "update", entity: "products", id: snap.id, scope: "group", changes: { sku: "CB-LNK-UF2200" } }); done.fix.sku = snap.id; wj("imp-done.json", done); console.log("รหัส", snap.id, "OT-LNK-2200 → CB-LNK-UF2200"); }
  // 2) หน่วยตามไฟล์
  done.fix.units = done.fix.units || {};
  for (const x of P.pPlan.filter((x) => x.id && x.dbUnit && x.unit && x.dbUnit !== x.unit)) {
    if (done.fix.units[x.id]) continue;
    const moved = !(await db.collection(`companies/${C}/stock_movements`).where("productId", "==", x.id).limit(1).get()).empty;
    if (moved) { console.log(`ข้ามหน่วย ${x.dbSku}: มีความเคลื่อนไหวสต็อกแล้ว`); done.fix.units[x.id] = "skip-moved"; continue; }
    await post("/api/master-data", { action: "update", entity: "products", id: x.id, scope: "group", changes: { unit: x.unit, baseUnit: x.unit } });
    done.fix.units[x.id] = `${x.dbUnit}→${x.unit}`; wj("imp-done.json", done);
  }
  console.log("หน่วย", JSON.stringify(Object.values(done.fix.units).reduce((m, v) => ((m[String(v).startsWith("skip") ? v : "เปลี่ยน"] = (m[String(v).startsWith("skip") ? v : "เปลี่ยน"] || 0) + 1), m), {})));
  // 3) สินค้าที่นำเข้าซ้ำ 25 พ.ย.
  done.fix.dups = done.fix.dups || {};
  const claimed = new Set(Object.values(im.map).map((v) => v[0]));
  for (const d of rj("imp-olddups.json", [])) {
    if (!d.origExists || !d.dups.length) continue;
    for (const [dupId] of d.dups) {
      if (done.fix.dups[dupId]) continue;
      if (claimed.has(dupId)) { console.log(`ข้าม ${dupId}: ถูกจับคู่กับแถวในไฟล์`); continue; }
      const dup = byId.get(dupId), orig = byId.get(d.origId);
      try {
        await post("/api/master-data", { action: "remove", entity: "products", id: dupId });
        await post("/api/master-data", { action: "update", entity: "products", id: d.origId, scope: "group", changes: { name: dup.name, productName: dup.name, ...(!orig.model && dup.model ? { model: dup.model } : {}) } });
        done.fix.dups[dupId] = d.origId; wj("imp-done.json", done);
        console.log(`ลบซ้ำ ${dup.sku} · เก็บ ${orig.sku} ชื่อ "${String(dup.name).slice(0, 50)}"`);
      } catch (e) { if (quota(e)) throw e; console.log(`✗ ${dup?.sku}: ${e.message}`); done.fix.dups[dupId] = `ไม่ได้: ${e.message}`; wj("imp-done.json", done); }
    }
  }
}

/** สินค้าที่มีเฉพาะในไฟล์ราคาผู้ขาย (ผู้ใช้อนุมัติ 2026-11-28) — สร้างจาก รายการ/ยี่ห้อ/รุ่น/หน่วย ในไฟล์ราคา */
const EXTRA_ALIAS = { "OT-DAH-ASI3214AW": "AC-DAH-ASI3214AW" };
async function stepExtra() {
  const f = fileData(), { products, done } = dbView(), idx = skuIndex(products);
  done.extra = done.extra || {};
  const prefixCat = {}; for (const p of f.products) { const k = String(p.v.sku).slice(0, 2); prefixCat[k] = prefixCat[k] || {}; prefixCat[k][p.v.category] = (prefixCat[k][p.v.category] || 0) + 1; }
  const catOf = (sku) => { const m = prefixCat[String(sku).slice(0, 2)]; return m ? Object.entries(m).sort((a, b) => b[1] - a[1])[0][0] : ({ CT: "กล้องวงจรปิด (CCTV)", DP: "จอภาพ ภาพและเสียง", PC: "คอมพิวเตอร์และอุปกรณ์", PW: "ระบบไฟฟ้า", AC: "ระบบควบคุมการเข้าออก", OT: "อื่น ๆ" }[String(sku).slice(0, 2)] || "อื่น ๆ"); };
  const seen = new Set();
  for (const r of f.prices) {
    const sku = U(r.sku);
    if (!sku || sku.includes(",") || seen.has(sku) || idx.has(sku) || EXTRA_ALIAS[sku] || done.extra[sku] || !(r.price > 0)) continue;
    seen.add(sku);
    const raw = aoa("NEXUS-ราคาผู้ขาย-2026-11-24_Rev1.xlsx", "ราคาผู้ขาย")[r.rowNo - 1];
    const brand = String(raw[4] || "").trim(), model = String(raw[5] || r.supplierSku || "").trim();
    let name = String(r.name || "").replace(/^[-\s]+/, "").trim();
    if (!name || name.toLowerCase() === brand.toLowerCase()) name = [brand, model].filter(Boolean).join(" ");
    const unit = r.unit || "ชิ้น";
    const d = await post("/api/master-data", { action: "create", entity: "products", id: `PROD-${Date.now()}-x${r.rowNo}`, data: {
      sku, name, productName: name, brand, model, unit, baseUnit: unit, category: catOf(sku), itemType: "PRODUCT", productType: "PRODUCT", type: "PRODUCT",
      lifecycleStatus: "DRAFT", isActive: true, taxType: "VAT_7", vatType: "VAT_7", importedFrom: "excel", description: `สร้างจากไฟล์ราคาผู้ขาย 2026-11-24 (${r.supplierName}) — ตรวจชื่อ/สเปกก่อนใช้`,
    } }).catch((e) => { if (quota(e)) throw e; console.log(`✗ ${sku}: ${e.message}`); return null; });
    if (d) { done.extra[sku] = d.id; wj("imp-done.json", done); console.log("สร้าง", sku, `"${name}"`, unit, catOf(sku)); }
  }
}

/** ตรวจยอดสุดท้าย: ทุกแถวในไฟล์มีในระบบ (อ่านฐานข้อมูลครั้งเดียว) */
async function stepVerify() {
  await snapshot();
  const f = fileData(), { s, products, suppliers } = dbView();
  const idx = skuIndex(products);
  const full = new Map(s.groupProducts.map((p) => [p.id, p]));
  const localSnap = await (await import("@/lib/firebase-admin")).adminDb.collection(`companies/${C}/products`).select("supplierConfig", "bomCode", "refCost").get();
  const loc = new Map(localSnap.docs.map((d) => [d.id, d.data()]));
  const miss = [], nameDiff = [];
  for (const p of f.products) { const e = idx.get(U(p.v.sku)); if (!e) { miss.push(p.v.sku); continue; } const g = full.get(e.id); if (g && g.name !== p.v.name) nameDiff.push(p.v.sku); }
  const codes = new Set([...loc.values()].map((x) => x.bomCode).filter(Boolean));
  const refMiss = f.ref.filter((r) => !codes.has(r.code)).map((r) => r.code);
  const supMiss = f.suppliers.filter((r) => !suppliers.some((x) => supNames(x).some((n) => N(n) === N(r.v.name)))).map((r) => r.v.name);
  let priced = 0, priceRows = 0, priceMiss = [];
  for (const r of f.prices) { if (r.errors.length) continue; const p = idx.get(U(r.sku)); if (!p) { priceMiss.push(r.sku); continue; } const cfg = loc.get(p.id)?.supplierConfig || []; priceRows++; if (cfg.some((c) => (r.kind === "LIST" ? c.listPrice : c.quotedCost) > 0)) priced++; }
  console.log(`VERIFY สินค้า ${f.products.length}: ไม่พบ ${miss.length} ${miss.slice(0, 10).join(" ")} · ชื่อไม่ตรงไฟล์ ${nameDiff.length} ${nameDiff.slice(0, 5).join(" ")}`);
  console.log(`VERIFY ผู้ขาย 11: ไม่พบ ${supMiss.length} ${supMiss.join(", ")} · ราคากลาง ${f.ref.length}: ไม่มี ${refMiss.length} ${refMiss.slice(0, 10).join(" ")}`);
  console.log(`VERIFY ราคาผู้ขาย (แถวที่ข้อมูลครบ ${priceRows + priceMiss.length}): สินค้ามีราคาผู้ขายแล้ว ${priced}/${priceRows} · ไม่พบสินค้า ${priceMiss.length} ${[...new Set(priceMiss)].slice(0, 8).join(" ")}`);
}

it(`import step: ${STEP}`, async () => {
  if (STEP === "fix") await stepFix();
  else if (STEP === "verify") await stepVerify();
  else if (STEP === "extra") await stepExtra();
  else if (STEP === "snapshot") await snapshot();
  else if (STEP === "plan") plan();
  else if (STEP === "suppliers") await stepSuppliers();
  else if (STEP === "products") await stepProducts();
  else if (STEP === "ref") await stepRef();
  else if (STEP === "prices") await stepPrices();
}, 3 * 3600e3);
