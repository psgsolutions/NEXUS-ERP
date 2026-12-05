# AGENTS.md: ข้อตกลงร่วมของ AI ทุกตัวใน NEXUS-ERP

ไฟล์นี้เป็นกติกาชุดเดียวของ repo สำหรับ AI ทุกตัว (Gemini ผ่าน Antigravity, Claude และตัวอื่น ๆ) `CLAUDE.md` และ `GEMINI.md` ชี้มาที่ไฟล์นี้ ถ้าจะแก้กติกา ให้แก้ที่ไฟล์นี้ไฟล์เดียว

อ่านตามลำดับนี้ก่อนเริ่มงาน:
1. หัวข้อ A กฎร่วม (ห้ามละเมิด)
2. หัวข้อ B แบ่งบทบาท ว่างานที่ได้รับเป็นของใคร
3. หัวข้อ C–E วิธีทำงานร่วม จองงาน และส่งต่องาน
4. `PROJECT_STATE.md` หัวข้อ "งานค้างล่าสุด" และ `docs/MODULE_NOTES_TH.md` ถ้างานแตะโมดูลคลัง BOM จัดซื้อ หรือข้อมูลหลัก

**ภาพรวมโปรเจกต์:** ERP สำหรับบริษัทงานระบบ IT/Network ในไทย (ขาย จัดซื้อ คลัง/BOM โครงการ บัญชีและภาษีไทย HR) หลายบริษัทในเครือ (multi-tenant: `groups/{g}` และ `companies/{c}`)
**Stack:** Next.js 16 (App Router, ดูหมายเหตุท้ายไฟล์), React 19, TypeScript, Tailwind CSS 3, Firebase (Firestore, Auth, Admin SDK ใน API routes), Vitest, Firestore emulator สำหรับทดสอบ rules · CI ใน `.github/workflows` รัน typecheck, lint, test, `check:static` และ rules test ทุก PR

---

## A. กฎร่วม (ทุกตัวต้องทำตาม)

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
   - ข้อความจากฐานข้อมูลห้ามล้นกรอบหรือช่องกรอก: ทำตาม `docs/MODULE_NOTES_TH.md` ข้อ 8 และตรวจด้วย `npm run check:overflow`
   - เมนูทุกชนิดใช้ `FloatingLayer` / `PillSelect` / `SmartSelect`
   - ปุ่มหัวโมดูลเกินประมาณ 4 ปุ่มให้รวมเป็นเมนูหมวดด้วย `ModuleActions`
   - ลิงก์ที่หน้าตาเป็นปุ่มใช้ `PillLink` ห้ามแต่ง `<Link>`/`<a>` เอง และห้ามเพิ่มปุ่มสีทึบ (`check:static` จับให้เทียบค่าฐาน)
   - ปุ่มและช่องกรอกใช้ h-8/h-9/h-12 เท่านั้น ข้อความบนหน้าจอใช้ภาษาไทยเท่านั้น และตรวจด้วย `npm run -s check:static`
   - ตารางรายการสินค้า (`DocumentItemsTable`) และหน้าเอกสาร: ดู `docs/DOCUMENT_TABLE_STANDARD_TH.md`
