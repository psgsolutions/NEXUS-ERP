// แก้หมวด/หมวดย่อยของสินค้า 33 รหัสที่สร้างจากไฟล์ราคาผู้ขาย ให้ตรงกับสินค้าเดิมชนิดเดียวกัน (ผู้ใช้สั่ง 2026-11-29) — ผ่าน /api/master-data update
const path = require("path"); const fs = require("fs");
const root = "D:/NEXUS-ERP"; process.chdir(root);
require(path.join(root, "node_modules/@next/env")).loadEnvConfig(root);
const admin = require(path.join(root, "node_modules/firebase-admin"));
admin.initializeApp({ credential: admin.credential.cert({ projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\n/g, "\n") }) });
const SOLAR = "ระบบโซลาร์เซลล์", CCTV = "กล้องวงจรปิด (CCTV)";
const MAP = {
  "SL-LNK-PV1040AB1": [SOLAR, "อุปกรณ์โซลาร์เซลล์/พลังงาน"], "SL-LNK-PV1040AR1": [SOLAR, "อุปกรณ์โซลาร์เซลล์/พลังงาน"],
  "SL-LNK-PV1060AB1": [SOLAR, "อุปกรณ์โซลาร์เซลล์/พลังงาน"], "SL-LNK-PV1060AR1": [SOLAR, "อุปกรณ์โซลาร์เซลล์/พลังงาน"],
  "SL-LNK-CB1002AS": [SOLAR, "อุปกรณ์โซลาร์เซลล์/พลังงาน"], "SL-LNK-CB1086AS": [SOLAR, "อุปกรณ์โซลาร์เซลล์/พลังงาน"],
  "CT-DAH-DHINVR4432XI": [CCTV, "เครื่องบันทึกภาพ (NVR)"], "CT-DAH-DHINVR5432EI": [CCTV, "เครื่องบันทึกภาพ (NVR)"], "CT-DAH-DHINVR5216EI2": [CCTV, "เครื่องบันทึกภาพ (NVR)"],
  "CT-DAH-DHIPCHDW4431VSA": [CCTV, "กล้อง IP"], "CT-DAH-DHSD49225DBHNY": [CCTV, "กล้อง IP"], "CT-DAH-DHIPCHFW4431TC1SA": [CCTV, "กล้อง IP"],
  "CT-DAH-DHSD5A232GBHNR": [CCTV, "กล้อง IP"], "CT-DAH-DHIPCHDBW1239E1AIL": [CCTV, "กล้อง IP"], "CT-DAH-DHIPCHFW1239TL1AIL": [CCTV, "กล้อง IP"],
  "CT-DAH-PFA130E": [CCTV, "อุปกรณ์เสริมกล้อง"],
  "OT-NOT-L05NXWI": [CCTV, "ซอฟต์แวร์/ไลเซนส์ VMS"], "OT-NOT-L01NXWI": [CCTV, "ซอฟต์แวร์/ไลเซนส์ VMS"], "OT-NOT-L08NXWI": [CCTV, "ซอฟต์แวร์/ไลเซนส์ VMS"],
  "NW-DAH-DHCS421816ET240V2": ["ระบบเครือข่าย", "สวิตช์ PoE"], "NW-DAH-DHCS422624ET375V2": ["ระบบเครือข่าย", "สวิตช์ PoE"],
  "DP-DAH-LM25E231BN": ["จอภาพ ภาพและเสียง", "จอมอนิเตอร์"], "DP-DAH-LM24B201S": ["จอภาพ ภาพและเสียง", "จอมอนิเตอร์"],
  "PC-SGT-ST10000VE001": ["คอมพิวเตอร์และอุปกรณ์", "ฮาร์ดดิสก์ (HDD)"],
  "PW-CBP-OLS2000EA": ["ระบบสำรองไฟ", "เครื่องสำรองไฟ (UPS)"],
  "AC-DAH-DHIASI7214SW": ["ระบบควบคุมการเข้า-ออก", "เครื่องสแกนใบหน้า"],
  "SL-HUA-DTSU666H250A": [SOLAR, "อุปกรณ์โซลาร์เซลล์/พลังงาน"], "NW-HUA-SDONGLEA05": [SOLAR, "อุปกรณ์โซลาร์เซลล์/พลังงาน"],
  "PC-HUA-MERC1300WPL25": [SOLAR, "Optimizer"],
  "SL-JSR-JAM72S30545MR": [SOLAR, "แผงโซลาร์เซลล์"], "SL-JSR-JAM72S30550MR": [SOLAR, "แผงโซลาร์เซลล์"],
  "PC-HUA-LUNA20007E1": [SOLAR, "แบตเตอรี่"], "SL-HUA-LUNA200010KWC1": [SOLAR, "แบตเตอรี่"],
};
(async () => {
  const extra = JSON.parse(fs.readFileSync("scripts/import-2026-11/imp-done.json", "utf8")).extra;
  const u = await admin.auth().getUserByEmail("sadmin@admin.com"); const KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const r = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: await admin.auth().createCustomToken(u.uid), returnSecureToken: true }) })).json();
  let ok = 0;
  for (const [sku, id] of Object.entries(extra)) {
    const m = MAP[sku]; if (!m) { console.log("ไม่มีในตาราง", sku); continue; }
    const res = await fetch("http://localhost:3000/api/master-data", { method: "POST", signal: AbortSignal.timeout(120000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${r.idToken}` }, body: JSON.stringify({ companyId: "COM-NEXUS-01", action: "update", entity: "products", id, scope: "group", changes: { category: m[0], subCategory: m[1] } }) });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.success !== false) ok++; else console.log("✗", sku, res.status, d.error || "");
  }
  console.log(`แก้หมวดแล้ว ${ok}/${Object.keys(extra).length}`); process.exit(0);
})();
