// สร้าง/อัปเดตงานบริการ BOM 7 หมวด ผ่านปุ่มในหน้าราคากลาง (โค้ดเดียวกับผู้ใช้กด) — เปิดหน้าครั้งเดียว
const path = require("path");
const root = "D:/NEXUS-ERP"; process.chdir(root);
require(path.join(root, "node_modules/@next/env")).loadEnvConfig(root);
const admin = require(path.join(root, "node_modules/firebase-admin"));
if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert({ projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n") }) });
const auth = admin.auth(), S = path.join(root, "scripts/import-2026-11") + "/";
const { chromium } = require(path.join("D:/NEXUS-ERP", "node_modules/playwright"));
const KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY, U = "http://localhost:3000";
const KINDS = (process.argv[2] ? process.argv[2].split(",") : ["สาย LAN", "ไฟเบอร์ออปติก", "กล้องวงจรปิด", "ไฟฟ้า", "โซลาร์เซลล์", "ดาต้าเซ็นเตอร์", "รางและโครงสร้าง"]);
(async () => {
  const b = await chromium.launch(); const errors = [];
  try {
    const u = await auth.getUserByEmail("sadmin@admin.com");
    const r = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: await auth.createCustomToken(u.uid), returnSecureToken: true }) })).json();
    const rec = { uid: u.uid, email: u.email, emailVerified: !!u.emailVerified, isAnonymous: false, providerData: [], stsTokenManager: { refreshToken: r.refreshToken, accessToken: r.idToken, expirationTime: Date.now() + 3500e3 }, createdAt: String(Date.parse(u.metadata.creationTime)), lastLoginAt: String(Date.now()), apiKey: KEY, appName: "[DEFAULT]" };
    const pg = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); pg.on("pageerror", (e) => errors.push(e.message));
    await pg.goto(U + "/login", { waitUntil: "domcontentloaded", timeout: 240000 });
    await pg.evaluate(async ({ record, key }) => { localStorage.setItem("selectedCompanyId", "COM-NEXUS-01"); sessionStorage.setItem("nx_tab_session", "1"); localStorage.setItem("nx_last_active", String(Date.now())); await new Promise((res, rej) => { const q = indexedDB.open("firebaseLocalStorageDb", 1); q.onupgradeneeded = () => q.result.createObjectStore("firebaseLocalStorage", { keyPath: "fbase_key" }); q.onsuccess = () => { const tx = q.result.transaction("firebaseLocalStorage", "readwrite"); tx.objectStore("firebaseLocalStorage").put({ fbase_key: key, value: record }); tx.oncomplete = res; tx.onerror = rej; }; }); }, { record: rec, key: `firebase:authUser:${KEY}:[DEFAULT]` });
    await pg.goto(U + "/inventory/ref-prices", { waitUntil: "domcontentloaded", timeout: 240000 });
    await pg.locator("[data-seed-lan]").waitFor({ timeout: 180000 }); await pg.waitForTimeout(8000);
    for (const name of ["เริ่มใช้งาน", "ข้าม"]) { const x = pg.getByRole("button", { name, exact: true }); if (await x.count()) { await x.first().click().catch(() => {}); await pg.waitForTimeout(400); } }
    await pg.keyboard.press("Escape").catch(() => {});
    for (const k of KINDS) {
      await pg.locator('[role="combobox"][aria-label="หมวดงานบริการ"]').click(); await pg.waitForTimeout(400);
      await pg.locator('[role="option"]', { hasText: k }).first().click(); await pg.waitForTimeout(400);
      await pg.locator("[data-seed-lan]").click(); await pg.waitForTimeout(1200);
      const dlg = pg.locator('div.fixed.inset-0[style*="9999999"]');
      const msg1 = (await dlg.innerText().catch(() => "")).replace(/\s+/g, " ");
      if (/ยังไม่มีราคากลาง/.test(msg1)) { console.log(`✗ ${k}: ${msg1.slice(0, 200)}`); await dlg.getByRole("button").last().click(); continue; }
      await pg.getByRole("button", { name: "ยืนยัน", exact: true }).click();
      await pg.waitForFunction(() => /เรียบร้อย|สร้างไม่สำเร็จ/.test(document.body.innerText), null, { timeout: 300000 });
      const msg = (await dlg.innerText().catch(() => "")).replace(/\s+/g, " ");
      console.log(/เรียบร้อย/.test(msg) ? `✓ ${k}: ${msg.slice(0, 120)}` : `✗ ${k}: ${msg.slice(0, 200)}`);
      await dlg.getByRole("button").last().click(); await pg.waitForTimeout(2500);
    }
    await pg.screenshot({ path: S + "t8-seed.png" });
  } catch (e) { console.log("ERR", e.message.slice(0, 600)); }
  finally { await b.close(); console.log("page errors", errors.length, errors.slice(0, 2).join(" | ")); process.exit(0); }
})();