10. **ฐานข้อมูลเดียวกับระบบจริง และใช้โควตาฟรี (รีเซ็ตประมาณ 15:00 น.)**
   - โควตาเต็ม = ระบบจริงใช้งานไม่ได้ จึงห้ามรันชุดทดสอบกับฐานข้อมูลจริงทั้งชุดหรือเปิดหน้าซ้ำ ๆ
   - ข้อมูลทดสอบต้องติดป้าย TEST และลบออกพร้อมคืนตัวนับ
   - การเขียนข้อมูลจริงจำนวนมาก การลบ และการ deploy ต้องให้ผู้ใช้อนุมัติก่อน (ผู้ใช้เป็นคน deploy: แอปก่อน แล้วค่อย rules)
   - **ทดสอบด้วยวิธีที่กินโควตาน้อยที่สุดเสมอ จะได้ทดสอบได้หลายเรื่องขึ้น** เลือกตามลำดับนี้ ใช้ขั้นถัดไปเมื่อขั้นก่อนหน้าตอบไม่ได้:
     1. ไม่แตะฐานข้อมูล: unit test, คำนวณจากข้อมูลตัวอย่าง, emulator (rules)
     2. สคริปต์ Admin SDK ที่อ่านเฉพาะเอกสารที่ใช้ (`where`, `limit`, `getAll` ตามรหัส, นับด้วย `count()`) และเก็บผลเป็นไฟล์ไว้ใช้ซ้ำ (`select`/`fieldMask` ลดขนาดข้อมูล แต่ไม่ลดจำนวนการอ่าน)
     3. เบราว์เซอร์ (ทางเลือกสุดท้าย): เปิดหน้าที่เบาที่สุดที่ทดสอบเรื่องนั้นได้ เลี่ยงหน้าที่โหลดสินค้าทั้งหมด (≈ 4,500 การอ่านต่อการโหลดหนึ่งครั้ง) เปลี่ยนหน้าด้วยการคลิกในแอปแทนการโหลดใหม่ รวมหลายข้อทดสอบไว้ในรอบเดียว และเมื่อพลาดให้ทดสอบซ้ำเฉพาะข้อที่พลาด
   - ก่อนเริ่มให้เช็กว่าโควตายังเหลือ (`/api/health`) เจอ `RESOURCE_EXHAUSTED` ให้หยุดทันที
11. **นโยบายที่ผู้ใช้ตัดสินแล้ว รายละเอียดโมดูล และงานค้าง** อยู่ใน `docs/MODULE_NOTES_TH.md` และ `PROJECT_STATE.md` (หัวข้อ "งานค้างล่าสุด") อ่านก่อนแก้โมดูลคลัง BOM จัดซื้อ หรือข้อมูลหลัก และเมื่อทำงานเสร็จให้อัปเดตสองไฟล์นี้ เพื่อให้ AI ตัวอื่นรู้
12. **Gemini เท่านั้น: เรื่องที่ผู้ใช้ต้องตัดสินใจ ให้แสดงเป็นข้อ ๆ พร้อมข้อที่แนะนำ** (ทั้งในแชต, Implementation Plan และคำอธิบาย PR ของ Gemini · Claude ใช้วิธีถามตามแบบของตัวเอง ไม่ต้องใช้รูปแบบนี้) ห้ามเลือกแทนเงียบ ๆ และห้ามซ่อนคำถามไว้ในย่อหน้ายาว
   - **ถ้าเครื่องมือมีหน้าต่างถามแบบคลิกเลือกได้ (เช่น `ask_user` ของ Gemini CLI) ให้ใช้ก่อนเสมอ** ถามครั้งละไม่เกิน 4 เรื่อง เรื่องละ 2–4 ตัวเลือก ใส่ข้อที่แนะนำไว้ข้อแรกพร้อม (แนะนำ) และอธิบายผลของแต่ละข้อ · ใช้รูปแบบข้อความข้างล่างเฉพาะเมื่อไม่มีเครื่องมือนี้ หรือใน Implementation Plan และคำอธิบาย PR
   - ใส่เลขเรื่อง (1, 2, 3) และอักษรตัวเลือก (ก, ข, ค) ให้ตอบสั้น ๆ ได้ เช่น "1ก 2ข"
   - ทุกเรื่องบอกว่าแนะนำข้อไหน ด้วย **(แนะนำ)** พร้อมเหตุผลหนึ่งบรรทัด และผลของแต่ละตัวเลือก
   - ตัวอย่าง:
     `1. ราคาขายเดิมของงานบริการเมื่อต้นทุนเปลี่ยน`
     `   ก) คงราคาเดิม แล้วแจ้งเตือน (แนะนำ: ไม่กระทบใบเสนอราคาที่ออกไปแล้ว)`
     `   ข) ปรับตาม markup อัตโนมัติ: ราคาทันต้นทุน แต่ราคาเปลี่ยนโดยไม่มีคนตรวจ`
13. **ข้อมูลธุรกิจไม่ลบถาวร** ใช้ `isDeleted: true` (soft delete) · การเปลี่ยนข้อมูลสำคัญและธุรกรรมการเงินบันทึกผู้ทำและเวลา (`createdBy`, `updatedBy`) พร้อม audit log

---

