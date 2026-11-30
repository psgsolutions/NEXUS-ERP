// @ts-nocheck
/**
 * คำนวณสูตรงานบริการ BOM ใหม่ (แบบประหยัดโควตา) — อ่านเฉพาะสินค้าที่มีรหัสราคากลาง (~270 รายการ) ไม่ต้องเปิดหน้าจอ
 *  RESEED_KINDS="FIBER"  (คั่นด้วย , · ค่าเริ่มต้น FIBER)   RESEED_APPLY=1 เขียนจริง (ไม่ใส่ = แสดงผลอย่างเดียว)
 *  ใช้สูตรที่เก็บในงานบริการ (รวมที่ผู้ใช้แก้จากตารางขยาย) ไม่ทับด้วยสูตรในโค้ด · แก้เฉพาะ serviceRecipe ราคาขายเดิมไม่เปลี่ยน
 *  เขียนผ่าน /api/master-data (ต้องรัน npm run dev)
 */
import { loadEnvConfig } from "D:/NEXUS-ERP/node_modules/@next/env";
const _env = process.env.NODE_ENV; (process.env as any).NODE_ENV = "development"; loadEnvConfig("D:/NEXUS-ERP", true); (process.env as any).NODE_ENV = _env;
import { bomToRecipe, defaultInputs, expandBom, normalizeBomSettings, normalizeBomSpec, PRODUCT_CODE_PREFIX } from "@/lib/bom";
import { bomKind } from "@/lib/bom-kinds";
import { bomRefUnitCost } from "@/lib/ref-prices";

const C = "COM-NEXUS-01", G = "COM-NEXUS-01";
const KINDS = (process.env.RESEED_KINDS || "FIBER").split(",").map((x) => x.trim()).filter(Boolean);
const APPLY = process.env.RESEED_APPLY === "1";

it(`reseed ${KINDS.join(",")}${APPLY ? " (เขียนจริง)" : " (ดูอย่างเดียว)"}`, async () => {
  const { adminDb: db, adminAuth } = await import("@/lib/firebase-admin");
  const loc = await db.collection(`companies/${C}/products`).where("bomCode", ">", "").get();
  const rows = loc.docs.filter((d) => d.get("isDeleted") !== true);
  const grp = await db.getAll(...rows.map((d) => db.doc(`groups/${G}/products/${d.id}`)), { fieldMask: ["sku", "name", "unit", "isDeleted"] });
  const prods = rows.map((d, i) => ({ id: d.id, ...(grp[i].data() || {}), ...d.data() })).filter((p) => p.isDeleted !== true);
  const byCode = new Map(prods.map((p) => [String(p.bomCode), p]));
  const byId = new Map(prods.map((p) => [p.id, p]));
  const settings = normalizeBomSettings((await db.doc(`companies/${C}/settings/bom`).get()).data() || {});

  // สินค้าที่เพิ่มเองในสูตร (@รหัสสินค้า) ที่ไม่มีรหัสราคากลาง → อ่านเพิ่มเฉพาะตัวที่ใช้
  const targets = KINDS.flatMap((k) => { const kind = bomKind(k); if (!kind) throw new Error(`ไม่รู้จักหมวด ${k}`); return kind.variants.map((v) => ({ kind, v, p: byCode.get(v.bomCode) })); });
  const extraIds = [...new Set(targets.flatMap((t) => (t.p?.serviceRecipe?.bom?.comps || []).map((c) => String(c.code)).filter((c) => c.startsWith(PRODUCT_CODE_PREFIX)).map((c) => c.slice(PRODUCT_CODE_PREFIX.length))))].filter((id) => !byId.has(id));
  for (const id of extraIds) { const [g, l] = await db.getAll(db.doc(`groups/${G}/products/${id}`), db.doc(`companies/${C}/products/${id}`)); if (l.exists) byId.set(id, { id, ...(g.data() || {}), ...l.data() }); }

  const resolve = (code) => {
    const p = code.startsWith(PRODUCT_CODE_PREFIX) ? byId.get(code.slice(PRODUCT_CODE_PREFIX.length)) : byCode.get(code);
    if (!p) return null;
    const c = bomRefUnitCost(p);
    return { productId: p.id, sku: p.sku, name: p.name, unit: c.unit, cost: c.cost, status: p.refCostStatus || "", ...(c.per > 1 ? { per: c.per, baseUnit: p.unit } : {}) };
  };

  let token = "";
  if (APPLY) {
    const u = await adminAuth.getUserByEmail("sadmin@admin.com");
    const r = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: await adminAuth.createCustomToken(u.uid), returnSecureToken: true }) })).json();
    token = r.idToken;
  }
  for (const { kind, v, p } of targets) {
    if (!p) { console.log(`✗ ${v.bomCode} ไม่มีงานบริการ`); continue; }
    const spec = normalizeBomSpec(p.serviceRecipe?.bom) || kind.spec(v.key);
    const inputs = { ...defaultInputs(spec, settings), ...(p.serviceRecipe?.bomInputs || {}) };
    const res = expandBom(spec, inputs, settings, resolve);
    if (res.missing.length) { console.log(`✗ ${v.bomCode} ไม่พบราคากลาง ${res.missing.join(", ")}`); continue; }
    const recipe = { ...bomToRecipe(spec, res.items, kind.unit), bomInputs: inputs };
    const line = (m) => `${m.name.slice(0, 22)} ${m.qty}${m.unit}@${m.cost}`;
    const old = new Map((p.serviceRecipe?.materials || []).map((m) => [m.productId, line(m)]));
    const diff = recipe.materials.filter((m) => old.get(m.productId) !== line(m)).map((m) => `${old.get(m.productId) || "(ใหม่)"} → ${line(m)}`);
    console.log(`${v.bomCode}: ต่างจากเดิม ${diff.length} ${diff.join(" | ")}`);
    if (!APPLY || !diff.length) continue;
    const r = await fetch("http://localhost:3000/api/master-data", { method: "POST", signal: AbortSignal.timeout(120000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ companyId: C, action: "update", entity: "products", id: p.id, scope: "company", changes: { serviceRecipe: recipe } }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.success === false) throw new Error(`${v.bomCode}: ${d.error || r.status}`);
    console.log(`   บันทึกแล้ว`);
  }
}, 300000);
