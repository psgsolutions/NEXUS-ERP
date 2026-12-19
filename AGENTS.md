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
8. **สต็อกเปลี่ยนผ่าน `processStockMovements()` (`src/lib/stock-service.ts`) เท่านั้น** IN สร้างล็อต OUT ตัด FIFO · ข้อยกเว้นเดียว: แปลงหน่วยสต็อกเดิมเป็นหน่วยเล็กสุดใช้ `convertStockUnit()` (`src/lib/stock-unit-convert.server.ts`) เพราะต้องคงเลข Lot และลำดับ FIFO · `listPrice` ใน `supplierConfig` เป็นราคาก่อนส่วนลด ห้ามใช้คิดต้นทุนหรือ GP
9. **UI** (รายละเอียดใน `docs/UI_STANDARD_TH.md`) ข้อความจากฐานข้อมูลห้ามล้นกรอบ (`npm run check:overflow`) · เมนูใช้ `FloatingLayer` / `PillSelect` / `SmartSelect` · ปุ่มหัวโมดูลเกิน ~4 ปุ่มรวมด้วย `ModuleActions` · ลิงก์ทรงปุ่มใช้ `PillLink` ห้ามแต่ง `<Link>`/`<a>` เอง ห้ามปุ่มสีทึบ · ปุ่มและช่องกรอกสูง h-8/h-9/h-12 เท่านั้น · ข้อความบนจอภาษาไทยเท่านั้น
10. **ฐานข้อมูลเดียวกับระบบจริง ใช้โควตาฟรี (รีเซ็ต ~15:00 น.)** โควตาเต็ม = ระบบจริงใช้ไม่ได้ · เช็ก `/api/health` ก่อน เจอ `RESOURCE_EXHAUSTED` หยุดทันที · ห้ามรันชุดทดสอบทั้งชุดกับฐานจริงหรือเปิดหน้าซ้ำ ๆ · เขียนข้อมูลจริงจำนวนมาก ลบ หรือ deploy ต้องให้ผู้ใช้อนุมัติ (ผู้ใช้ deploy เอง: แอปก่อน แล้ว rules) · ลำดับวิธีทดสอบที่กินโควตาน้อยสุดอยู่ใน `docs/AI_WORKFLOW_TH.md` ข้อ 1
11. **ทำงานเสร็จให้อัปเดต** `PROJECT_STATE.md` (งานค้าง) และ `docs/MODULE_NOTES_TH.md` (นโยบายและรายละเอียดโมดูล)
12. **Gemini เท่านั้น: เรื่องที่ผู้ใช้ต้องตัดสินใจ ห้ามเลือกแทนเงียบ ๆ** ถามตามรูปแบบใน `docs/AI_WORKFLOW_TH.md` ข้อ 2 (Claude ใช้วิธีถามของตัวเอง)
13. **ข้อมูลธุรกิจไม่ลบถาวร** ใช้ `isDeleted: true` · ข้อมูลสำคัญและธุรกรรมเงินบันทึก `createdBy`/`updatedBy` และ audit log
14. **หน้าจอไม่คำนวณและไม่ตัดสินใจเอง** ไฟล์หน้าจอ (`src/app/(authenticated)/**`, `src/components/**`) ห้ามคิดเงิน ภาษี ส่วนลด สต็อก ต้นทุน GP หรือวันที่ ห้ามเขียน Firestore ตรง และห้ามประกาศค่าคงที่ ค่าเริ่มต้น ป้ายสถานะ หรือตัวเลือกของช่องเอง ให้เรียกจาก `src/lib/**` หรือ hook ข้อมูลใน `src/hooks/**` (เช่น ใบเสนอราคาใช้ `src/lib/quotation-calc.ts`) หน้าไหนช่องไหนก็ได้ผลเท่ากัน · ยังไม่มีฟังก์ชันที่ต้องใช้ ให้ส่งงาน `📤 งานให้ Claude` ห้ามเขียนสูตรเองในหน้าจอ · `npm run check:screen-math` (อยู่ใน `check:static`) กันจุดใหม่ ดูจุดเก่าด้วย `--list` ลดแล้วรัน `--update`

## B. เจ้าของไฟล์ (ใครแก้อะไร)

ไฟล์หนึ่งมีเจ้าของคนเดียว เจ้าของเป็นคนแก้ อีกตัวแก้ได้เฉพาะช่อง "อีกตัวแก้ได้เมื่อ" นอกนั้นให้ส่งงานให้เจ้าของ (หัวข้อ E) ไม่ทำเอง