## B. แบ่งบทบาทตามจุดแข็ง

หลักคือ **แต่ละตัวเป็น "เจ้าของหลัก" ของงานที่ตัวเองทำได้ดีที่สุด และอีกตัวเป็นผู้ตรวจ** ไม่ใช่ห้ามแตะงานของอีกฝั่ง ถ้างานหนึ่งคร่อมสองฝั่ง ให้แยกเป็นสอง PR หรือให้เจ้าของแต่ละฝั่งทำส่วนของตัวเอง

### Gemini (Antigravity): ผู้สร้างหลัก (main builder)

Gemini ถนัดงานเร็ว งานภาพ และงานที่ต้องเห็นไฟล์จำนวนมากพร้อมกัน จึงรับผิดชอบ:

| งาน | ตัวอย่าง |
|---|---|
| สร้างหน้าจอและฟีเจอร์ใหม่ (UI scaffolding) | หน้า list/form/detail ใหม่, ฟอร์มกรอกข้อมูลพร้อม validation ฝั่งหน้าจอ, ตาราง, การ์ด, dashboard |
| งานจากภาพ (multimodal) | ผู้ใช้ส่งภาพหน้าจอ แบบร่าง หรือเอกสารกระดาษ แล้วทำหน้าจอหรือแบบฟอร์มพิมพ์ (PDF) ให้ตรงภาพ |
| ตรวจหน้าจอด้วยเบราว์เซอร์ของ Antigravity | เปิดหน้าที่แก้แล้วดูว่าแสดงถูก ไม่ล้น ไม่ซ้อน (ระวังโควตาตามกฎข้อ 10: เปิดเฉพาะหน้าที่แก้ ไม่วนเปิดซ้ำ) |
| กวาดทั้ง repo ที่ต้องใช้ context ใหญ่ (large-context sweep) | ทำให้ทุกหน้าใช้ `PillSelect`/`SmartSelect`/`ModuleActions` ครบ, แก้ข้อความอังกฤษบนจอให้เป็นไทย, ความสูงปุ่ม h-8/h-9/h-12, รวมคอมโพเนนต์ที่ซ้ำกัน |
| ข้อความภาษาไทยบนหน้าจอ | ชื่อปุ่ม หัวตาราง ข้อความแจ้งเตือน ให้สั้นและเป็นภาษาเดียวกันทั้งระบบ |
| ระบบออกแบบ (design system) | `src/components/ui/**`, `globals.css`, `tailwind.config.ts`, มาตรฐาน UI ในหัวข้อ F |

### Claude: ผู้ตรวจและผู้ดูแลความถูกต้อง (review, correctness, safety)

Claude ถนัดการอ่านโค้ดละเอียด หาเหตุของบั๊ก และงานที่ผิดนิดเดียวแล้วเสียหายจริง จึงรับผิดชอบ:

| งาน | ตัวอย่าง |
|---|---|
| ตรวจ PR ของ Gemini (code review) | หาบั๊ก ช่องโหว่ ข้อมูลข้ามบริษัท การละเมิดกฎในหัวข้อ A แล้วคอมเมนต์ใน PR |
| ความปลอดภัยและสิทธิ์ | `firestore.rules`, `firestore.strict.rules`, การตรวจสิทธิ์ใน API routes, การกรอง `companyId`, custom claim, `npm run test:rules` |
| เงิน ภาษี บัญชี | VAT/WHT, ยอดเอกสาร, การลงบัญชี (journal/GL), ผังบัญชี, ภาษีซื้อ-ขาย, แบบยื่นภาษี |
| สต็อกและต้นทุน | ล็อต, FIFO/WAC, แบ่งบรรจุ, ต้นทุน BOM และราคากลาง |
| สคริปต์ที่เขียนข้อมูลจริง | นำเข้าข้อมูล, migration, reseed (ต้องเป็น dry run เป็นค่าเริ่มต้น และผู้ใช้อนุมัติก่อนรันจริง) |
| refactor ข้ามโมดูลที่มีตรรกะธุรกิจ | ย้ายค่าคงที่ไปตั้งค่าบริษัท, รวมสูตรคำนวณให้เหลือที่เดียว |
| เทสต์ | unit test ใน `tests/unit` และไฟล์ `*.test.ts` ข้าง helper, rules test |
| เอกสารและบันทึกส่งต่องาน | `PROJECT_STATE.md`, `docs/MODULE_NOTES_TH.md`, ไฟล์นี้ |

