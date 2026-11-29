// @ts-nocheck
// จับคู่สินค้าในไฟล์ ↔ สินค้าในระบบ (ไม่แตะฐานข้อมูล อ่าน imp-db.json) → imp-map.json { SKU ในไฟล์: [id ระบบ, วิธี, SKU ระบบ] }
//  ลำดับ: รุ่นตรง (ชื่อคล้าย) > SKU ตรง (ชื่อคล้าย) > ชื่อตรง · สินค้าระบบ 1 ตัวจับได้ 1 แถว · SKU ตรงแต่ชื่อคนละเรื่อง = ชนกัน ไม่จับ
import fs from "node:fs";
import * as XLSX from "D:/NEXUS-ERP/node_modules/xlsx";
import { IMPORT_TEMPLATES, mapHeaders, parseRows } from "@/lib/import/templates";
const S = "D:/NEXUS-ERP/scripts/import-2026-11/"; // ไฟล์สถานะอยู่ในโฟลเดอร์นี้ (imp-*.json)
const U = (v) => String(v ?? "").trim().toUpperCase();
const M = (v) => U(v).replace(/[^A-Z0-9]/g, "");
const NM = (v) => String(v ?? "").toLowerCase().replace(/^link\s*:\s*/, "").replace(/\((us|uf|ul|sv|g\d?)-[^)]*\)\s*$/i, "").replace(/[\[\]{}()'"‘’“”=°]/g, "").replace(/\s+/g, " ").trim();
const tok = (s) => new Set(NM(s).toUpperCase().split(/[^A-Z0-9ก-๙]+/).filter((x) => x.length > 1));
const sim = (a, b) => { const A = tok(a), B = tok(b); let i = 0; for (const x of A) if (B.has(x)) i++; return i / Math.max(1, Math.min(A.size, B.size)); };

it("match", () => {
  const snap = JSON.parse(fs.readFileSync(S + "imp-db.json", "utf8"));
  const loc = new Set(snap.companyProducts.map((p) => p.id));
  const sys = snap.groupProducts.filter((p) => loc.has(p.id) && p.isDeleted !== true);
  const pa = XLSX.utils.sheet_to_json(XLSX.readFile("D:/NEXUS-ERP/file/NEXUS-นำเข้า-สินค้า-ผู้ขาย-InterLink-2026-11-24_Rev2.xlsx").Sheets["สินค้า-บริการ"], { header: 1, defval: "" });
  const pt = IMPORT_TEMPLATES.products;
  const file = parseRows(pt, pa.slice(1), mapHeaders(pt, pa[0]).index).map((r) => ({ row: r.rowNo, ...r.values }));
  const idx = (key) => { const m = new Map(); for (const p of sys) { const k = key(p); if (k) (m.get(k) || m.set(k, []).get(k)).push(p); } return m; };
  const bySku = idx((p) => U(p.sku)), byModel = idx((p) => (M(p.model).length >= 4 ? M(p.model) : "")), byName = idx((p) => NM(p.name));
  const claimed = new Map(), map = {}, collide = [], weak = [];
  const take = (f, p, via) => { if (claimed.has(p.id)) return false; claimed.set(p.id, f.sku); map[U(f.sku)] = [p.id, via, p.sku, p.name]; return true; };
  // รอบ 1 รุ่น · รอบ 2 SKU · รอบ 3 ชื่อ (แถวที่ยังไม่จับ)
  for (const f of file) { const c = (byModel.get(M(f.model)) || []).filter((p) => sim(f.name, p.name) >= 0.3); if (M(f.model).length >= 4 && c.length) take(f, c[0], "รุ่น"); }
  for (const f of file) {
    if (map[U(f.sku)]) continue;
    const p = (bySku.get(U(f.sku)) || [])[0]; if (!p) continue;
    if (sim(f.name, p.name) >= 0.3 || NM(f.name) === NM(p.name)) { if (!take(f, p, "SKU")) weak.push([f.sku, "SKU ถูกใช้แล้ว"]); }
    else collide.push([f.sku, f.name, p.sku, p.name]);
  }
  for (const f of file) { if (map[U(f.sku)]) continue; const c = (byName.get(NM(f.name)) || []).find((p) => !claimed.has(p.id)); if (c) take(f, c, "ชื่อ"); }
  const none = file.filter((f) => !map[U(f.sku)]);
  const via = {}; for (const v of Object.values(map)) via[v[1]] = (via[v[1]] || 0) + 1;
  // SKU ในไฟล์ที่ชนกับสินค้าระบบตัวอื่น (ต้องสร้างใหม่แต่ SKU ถูกใช้แล้ว)
  const newButSkuTaken = none.filter((f) => bySku.has(U(f.sku)));
  const L = [`ไฟล์ ${file.length} · ระบบ ${sys.length} · จับคู่ ${Object.keys(map).length} ${JSON.stringify(via)} · ใหม่จริง ${none.length}`,
    `SKU ชนกัน (SKU เดียวกัน คนละสินค้า) ${collide.length}:`, ...collide.map((c) => `   ${c[0]} ไฟล์ "${c[1].slice(0, 50)}" ≠ ระบบ "${c[3].slice(0, 50)}"${map[U(c[0])] ? ` → จับใหม่ด้วย${map[U(c[0])][1]}: ${map[U(c[0])][2]}` : ""}`),
    `ใหม่จริงแต่ SKU ถูกสินค้าอื่นใช้อยู่ ${newButSkuTaken.length} ${newButSkuTaken.map((f) => f.sku).join(" ")}`,
    `จับด้วยชื่อ:`, ...Object.entries(map).filter(([, v]) => v[1] === "ชื่อ").slice(0, 20).map(([k, v]) => `   ${k} → ${v[2]} "${String(v[3]).slice(0, 50)}"`),
    `อื่น ๆ ${weak.length} ${weak.slice(0, 5).join(" ")}`];
  // ความคล้ายต่ำสุดของคู่ที่จับได้ (ตรวจตา)
  const low = Object.entries(map).map(([k, v]) => [k, v, sim(file.find((f) => U(f.sku) === k).name, v[3])]).sort((a, b) => a[2] - b[2]).slice(0, 10);
  L.push("คู่ที่ชื่อคล้ายน้อยสุด:", ...low.map(([k, v, s]) => `   ${s.toFixed(2)} ${v[1]} ${k} → ${v[2]} | ไฟล์ "${file.find((f) => U(f.sku) === k).name.slice(0, 45)}" | ระบบ "${String(v[3]).slice(0, 45)}"`));
  fs.writeFileSync(S + "analyze-dup.txt", L.join("\n"));
  fs.writeFileSync(S + "imp-map.json", JSON.stringify({ map, none: none.map((f) => f.sku), newButSkuTaken: newButSkuTaken.map((f) => f.sku) }, null, 1));
});
