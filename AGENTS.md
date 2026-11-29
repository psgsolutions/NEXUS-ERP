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
6. **เขตเวลา สกุลเงิน อัตราภาษี และรูปแบบวันที่/ตัวเลข มาจากตั้งค่าบริษัท ห้ามฝังในโค้ดใหม่** ค่าอยู่ที่ `companies/{id}.settings` อ่านด้วย `resolveCompanySettings()` (`src/lib/company-settings.ts`) หรือ `getCompanySettings(companyId)` ฝั่ง server (`src/lib/company-settings.server.ts`) ค่าว่างใช้ค่าไทย (`THAI_DEFAULTS`: Asia/Bangkok, THB, th-TH, พ.ศ., VAT 7%, WHT 0/1/2/3/5%)
   - วันที่/เวลา: ใช้ `todayIn()`, `dateKeyIn()`, `monthKeyIn()`, `timeIn()`, `startOfDayMs()` จาก `src/lib/datetime.ts` ห้ามเขียน `Date.now() + 7 * 3600e3` หรือ `"T00:00:00+07:00"` เอง
   - อัตรา VAT/WHT: ส่ง `settings.vatRate` / `settings.whtRates` เข้า helper ใน `money.ts` ห้ามฝัง `7`, `0.07` หรือ `[0, 1, 2, 3, 5]` ใหม่ · ตัวเลขเงิน: `formatAmount()` / `formatCurrency()`
   - โค้ดเก่าที่ยังฝังค่าอยู่กำลังทยอยย้าย (ดูแผนใน PR "ย้ายค่าคงที่ไปเป็นตั้งค่าบริษัท") ถ้าแก้ไฟล์ไหนให้ย้ายจุดในไฟล์นั้นด้วย
7. **ข้อมูลหลัก (สินค้า ผู้ขาย ผู้รับเหมา ลูกค้า) เขียนผ่าน `/api/master-data` เท่านั้น** ข้อมูลกลางอยู่ที่ `groups/{g}/…` ส่วนสต็อก ต้นทุน ราคา `supplierConfig` `serviceRecipe` และราคากลาง (`bomCode`, `refCost`) อยู่ที่ `companies/{c}/…` ห้ามเก็บสต็อกหรือต้นทุนในเอกสารกลาง และเอกสารของบริษัทต้องมีฟิลด์ `companyId` ไม่อย่างนั้นหน้าจอจะไม่แสดง
8. **สต็อกเปลี่ยนผ่าน `processStockMovements()` (`src/lib/stock-service.ts`) เท่านั้น** ทุก IN สร้างล็อต และ OUT ตัดตาม FIFO ส่วน `listPrice` ใน `supplierConfig` เป็นราคา List ก่อนส่วนลด ห้ามใช้คิดต้นทุนหรือ GP
9. **UI**
   - เมนูทุกชนิดใช้ `FloatingLayer` / `PillSelect` / `SmartSelect`
   - ปุ่มหัวโมดูลเกินประมาณ 4 ปุ่มให้รวมเป็นเมนูหมวดด้วย `ModuleActions`
   - ปุ่มและช่องกรอกใช้ h-8/h-9/h-12 เท่านั้น ข้อความบนหน้าจอใช้ภาษาไทยเท่านั้น และตรวจด้วย `npm run -s check:static`
10. **ฐานข้อมูลเดียวกับระบบจริง และใช้โควตาฟรี (รีเซ็ตประมาณ 15:00 น.)**
   - โควตาเต็ม = ระบบจริงใช้งานไม่ได้ จึงห้ามรันชุดทดสอบกับฐานข้อมูลจริงทั้งชุดหรือเปิดหน้าซ้ำ ๆ
   - ข้อมูลทดสอบต้องติดป้าย TEST และลบออกพร้อมคืนตัวนับ
   - การเขียนข้อมูลจริงจำนวนมาก การลบ และการ deploy ต้องให้ผู้ใช้อนุมัติก่อน (ผู้ใช้เป็นคน deploy: แอปก่อน แล้วค่อย rules)
11. **นโยบายที่ผู้ใช้ตัดสินแล้ว รายละเอียดโมดูล และงานค้าง** อยู่ใน `docs/MODULE_NOTES_TH.md` และ `PROJECT_STATE.md` (หัวข้อ "งานค้างล่าสุด") อ่านก่อนแก้โมดูลคลัง BOM จัดซื้อ หรือข้อมูลหลัก และเมื่อทำงานเสร็จให้อัปเดตสองไฟล์นี้ เพื่อให้ AI ตัวอื่นรู้

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