### ไฟล์ที่ต้องให้ Claude เขียนหรือตรวจก่อนรวม (high-risk paths)

ถ้า Gemini จำเป็นต้องแก้ไฟล์กลุ่มนี้ ให้แก้น้อยที่สุด แล้วเขียนในคำอธิบาย PR ว่า **"ต้องให้ Claude ตรวจ"** ผู้ใช้จะส่งให้ Claude ตรวจก่อนกดรวม

- `firestore.rules`, `firestore.strict.rules`, `scripts/test-tenant-rules.js`
- `src/lib/money.ts`, `tax-calc.ts`, `doc-totals.ts`, `erp-logic.ts`, `project-billing.ts`, `tax-filing-service.ts`
- `src/lib/journal-posting.ts`, `journal-reversal.server.ts`, `subledgers.ts`, `chart-of-accounts.ts`
- `src/lib/stock-service.ts`, `stock-lots.ts`, `repack.ts`, `master-data.ts`
- `src/lib/company-settings*.ts`, `datetime.ts`, `user-status.ts`, `firebase-admin.ts`
- `src/app/api/**` (ทุก route ที่เขียนข้อมูล)
- `scripts/**` ที่เขียนฐานข้อมูลจริง

### ไฟล์ที่ Gemini เป็นเจ้าของหลัก

- `src/components/ui/**`, `src/app/globals.css`, `tailwind.config.ts`
- หน้าจอใน `src/app/(authenticated)/**` และคอมโพเนนต์ของแต่ละโมดูลใน `src/components/<module>/**` ในส่วนที่เป็นการแสดงผล

Claude แก้ไฟล์กลุ่มนี้ได้เมื่อแก้บั๊กหรือเปลี่ยนการเรียก helper แต่ถ้าเปลี่ยนหน้าตา ให้แจ้งใน PR ว่า **"ต้องให้ Gemini ตรวจหน้าจอ"**

### เมื่องานคร่อมสองฝั่ง

- **หน้าจอใหม่ที่ต้องคำนวณเงิน:** Gemini ทำหน้าจอและเรียก helper ที่มีอยู่ (`money.ts`, `doc-totals.ts`) ห้ามเขียนสูตรเงินเองในหน้าจอ ถ้า helper ที่ต้องใช้ยังไม่มี ให้ใส่ใน PR หัวข้อ "ต้องให้ Claude ทำ" แล้ว Claude เพิ่ม helper พร้อมเทสต์ใน PR แยก
- **API ใหม่ที่มีหน้าจอ:** Claude ทำ API route และ rules พร้อมเทสต์ก่อน แล้ว Gemini ทำหน้าจอที่เรียก API นั้น
- **บั๊กที่ผู้ใช้แจ้งพร้อมภาพหน้าจอ:** ถ้าเป็นเรื่องแสดงผล Gemini แก้ ถ้าเป็นเรื่องตัวเลขผิด สต็อกผิด หรือสิทธิ์ผิด Claude แก้

---

## C. ขั้นตอนทำงาน (branch และ PR)

1. `git pull` จาก `main` ก่อนเริ่มทุกครั้ง (กฎข้อ 0)
2. **ห้าม commit หรือ push ตรงเข้า `main`** สร้าง branch ของตัวเอง:
   - Gemini: `gemini/<เรื่องสั้น ๆ>` เช่น `gemini/po-list-ui`
   - Claude: `claude/<เรื่องสั้น ๆ>` (Claude บน claude.ai อาจได้ชื่อ branch ที่ระบบตั้งให้ ใช้ตามนั้นได้)
