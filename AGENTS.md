## กฎร่วมสำหรับ AI ทุกตัวที่แก้ repo นี้ (Claude, Antigravity/Gemini และอื่น ๆ)

กฎชุดเดียวกันนี้อยู่ใน `AGENTS.md` และ `GEMINI.md` ถ้าแก้กฎ ต้องแก้ทั้งสองไฟล์ให้ตรงกัน

0. **`git pull` ก่อนเริ่มงานทุกครั้ง** มีหลายคนและหลาย AI แก้ repo นี้พร้อมกัน ถ้าไม่ pull ก่อนจะแก้ทับงานล่าสุดของอีกฝั่ง
1. **เงินคำนวณเป็นหน่วยสตางค์ (จำนวนเต็ม)** ใช้ helper ใน `src/lib/money.ts` ห้ามเขียนสูตรเงินเอง เช่น `x * 0.07`, `x / 1.07` หรือ `Math.round(x * 100) / 100`
   - VAT: `vatOf()`, `splitVatInclusive()` · หัก ณ ที่จ่าย: `whtOf()` · ปัดเป็นบาท: `roundBaht()` · แบ่งตามสัดส่วน: `prorateSatang()`
   - ยอดในเอกสารต้องสอดคล้องกันตามตัวเลขที่พิมพ์: ยอดรวม = ก่อน VAT + VAT และ ยอดสุทธิ = ยอดรวม − หัก ณ ที่จ่าย
2. **`companies/{id}/financialLedgers` เขียนผ่าน API (Admin SDK) เท่านั้น** ห้ามเพิ่ม `allow create/update` ใน `firestore.rules` เพราะ allow ของหลาย match รวมกันแบบ OR และจะลบล้าง `apiOnlyCollection` ทันที ข้อมูลบัญชีชุดอื่นก็ใช้หลักเดียวกัน
3. **SUPERADMIN ตรวจจาก custom claim `superadmin: true` อย่างเดียว** ห้ามฝัง uid หรืออีเมลในโค้ดและในกฎ ฝั่งโค้ดใช้ `isSuperAdminAccount(claims)` จาก `src/lib/user-status.ts` ส่วนการตั้งหรือถอนสิทธิ์ใช้ `scripts/set-superadmin-claim.mjs`
4. **รหัสบัญชีใช้รูปแบบ `XXXX-XX` เท่านั้น** เช่น `2121-00` ตามผังใน `src/lib/chart-of-accounts.ts` ห้ามใช้รหัส 6 หลักแบบเก่า (`213100`, `411100`) ถ้ารับรหัสจากภายนอกให้แปลงด้วย `normalizeAccountCode()` ห้ามแปลงเองด้วยการใส่ขีด เพราะ `213100` คือภาษีขาย = `2121-00` ไม่ใช่ `2131-00` ส่วนข้อมูลเก่าดู `docs/ACCOUNT_CODE_MIGRATION_TH.md`
5. **ก่อน push ต้องผ่าน** `npm run typecheck`, `npm run lint`, `npm test` และ `npm run test:rules` (ต้องรันเมื่อแก้ `firestore.rules`)

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
