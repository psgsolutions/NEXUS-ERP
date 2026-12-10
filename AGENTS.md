# AGENTS.md: ข้อตกลงร่วมของ AI ทุกตัวใน NEXUS-ERP

กติกาชุดเดียวของ repo สำหรับ AI ทุกตัว (`CLAUDE.md` และ `GEMINI.md` ชี้มาที่นี่) แก้กติกาที่ไฟล์นี้ไฟล์เดียว · ไฟล์นี้โหลดทุกรอบจึงเก็บเฉพาะกฎ รายละเอียดอยู่ในเอกสารที่ชี้ไว้ **อ่านเฉพาะเมื่องานแตะเรื่องนั้น**
- งานค้าง: `PROJECT_STATE.md` (อ่านเฉพาะหัวข้อที่เกี่ยว)
- คลัง BOM จัดซื้อ ข้อมูลหลัก และนโยบายที่ผู้ใช้ตัดสินแล้ว: `docs/MODULE_NOTES_TH.md`
- หน้าจอ: `docs/UI_STANDARD_TH.md`
- เปิด/ตรวจ PR, ส่งต่องาน, ทดสอบกับฐานจริง, วิธีถามผู้ใช้ของ Gemini, ประหยัด token: `docs/AI_WORKFLOW_TH.md`

**ภาพรวม:** ERP บริษัทงานระบบ IT/Network ในไทย (ขาย จัดซื้อ คลัง/BOM โครงการ บัญชีและภาษีไทย HR) หลายบริษัทในเครือ (`groups/{g}`, `companies/{c}`)
**Stack:** Next.js 16 App Router (ดูหมายเหตุท้ายไฟล์), React 19, TypeScript, Tailwind 3, Firebase (Firestore, Auth, Admin SDK ใน API routes), Vitest, Firestore emulator · CI รัน typecheck, lint, test, `check:static`, rules test ทุก PR

## A. กฎร่วม (ห้ามละเมิด)

0. **`git pull` ก่อนเริ่มงานทุกครั้ง** หลายคนและหลาย AI แก้ repo นี้พร้อมกัน
1. **เงินเป็นสตางค์ (จำนวนเต็ม)** ผ่าน `src/lib/money.ts` เท่านั้น ห้ามเขียน `x * 0.07`, `x / 1.07`, `Math.round(x * 100) / 100` · VAT `vatOf()`/`splitVatInclusive()` · WHT `whtOf()` · ปัดบาท `roundBaht()` · แบ่งสัดส่วน `prorateSatang()` · ยอดรวม = ก่อน VAT + VAT และ ยอดสุทธิ = ยอดรวม − หัก ณ ที่จ่าย ตามตัวเลขที่พิมพ์
2. **`companies/{id}/financialLedgers` และข้อมูลบัญชีอื่นเขียนผ่าน API (Admin SDK) เท่านั้น** ห้ามเพิ่ม `allow create/update` ใน `firestore.rules` เพราะ allow หลาย match รวมแบบ OR จะลบล้าง `apiOnlyCollection`
3. **SUPERADMIN ตรวจจาก custom claim `superadmin: true` อย่างเดียว** ห้ามฝัง uid/อีเมล · โค้ดใช้ `isSuperAdminAccount(claims)` (`src/lib/user-status.ts`) · ตั้ง/ถอนด้วย `scripts/set-superadmin-claim.mjs`
4. **รหัสบัญชีรูปแบบ `XXXX-XX`** ตาม `src/lib/chart-of-accounts.ts` ห้ามรหัส 6 หลักแบบเก่า · รหัสจากภายนอกแปลงด้วย `normalizeAccountCode()` ห้ามใส่ขีดเอง (`213100` = `2121-00` ไม่ใช่ `2131-00`) · ข้อมูลเก่าดู `docs/ACCOUNT_CODE_MIGRATION_TH.md`
5. **ก่อน push ต้องผ่าน** `npm run typecheck`, `npm run lint`, `npm test`, `npm run -s check:static` และ `npm run test:rules` เมื่อแก้ `firestore.rules`
6. **เขตเวลา สกุลเงิน อัตราภาษี รูปแบบวันที่/ตัวเลข มาจากตั้งค่าบริษัท** (`companies/{id}.settings` ผ่าน `resolveCompanySettings()` หรือ `getCompanySettings(companyId)` ฝั่ง server · ค่าว่างใช้ `THAI_DEFAULTS`)
   - วันที่: `todayIn()`, `dateKeyIn()`, `monthKeyIn()`, `timeIn()`, `startOfDayMs()` (`src/lib/datetime.ts`) ห้าม `Date.now() + 7 * 3600e3` หรือ `"T00:00:00+07:00"`
   - อัตรา: ส่ง `settings.vatRate` / `settings.whtRates` เข้า helper ห้ามฝัง `7`, `0.07`, `[0, 1, 2, 3, 5]` · แสดงเงินด้วย `formatAmount()` / `formatCurrency()`
   - แก้ไฟล์ไหนที่ยังฝังค่าเก่า ให้ย้ายจุดในไฟล์นั้นด้วย · `npm run check:regional` (อยู่ใน `check:static`) กันจุดใหม่ ลดได้แล้วรัน `--update`