| พื้นที่ | เจ้าของ | อีกตัวแก้ได้เมื่อ |
|---|---|---|
| หน้าจอ `src/app/(authenticated)/**`, `src/components/**` (รวม `ui/**`), hook หน้าตาล้วนใน `src/hooks/**` (เช่น `useUrlTab`), `globals.css`, `tailwind.config.ts`, `docs/UI_STANDARD_TH.md`, `scripts/ui-primitives-baseline.json` | **Gemini** | Claude: เปลี่ยนจุดที่คิดเงิน ภาษี สต็อก สิทธิ์ ให้เรียก helper หรือแก้บั๊กไม่เกิน ~20 บรรทัด โดยไม่เปลี่ยนหน้าตา และเขียนใน PR ว่า "ต้องให้ Gemini ตรวจหน้าจอ" |
| `src/lib/**`, `src/services/**`, `src/types/**`, `src/context/**`, hook ที่อ่านข้อมูลหรือคำนวณใน `src/hooks/**` (เช่น `useCompanySettings`, `useProducts`), `src/app/api/**`, `firestore*.rules`, `firestore.indexes.json`, `scripts/**`, `tests/**` | **Claude** | Gemini: เพิ่มไฟล์ใหม่ที่จัดรูปแบบการแสดงผลล้วน (ไม่แตะเงิน สต็อก สิทธิ์ ฐานข้อมูล) ได้ · ไฟล์เดิมให้ส่งงานให้ Claude |
| `AGENTS.md`, `docs/AI_WORKFLOW_TH.md`, `docs/MODULE_NOTES_TH.md` | **Claude** | Gemini: เพิ่มบรรทัดในหัวข้อของหน้าจอ |
| `package.json`, `package-lock.json`, `next.config.ts` | ใครก็ได้ | ต้องเป็น PR แยกที่เปลี่ยนแค่ dependency/config เรื่องเดียว |
| `PROJECT_STATE.md` | ทั้งคู่ | แก้เฉพาะแถวของตัวเอง เพิ่มแถวใหม่ท้ายตาราง |

**งานที่คร่อมสองฝั่งทำพร้อมกันได้:** Claude เปิด PR เล็กก่อนที่มีแค่ type และชื่อฟังก์ชัน/endpoint (สัญญา) ผู้ใช้รวมทันที แล้ว Gemini ทำหน้าจอตามสัญญานั้นพร้อมกับที่ Claude เติมตรรกะและเทสต์ ห้ามเปลี่ยนสัญญาโดยไม่แจ้งอีกตัว · บั๊กจากภาพหน้าจอ: แสดงผลผิด Gemini แก้ ตัวเลข สต็อก หรือสิทธิ์ผิด Claude แก้
**ทำเฉพาะงานที่ได้รับ:** งานที่ผู้ใช้สั่งตัวเองตรง ๆ หรือแถวใน `PROJECT_STATE.md` ที่ระบุว่าเป็นของตัวเอง เห็นงานของอีกฝั่งระหว่างทาง ให้ส่งงาน (หัวข้อ E) ไม่ทำเอง จะได้ไม่ทำซ้ำ

## C. ก่อนเริ่มแก้: ดูว่าไฟล์ติดจองไหม

1. `git pull` แล้วรัน `node scripts/ai-busy.mjs <ไฟล์หรือโฟลเดอร์ที่จะแก้>` (git อย่างเดียว ผลสั้น ไม่แตะฐานข้อมูล)
   - **ติดจอง** = อยู่ใน branch `claude/*` หรือ `gemini/*` อื่นที่ยังไม่รวม: **ห้ามแก้** จนกว่าจะรวม ให้ทำงานอื่น หรือบอกผู้ใช้ว่ารอ branch ไหน
   - **เพิ่งเปลี่ยน** = เปลี่ยนใน `main` ภายใน 48 ชม.: แก้ได้เฉพาะที่งานต้องใช้ **ห้ามย้อน จัดรูปแบบใหม่ หรือเขียนส่วนนั้นใหม่** ถ้าคิดว่าผิด ให้ถามผู้ใช้หรือเขียนใน PR
   - กฎนี้ใช้กับ branch ของตัวเองด้วย: งานใหม่ห้ามแตะไฟล์ที่ branch เก่าของตัวเองยังค้างอยู่
2. **จองทันที:** commit แรกแล้ว push branch เลย ไม่ต้องรอเสร็จ (`ai:busy` เห็น branch ที่ push แล้วเท่านั้น) และเปิด PR (Draft ได้) ภายในรอบงานเดียวกัน
3. branch ใช้ชื่อ `gemini/<เรื่อง>` หรือ `claude/<เรื่อง>` เท่านั้น · **ห้าม commit/push เข้า `main` ตรง** · สลับ branch ในโฟลเดอร์ที่อีกตัวใช้อยู่ให้ใช้ `git worktree`

## D. PR เล็กและรวมเร็ว (ยิ่งค้างนาน ยิ่งล็อกไฟล์นาน)