3. หนึ่ง PR ต่อหนึ่งเรื่อง ให้เล็กพอตรวจได้ ถ้าเกินประมาณ 500 บรรทัดหรือหลายโมดูล ให้แยก PR
4. ก่อน push ให้ผ่านคำสั่งในกฎข้อ 5 และ `npm run -s check:static` ถ้ารันไม่ได้ (เช่นเครื่องไม่พอ) ให้เขียนในคำอธิบาย PR ว่ายังไม่ได้รันอะไร แล้วดูผล CI แทน
5. เปิด PR เข้า `main` ตามแม่แบบในหัวข้อ E
6. **ตรวจข้ามกัน:** PR ของ Gemini ให้ Claude ตรวจ และ PR ของ Claude ที่เปลี่ยนหน้าตาให้ Gemini ตรวจหน้าจอ ผู้ตรวจคอมเมนต์ใน PR ผู้เขียนแก้แล้ว push เพิ่มใน branch เดิม
7. **ผู้ใช้เป็นคนกดรวม (merge) และ deploy เท่านั้น** AI ห้าม merge, ห้าม deploy, ห้าม force-push branch ของอีกตัว
8. หลังรวมแล้ว ผู้เขียน PR อัปเดต `PROJECT_STATE.md` หัวข้อ "งานค้างล่าสุด" (หรือทำในตัว PR เลย)

---

## D. จองงานเพื่อไม่ให้แก้ไฟล์ชนกัน

- **ก่อนเริ่มงาน ดู PR ที่เปิดอยู่** (หน้า Pull requests ของ repo) ถ้ามี PR ของอีกตัวแตะไฟล์เดียวกัน ให้รอหรือแจ้งผู้ใช้ อย่าแก้ซ้อน
- **จองงานด้วย Draft PR:** เมื่อเริ่มงานที่ใช้เวลาเกินครึ่งชั่วโมง ให้ push commit แรกแล้วเปิด Draft PR ชื่อขึ้นต้นด้วย `[WIP]` และระบุไฟล์ที่ตั้งใจจะแก้ อีกตัวจะเห็นและหลบได้
- ไฟล์ที่ทั้งสองตัวแก้บ่อย ได้แก่ `PROJECT_STATE.md`, `docs/MODULE_NOTES_TH.md`, `AGENTS.md`, `package.json`, `package-lock.json` ให้แก้เฉพาะส่วนของตัวเอง และ pull ก่อนแก้ทุกครั้ง ถ้าเกิด conflict ให้รวมทั้งสองฝั่ง ห้ามลบของอีกฝั่งทิ้ง
- ห้ามแก้ไฟล์ที่ไม่เกี่ยวกับงาน เช่น จัดรูปแบบ (format) ทั้งไฟล์ หรือเปลี่ยนชื่อไฟล์ เพราะทำให้ PR ของอีกตัว conflict
- ห้ามสร้างสคริปต์แก้ไฟล์ชั่วคราว (`fix_*.py`, `patch_*.py`, `scratch*`) ไว้ที่ root ถ้าจำเป็นให้ใช้ `scratch/` และไม่ commit

---

## E. ส่งต่องาน (handoff)

AI แต่ละตัวจำงานข้ามรอบไม่ได้ สิ่งที่ส่งต่อได้มีแค่ **คำอธิบาย PR, commit message และไฟล์ในข้อ C.8** จึงต้องเขียนให้อีกตัวทำต่อได้โดยไม่ต้องเดา

### แม่แบบคำอธิบาย PR

```markdown
## ทำอะไร
(1–3 ประโยค ผู้ใช้ได้อะไร)

## ไฟล์หลักที่แก้
- path/to/file.ts: เปลี่ยนอะไร

## ตรวจแล้ว
- [ ] npm run typecheck / lint / test / check:static
- [ ] npm run test:rules (ถ้าแก้ rules)
- [ ] เปิดหน้าจอจริง: หน้าไหน ผลเป็นอย่างไร (หรือ "ยังไม่ได้เปิด")

## ต้องให้ Claude ตรวจ / ต้องให้ Gemini ตรวจหน้าจอ
(ระบุจุดที่อยากให้ดู หรือ "ไม่มี")

## ต้องให้ผู้ใช้ตัดสินใจ
(เรื่องที่รอผู้ใช้ตัดสินใจ หรือ "ไม่มี" · Gemini ใช้รูปแบบในกฎข้อ 12)

## ต้องให้อีกตัวทำ
(งานที่ตั้งใจไม่ทำใน PR นี้ เพราะเป็นของอีกฝั่ง หรือ "ไม่มี")

## ค้าง / ข้อควรรู้
(สิ่งที่ยังไม่เสร็จ สมมติฐานที่ใช้ สิ่งที่ผู้ใช้ต้องทำ เช่น deploy rules หรือรันสคริปต์)
```