7. **ข้อมูลหลัก (สินค้า ผู้ขาย ผู้รับเหมา ลูกค้า) เขียนผ่าน `/api/master-data` เท่านั้น** ข้อมูลกลางอยู่ `groups/{g}/…` ส่วนสต็อก ต้นทุน ราคา `supplierConfig` `serviceRecipe` `bomCode` `refCost` อยู่ `companies/{c}/…` · เอกสารของบริษัทต้องมี `companyId` ไม่อย่างนั้นหน้าจอไม่แสดง
8. **สต็อกเปลี่ยนผ่าน `processStockMovements()` (`src/lib/stock-service.ts`) เท่านั้น** IN สร้างล็อต OUT ตัด FIFO · `listPrice` ใน `supplierConfig` เป็นราคาก่อนส่วนลด ห้ามใช้คิดต้นทุนหรือ GP
9. **UI** (รายละเอียดใน `docs/UI_STANDARD_TH.md`) ข้อความจากฐานข้อมูลห้ามล้นกรอบ (`npm run check:overflow`) · เมนูใช้ `FloatingLayer` / `PillSelect` / `SmartSelect` · ปุ่มหัวโมดูลเกิน ~4 ปุ่มรวมด้วย `ModuleActions` · ลิงก์ทรงปุ่มใช้ `PillLink` ห้ามแต่ง `<Link>`/`<a>` เอง ห้ามปุ่มสีทึบ · ปุ่มและช่องกรอกสูง h-8/h-9/h-12 เท่านั้น · ข้อความบนจอภาษาไทยเท่านั้น
10. **ฐานข้อมูลเดียวกับระบบจริง ใช้โควตาฟรี (รีเซ็ต ~15:00 น.)** โควตาเต็ม = ระบบจริงใช้ไม่ได้ · เช็ก `/api/health` ก่อน เจอ `RESOURCE_EXHAUSTED` หยุดทันที · ห้ามรันชุดทดสอบทั้งชุดกับฐานจริงหรือเปิดหน้าซ้ำ ๆ · เขียนข้อมูลจริงจำนวนมาก ลบ หรือ deploy ต้องให้ผู้ใช้อนุมัติ (ผู้ใช้ deploy เอง: แอปก่อน แล้ว rules) · ลำดับวิธีทดสอบที่กินโควตาน้อยสุดอยู่ใน `docs/AI_WORKFLOW_TH.md` ข้อ 1
11. **ทำงานเสร็จให้อัปเดต** `PROJECT_STATE.md` (งานค้าง) และ `docs/MODULE_NOTES_TH.md` (นโยบายและรายละเอียดโมดูล)
12. **Gemini เท่านั้น: เรื่องที่ผู้ใช้ต้องตัดสินใจ ห้ามเลือกแทนเงียบ ๆ** ถามตามรูปแบบใน `docs/AI_WORKFLOW_TH.md` ข้อ 2 (Claude ใช้วิธีถามของตัวเอง)
13. **ข้อมูลธุรกิจไม่ลบถาวร** ใช้ `isDeleted: true` · ข้อมูลสำคัญและธุรกรรมเงินบันทึก `createdBy`/`updatedBy` และ audit log

## B. แบ่งบทบาท

แต่ละตัวเป็นเจ้าของหลักงานที่ถนัด อีกตัวเป็นผู้ตรวจ ไม่ได้ห้ามแตะงานอีกฝั่ง งานคร่อมสองฝั่งให้แยก PR

- **Gemini (Antigravity) ผู้สร้างหลัก:** หน้าจอและฟีเจอร์ใหม่ · ทำหน้าจอ/แบบพิมพ์จากภาพหรือแบบร่าง · ตรวจหน้าจอด้วยเบราว์เซอร์ (ระวังโควตาข้อ 10) · กวาด UI ทั้ง repo · ข้อความไทยบนจอ · design system (`src/components/ui/**`, `globals.css`, `tailwind.config.ts`, `docs/UI_STANDARD_TH.md`) · หน้าจอใน `src/app/(authenticated)/**` และส่วนแสดงผลใน `src/components/<module>/**`
- **Claude ผู้ตรวจและดูแลความถูกต้อง:** ตรวจ PR ของ Gemini · rules และสิทธิ์ (`firestore*.rules`, สิทธิ์ใน API, การกรอง `companyId`, claim) · เงิน ภาษี บัญชี · สต็อกและต้นทุน · สคริปต์เขียนข้อมูลจริง (dry run เป็นค่าเริ่มต้น) · refactor ตรรกะธุรกิจข้ามโมดูล · เทสต์ · เอกสารส่งต่องาน · แก้ไฟล์ของ Gemini ได้เมื่อแก้บั๊กหรือเปลี่ยนการเรียก helper ถ้าเปลี่ยนหน้าตาให้เขียนใน PR ว่า "ต้องให้ Gemini ตรวจหน้าจอ"