1. หนึ่ง PR = เรื่องเดียว โมดูลเดียว ไม่เกิน ~10 ไฟล์ หรือ ~300 บรรทัด ใหญ่กว่านั้นแยก PR ที่รวมได้ทีละอัน
2. แก้เฉพาะไฟล์ที่งานต้องใช้ ห้าม format ทั้งไฟล์ เปลี่ยนชื่อ หรือ "เก็บกวาด" ไฟล์ที่ไม่เกี่ยว · สคริปต์ชั่วคราว log ภาพหน้าจอไว้ `scratch/` (ไม่ commit)
3. ก่อน push รันคำสั่งข้อ A5 ถ้ารันไม่ได้ให้เขียนใน PR · ตรวจข้ามกัน: PR ของ Gemini ให้ Claude ตรวจ, PR ของ Claude ที่เปลี่ยนหน้าตาให้ Gemini ตรวจ
4. **Claude เป็นคนรวมเข้า `main`** (ผู้ใช้ตัดสินแล้ว 2026-12-17) เมื่อตรวจผ่านครบตาม `docs/AI_WORKFLOW_TH.md` ข้อ 8 แล้วแจ้งผู้ใช้ว่ารวมอะไรไป · Gemini ไม่รวมเอง ส่งให้ Claude ตรวจ · **deploy `firestore.rules` เขียน/ลบข้อมูลจริงจำนวนมาก และเรื่องนโยบายธุรกิจ ยังเป็นของผู้ใช้** · ห้าม force-push `main` และ branch ของอีกตัว · `ai:busy` ขึ้น "ค้าง N วัน" แปลว่าควรรวมหรือปิด
5. conflict: PR ที่รวมทีหลังเป็นฝ่าย merge `main` เข้า branch ตัวเองแล้วแก้ รวมทั้งสองฝั่ง ห้ามลบของอีกฝั่ง · เลิกทำ branch ไหน ให้บอกผู้ใช้เพื่อปิด PR และลบ branch (จะได้ไม่ล็อกไฟล์ค้าง)

## E. ส่งต่องาน

AI จำข้ามรอบไม่ได้ สิ่งที่ส่งต่อได้คือคำอธิบาย PR, commit message และ `PROJECT_STATE.md` ให้เขียนจนอีกตัวทำต่อได้โดยไม่ต้องเดา · หัวข้อคำอธิบาย PR และรูปแบบคอมเมนต์ตรวจ PR อยู่ใน `docs/AI_WORKFLOW_TH.md` ข้อ 3–4
**ส่งงานให้อีกตัว (ส่งเองทันที ไม่ถามและไม่ให้ผู้ใช้คัดลอก):** มีงานหรือมีสิ่งที่ต้องให้อีกฝั่งตรวจ ให้ push branch แล้วส่งตรงด้วย `node scripts/ai-send.mjs <gemini|claude> <ไฟล์งาน>` ก่อนจบงาน อ่านสรุปกลับมา ตรวจ และทำต่อเองจนพร้อมรวม (`docs/AI_WORKFLOW_TH.md` ข้อ 7) ค่อยรายงานผู้ใช้ · เฉพาะเมื่อสคริปต์ส่งไม่ได้ ให้บอกเหตุผล แล้วจบงานแล้วมีงานของอีกฝั่ง ให้ปิดข้อความถึงผู้ใช้ด้วย `📤 งานให้ Gemini` หรือ `📤 งานให้ Claude` ตามด้วยข้อความสั่งงานในกล่องโค้ดให้คัดลอกไปวางได้ทันที และเพิ่มแถวในตาราง "งานส่งต่อระหว่าง AI" ของ `PROJECT_STATE.md` · เริ่มงานทุกครั้งดูตารางนั้น มีงานถึงตัวเองที่ยังไม่เสร็จให้บอกผู้ใช้บรรทัดแรก `📥 มีงานรออยู่ N เรื่อง` · รูปแบบละเอียดใน `docs/AI_WORKFLOW_TH.md` ข้อ 5
**บอกทุกครั้งว่างานไปต่อที่ใคร:** ข้อความสุดท้ายถึงผู้ใช้ทุกครั้งที่จบงานหรือหยุดงาน และคำอธิบาย PR ต้องมีบรรทัด `➡️ ต่อไป: <ใคร> · <ทำอะไร> · <สถานะ>` เสมอ (ใคร = ผู้ใช้ / Gemini / Claude / จบแล้ว) เช่น `➡️ ต่อไป: Gemini · ตรวจหน้าจอใบเสนอราคา · 🔄 กำลังทำอยู่` · `➡️ ต่อไป: ผู้ใช้ · deploy rules · 🙋 รอผู้ใช้` · `➡️ ต่อไป: จบแล้ว · ✅ เสร็จ` ถ้ามีหลายคนให้เขียนหลายบรรทัดตามลำดับที่ต้องทำ
**สถานะ (ผู้ใช้สั่ง 2026-12-19):** ใช้ 6 แบบนี้เท่านั้น `🔄 กำลังทำอยู่` · `🙋 รอผู้ใช้` (บอกว่าต้องทำอะไร) · `⏰ รอเวลา` (บอกวันเวลา) · `⏳ รอคิว` (บอกว่ารองานไหน) · `⚠️ ติดปัญหา` (บอกสาเหตุ) · `✅ เสร็จ` · ต้องเช็กจริงก่อนเขียน งานที่ส่งด้วย `ai-send` ให้ดู `--status` ห้ามเดาว่ากำลังทำ
**commit:** `type(scope): สรุป` (feat, fix, refactor, test, docs, chore) เช่น `fix(billing): ปัด VAT ด้วย vatOf()`

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