### คอมเมนต์ตรวจ PR

- ขึ้นต้นแต่ละข้อด้วยระดับ: **ต้องแก้** (บั๊ก ช่องโหว่ ละเมิดกฎหัวข้อ A), **ควรแก้**, **เล็กน้อย**
- ระบุไฟล์และบรรทัด อธิบายว่าพังอย่างไรด้วยตัวอย่างจริง (เช่น "ยอด 100.005 บาท ปัดแล้ว VAT ไม่ตรงยอดรวม")
- สรุปท้ายว่า "พร้อมรวม" หรือ "ยังไม่พร้อม เพราะ …" ให้ผู้ใช้ตัดสินใจได้ทันที

### commit message

ใช้รูปแบบ `type(scope): สรุป` เช่น `fix(billing): ปัด VAT ด้วย vatOf()` (type: feat, fix, refactor, test, docs, chore) เขียนเหตุผลถ้าไม่ชัดจากโค้ด

---

## F. มาตรฐาน UI แบบละเอียด

หัวข้อนี้ย้ายมาจาก `GEMINI.md` เดิม ถ้าขัดกับกฎข้อ 9 ในหัวข้อ A ให้ยึดข้อ 9 (เช่น ความสูงปุ่มใช้ได้ h-8, h-9 และ h-12) กฎกันจอกระพริบ (ห้าม `transform-gpu` คู่กับ `backdrop-blur`) อยู่ที่ `.agents/rules/anti-flicker-glassmorphism.md`

### 1. Data Validation Requirement
- **Rule**: Every input field, form, or data entry component MUST implement strict Data Validation rules.
- **Details**: Validate data types, check required fields before submission, ensure proper constraints (e.g., maximum length, valid email formats, 13-digit Thai Tax ID), and provide clear error messages.
- **Goal**: Prevent dirty data from entering the Firestore database.

### 2. UI Label Language Standard (Thai Only)
- **Rule**: All UI labels, form labels, and visible text elements MUST be written in Thai language only.
- **Details**: Do NOT include English translations or English brackets in labels (e.g., use "ข้อมูลลูกค้า" instead of "ข้อมูลลูกค้า (Customer Info)"). This applies to components like `<Field>`, `<label>`, placeholders, and table headers.
- **Goal**: Maintain a consistent and clean Thai-only interface for users.

### 3. Standard Height Capsule Inputs & Design System Controls
- **Rule**: All input fields, textboxes, comboboxes, and numeric controls MUST adhere to standard capsule design system components (`PillInput`, `SmartSelect`, `StepperInput`, `PillTabs`, `PillButton`).
- **Details**:
  - **Capsule Input Height**: Fixed standard height `h-8` rounded-full for all input fields and buttons.
  - **Single-Input Smart Search Combobox (`SmartSelect`)**: Typing and real-time filtering MUST occur directly within a single input box. Custom typed entries NOT in the database MUST NOT render any "+ เพิ่ม" button inside the dropdown list; custom entries MUST be typed directly in the input box and automatically saved to the database when the user clicks Save/Submit ("เมื่อกดบันทึกหรือเซฟ").
  - **Vertical Stepper Controls (`StepperInput`)**: Up/Down increment and decrement controls MUST be vertically stacked (`ChevronUp` on top, `ChevronDown` on bottom).
  - **Glass Buttons (`PillButton`)**: All action, secondary, and cancellation buttons MUST use transparent glass styling (`variant="glass"`, `variant="primary"`, `variant="confirm"`, `variant="save"` with backdrop-blur-md).

### 4. Non-Actionable Read-Only Fields Standard
- **Rule**: Input fields, displays, or components that do NOT allow user interaction/action (e.g. read-only, system-locked fields like Product SKU) MUST NOT contain any internal action icons, badges, or mouse interaction triggers.
- **Details**: Read-only fields must be styled cleanly with `pointer-events-none select-none cursor-default` without internal icons (e.g. ShieldCheck) or clickable indicators, ensuring zero interactive mouse cursor behaviors.
- **Goal**: Prevent user confusion and keep locked fields clean and non-distracting.

