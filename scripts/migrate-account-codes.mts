/**
 * ย้ายรหัสบัญชีรุ่นเก่า (213100, 115100, 41100 ...) ในข้อมูลเดิมให้เป็นรูปแบบเดียว XXXX-XX
 * แผนและขั้นตอนเต็ม: docs/ACCOUNT_CODE_MIGRATION_TH.md
 *
 *   node --experimental-strip-types --no-warnings scripts/migrate-account-codes.mts                 # ตรวจอย่างเดียว (ค่าเริ่มต้น)
 *   node --experimental-strip-types --no-warnings scripts/migrate-account-codes.mts --company=COM-1  # เฉพาะบริษัทเดียว
 *   node --experimental-strip-types --no-warnings scripts/migrate-account-codes.mts --apply          # เขียนจริง
 *
 * - ใช้ service account จาก .env.local (FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY) เหมือน scripts/backup-firestore.mjs
 * - แก้เฉพาะรหัสบัญชีในบรรทัด เก็บรหัสเดิมไว้ที่ legacyAccountCode ของบรรทัดนั้น ไม่แตะยอดเงิน สถานะ หรือวันที่
 * - บรรทัดที่ "ต้องตรวจ" (ชื่อบัญชีเดิมไม่ตรงผังบัญชี / ไม่มีรหัสในผัง) ไม่ถูกแก้ — แสดงรายการให้คนตัดสิน
 * - รันซ้ำได้: เอกสารที่แก้แล้วเป็น XXXX-XX จะไม่มีอะไรให้แก้อีก
 * - สำรองข้อมูลก่อน --apply เสมอ: node scripts/backup-firestore.mjs
 */
import { createRequire } from "node:module";
import path from "node:path";
import { planAccountCodeFixes, type AccountCodeFix } from "../src/lib/chart-of-accounts.ts";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
require(path.join(root, "node_modules/@next/env")).loadEnvConfig(root);
const admin = require(path.join(root, "node_modules/firebase-admin"));

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const APPLY = process.argv.includes("--apply");
const onlyCompany = arg("company") || "";

// FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 = ทดลองกับ Emulator (ไม่ต้องมี service account)
admin.initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId: process.env.GCLOUD_PROJECT || "demo-nexus" } : {
  credential: admin.credential.cert({
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: String(process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
  }),
});
const db = admin.firestore();

// ที่เก็บรหัสบัญชี: สมุดรายวัน (บรรทัด lines/items) และรหัสบัญชีรายได้ของบรรทัดใบเสนอราคา/ใบสั่งขาย
const TARGETS: { group: string; arrays: string[]; fields: string[] }[] = [
  { group: "journal_entries", arrays: ["lines", "items"], fields: ["accountCode", "accountId", "code"] },
  { group: "quotations", arrays: ["items", "lines"], fields: ["glAccountId", "incomeAccountId"] },
  { group: "sales_orders", arrays: ["items", "lines"], fields: ["glAccountId", "incomeAccountId"] },
];

const companyOf = (ref: any, data: any) => String(data.companyId || data.company_id || (ref.path.startsWith("companies/") ? ref.path.split("/")[1] : ""));

let docsScanned = 0, docsToFix = 0, linesFixed = 0, linesReview = 0;
const bySource = new Map<string, number>();
const byMapping = new Map<string, number>();
const reviews: string[] = [];
let batch = db.batch(), pending = 0;
const flush = async () => { if (pending) { await batch.commit(); batch = db.batch(); pending = 0; } };

for (const t of TARGETS) {
  const snap = await db.collectionGroup(t.group).get();
  for (const d of snap.docs) {
    const data = d.data();
    if (onlyCompany && companyOf(d.ref, data) !== onlyCompany) continue;
    docsScanned++;
    const update: Record<string, any> = {};
    for (const arrName of t.arrays) {
      const arr = data[arrName];
      if (!Array.isArray(arr)) continue;
      const fixes: AccountCodeFix[] = planAccountCodeFixes(arr, t.fields);
      const apply = fixes.filter((f) => !f.review);
      for (const f of fixes) {
        if (f.review) { linesReview++; reviews.push(`${d.ref.path} ${arrName}[${f.index}].${f.field}: ${f.from} -> ${f.to} — ${f.review}`); }
      }
      if (!apply.length) continue;
      const next = arr.map((l: any) => ({ ...l }));
      for (const f of apply) {
        next[f.index][f.field] = f.to;
        next[f.index].legacyAccountCode = f.from;
        linesFixed++;
        bySource.set(f.source, (bySource.get(f.source) || 0) + 1);
        byMapping.set(`${f.from} -> ${f.to}`, (byMapping.get(`${f.from} -> ${f.to}`) || 0) + 1);
      }
      update[arrName] = next;
    }
    if (!Object.keys(update).length) continue;
    docsToFix++;
    if (APPLY) {
      batch.update(d.ref, { ...update, accountCodesMigratedAt: admin.firestore.FieldValue.serverTimestamp(), accountCodesMigratedBy: "scripts/migrate-account-codes.mts" });
      if (++pending >= 400) await flush();
    }
  }
}
await flush();

console.log(`\n${APPLY ? "เขียนจริง" : "ตรวจอย่างเดียว (dry-run) — เพิ่ม --apply เพื่อเขียน"}${onlyCompany ? ` · บริษัท ${onlyCompany}` : ""}`);
console.log(`ตรวจ ${docsScanned} เอกสาร · ต้องแก้ ${docsToFix} เอกสาร ${linesFixed} บรรทัด · ต้องให้คนตรวจ ${linesReview} บรรทัด`);
console.log("วิธีแปลง:", Object.fromEntries(bySource));
for (const [m, n] of Array.from(byMapping.entries()).sort((a, b) => b[1] - a[1])) console.log(`  ${m}  ×${n}`);
if (reviews.length) {
  console.log("\nต้องตรวจ (ไม่ได้แก้):");
  for (const r of reviews.slice(0, 200)) console.log("  " + r);
  if (reviews.length > 200) console.log(`  ... อีก ${reviews.length - 200} บรรทัด`);
}
process.exit(0);