**ไฟล์เสี่ยง: Gemini แก้ให้น้อยที่สุดและเขียนใน PR ว่า "ต้องให้ Claude ตรวจ"**
`firestore.rules`, `firestore.strict.rules`, `scripts/test-tenant-rules.js` · ใน `src/lib/`: `money`, `tax-calc`, `doc-totals`, `erp-logic`, `project-billing`, `tax-filing-service`, `journal-posting`, `journal-reversal.server`, `subledgers`, `chart-of-accounts`, `stock-service`, `stock-lots`, `repack`, `master-data`, `company-settings*`, `datetime`, `user-status`, `firebase-admin` · `src/app/api/**` ที่เขียนข้อมูล · `scripts/**` ที่เขียนฐานข้อมูลจริง

**งานคร่อม:** หน้าจอที่คำนวณเงิน Gemini เรียก helper ที่มี ถ้ายังไม่มีให้ใส่ "ต้องให้ Claude ทำ" แล้ว Claude เพิ่ม helper พร้อมเทสต์ใน PR แยก · API ใหม่ที่มีหน้าจอ Claude ทำ API + rules + เทสต์ก่อน แล้ว Gemini ทำหน้าจอ · บั๊กจากภาพหน้าจอ: แสดงผลผิด Gemini แก้ ตัวเลข สต็อก หรือสิทธิ์ผิด Claude แก้

## C. branch และ PR

1. pull จาก `main` ก่อนเริ่ม · **ห้าม commit/push เข้า `main` ตรง** ใช้ branch `gemini/<เรื่อง>` หรือ `claude/<เรื่อง>`
2. หนึ่ง PR ต่อหนึ่งเรื่อง เกิน ~500 บรรทัดหรือหลายโมดูลให้แยก · รันคำสั่งข้อ A5 ก่อน push ถ้ารันไม่ได้ให้เขียนใน PR
3. ตรวจข้ามกัน: PR ของ Gemini ให้ Claude ตรวจ, PR ของ Claude ที่เปลี่ยนหน้าตาให้ Gemini ตรวจ ผู้เขียนแก้แล้ว push เพิ่มใน branch เดิม
4. **ผู้ใช้เป็นคน merge และ deploy เท่านั้น** AI ห้าม merge ห้าม deploy ห้าม force-push branch ของอีกตัว
5. ผู้เขียน PR อัปเดต `PROJECT_STATE.md` (ในตัว PR หรือหลังรวม)

## D. กันแก้ไฟล์ชนกัน

ดู PR ที่เปิดอยู่ก่อนเริ่ม · งานเกินครึ่งชั่วโมงเปิด Draft PR `[WIP]` ระบุไฟล์ที่จะแก้ก่อนลงมือ · สลับ branch ในโฟลเดอร์ที่อีกตัวใช้อยู่ให้ใช้ `git worktree` · ไฟล์ที่แก้ร่วมกัน (`PROJECT_STATE.md`, `docs/MODULE_NOTES_TH.md`, `AGENTS.md`, `package*.json`) แก้เฉพาะส่วนตัวเอง conflict ให้รวมทั้งสองฝั่ง · ห้าม format ทั้งไฟล์หรือเปลี่ยนชื่อไฟล์ที่ไม่เกี่ยว · สคริปต์ชั่วคราว log และภาพหน้าจอไว้ `scratch/` (ไม่ commit) ห้ามวางที่ root · รายละเอียดใน `docs/AI_WORKFLOW_TH.md` ข้อ 5–6

## E. ส่งต่องาน

AI จำข้ามรอบไม่ได้ สิ่งที่ส่งต่อได้คือคำอธิบาย PR, commit message และ `PROJECT_STATE.md` ให้เขียนจนอีกตัวทำต่อได้โดยไม่ต้องเดา · หัวข้อคำอธิบาย PR และรูปแบบคอมเมนต์ตรวจ PR อยู่ใน `docs/AI_WORKFLOW_TH.md` ข้อ 3–4
**commit:** `type(scope): สรุป` (feat, fix, refactor, test, docs, chore) เช่น `fix(billing): ปัด VAT ด้วย vatOf()`

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