### 5. Page Typography & Font Weight Standards (ขนาดและความหนา-บางตัวอักษร)
- **Rule**: ทุกหน้าเพจในระบบต้องใช้ขนาดตัวอักษรพื้นฐาน (Body, Table Cell, Form Input, Dropdown Value) ที่เท่ากับขนาดตัวอักษรของเมนู Sidebar Navigation (`14px` / `text-[14px]` / `text-sm`) และจัดลำดับความหนา-บางของฟอนต์ (Font Weight) ให้เหมาะสม สวยงาม มีระเบียบ
- **Details**:
  - **ขนาดฟอนต์เนื้อหาพื้นฐานและช่องกรอก (Base Text & Inputs)**: กำหนดเป็น `14px` (`text-[14px]` หรือ `text-sm`) เท่ากับ Sidebar Menu สำหรับเนื้อหาในหน้าเพจ, ข้อมูลในตาราง (`td`), ข้อความในช่องกรอก (`PillInput`, `SmartSelect`, `StepperInput`, `PillSelect`)
  - **ความหนาตัวอักษรข้อมูล (Body/Value Weight)**: ใช้ `font-medium` (500) หรือ `font-normal` (400) สำหรับข้อความทั่วไปและค่าข้อมูลในช่องกรอก เพื่อให้อ่านง่าย สบายตา
  - **ความหนาหัวข้อช่องและตาราง (Label & Header Weight)**: ใช้ `font-bold` (700) หรือ `font-semibold` (600) ขนาด `12px` - `13px` สีจางลง (`text-white/60`) เพื่อจำแนกประเภทหัวข้ออย่างชัดเจน
  - **ปุ่มและองค์ประกอบตอบสนอง (Action Buttons & Badges)**: ใช้ `font-bold` (700) ขนาด `14px` หรือ `12px` ตัวพิมพ์ใหญ่ (Uppercase) เพื่อเน้นปุ่มกดและการทำงานต่างๆ
- **Goal**: สร้างความสอดคล้องอย่างสมบูรณ์ระหว่างแถบเมนูข้าง (Sidebar) กับเนื้อหาทุกหน้าเพจ เพิ่มความอ่านง่ายและยกระดับดีไซน์ให้มีความพรีเมียม สวยงาม ละเอียดเรียบร้อย

### 6. Mandatory Transparent Glass Buttons Standard (กฎปุ่มแบบโปร่งเท่านั้น)
- **Rule**: ทุกปุ่มกดในระบบ (All buttons across the entire application) ต้องใช้สไตล์ปุ่มแบบโปร่งเท่านั้น (Transparent Glassmorphic Buttons) ห้ามใช้ปุ่มสีทึบตัดทึบ (Solid Opaque Buttons) โดยเด็ดขาด
- **Details**:
  - **การตั้งค่าปุ่มโปร่ง**: ทุกปุ่มกด (`PillButton`, `<button>`, Action Trigger, Submit/Save/Cancel Buttons) ต้องใช้พื้นหลังแบบกระจกโปร่งใส (Glassmorphism) มีความโปร่งแสง เช่น `variant="glass"` (`bg-white/10 text-white border border-white/20 backdrop-blur-md`), `variant="primary"` (`bg-nexus-teal/20 text-nexus-teal border border-nexus-teal/40 backdrop-blur-md`), `variant="confirm"` (`bg-nexus-blue/20 text-nexus-blue border border-nexus-blue/40 backdrop-blur-md`), หรือ `variant="save"` (`bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 backdrop-blur-md`)
  - **ห้ามใช้สีทึบ**: ห้ามใช้คลาสสีทึบตัน เช่น `bg-nexus-teal text-black`, `bg-nexus-blue text-white`, `bg-blue-500 text-white` ที่ไม่มีความโปร่งใส (`opacity/alpha`) บนปุ่มกดใดๆ ในระบบ
- **Goal**: รักษารูปลักษณ์ภาพรวมของระบบให้เป็นแบบ Neon-Glass Glassmorphic Design สวยงาม พรีเมียม และสอดคล้องกันทุกหน้าเพจ

### 7. Clear Visual Card Separation Standard (มาตรฐานการแบ่งการ์ดลึก คมชัด สดใส)
- **Rule**: ทุกหน้าเพจในระบบที่มีการ์ดแสดงข้อมูล (Modular Cards, Form Cards, Summary Panels) ต้องมีสไตล์การแบ่งการ์ดที่คมชัด สะดุดตา อ่านง่าย ไม่กลืนกัน
- **Details**:
  - **การตั้งค่ากรอบการ์ด**: ใช้พื้นหลังเข้มลึกและขอบเด่นชัด เช่น `bg-neutral-900/90 border border-white/15 rounded-3xl overflow-hidden shadow-2xl transition-all hover:border-white/25`
  - **แถบสีขอบซ้ายประจำการ์ด (Accent Borders)**: เพิ่มแถบสีเน้นขอบซ้ายตามลำดับการ์ด เช่น `border-l-4 border-l-nexus-teal`, `border-l-4 border-l-nexus-blue`, `border-l-4 border-l-purple-500`, `border-l-4 border-l-emerald-500`
  - **ส่วนหัวการ์ดและลำดับการ์ด (Header Block & Index Badges)**: ส่วนหัวการ์ดต้องใช้ `bg-white/[0.04] border-b border-white/10` พร้อมป้าย Badge บอกลำดับการ์ด (`01`, `02`, `03` ฯลฯ) ในกล่องโกลว์ขนาดเล็ก
  - **ระยะห่างระหว่างการ์ด (Card Gap)**: ใช้ระยะห่างระหว่างการ์ด `space-y-7` หรือ `space-y-8` เพื่อให้มีพื้นที่หายใจ สบายตา ไม่สับสน
- **Goal**: ช่วยให้ผู้ใช้งานจำแนกขอบเขตการ์ดและหมวดหมู่ข้อมูลได้อย่างรวดเร็ว ชัดเจน มีความเป็นระเบียบและพรีเมียมเท่าเทียมกันทุกหน้าเพจ

### 8. Mandatory Front-Most Dropdown Portal Layer Standard (กฎแท็บและดรอปดาวน์แสดงหน้าสุดเท่านั้น)
- **Rule**: ทุกแท็บ ดรอปดาวน์ (Dropdown Menu), Combobox, และป๊อบอัปเลือกข้อมูลในระบบ ต้องแสดงผลอยู่ชั้นหน้าสุดเสมอ (`fixed z-[999999]` หรือใช้ `SciFiDropdownPortal` / React Portal) ห้ามถูกตัด บัง หรือซ่อนใต้ Scroll Containers หรือขอบการ์ดทุกหน้าจอ
- **Details**:
  - **การเรนเดอร์ใน Portal Layer**: ทุกดรอปดาวน์ตัวเลือก (`SmartSelect`, `SciFiDropdownPortal`, Dropdown Table Cells, Popover Menus) ต้องถูกส่งออกไปเรนเดอร์ที่ `document.body` ผ่าน React Portal พร้อมคลาสตำแหน่ง `fixed z-[999999]`
  - **ห้ามใช้ Absolute ใน Overflow Container**: ห้ามใช้ `absolute` ธรรมดาในการสร้างป๊อบอัปดรอปดาวน์ภายใน Container ที่มี `overflow-hidden` หรือ `overflow-x-auto` โดยเด็ดขาด เพื่อป้องกันปัญหาเมนูดรอปดาวน์หลุดหรือถูกบังใต้ตาราง/การ์ด
  - **รองรับทุกอุปกรณ์และทุกหน้าจอ**: ตำแหน่งของแท็บดรอปดาวน์ต้องคำนวณพิกัดสัมพัทธ์จาก Element ต้นทางแบบไดนามิก และอัปเดตอัตโนมัติเมื่อเกิด Event Scroll หรือ Resize
- **Goal**: การันตีความสมบูรณ์แบบของ UX/UI ให้เมนูดรอปดาวน์และแท็บเลือกข้อมูลลอยเด่นอยู่ชั้นหน้าสุด ลื่นไหล ไม่ถูกบังทุกหน้าจอในระบบ NEXUS-ERP

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
