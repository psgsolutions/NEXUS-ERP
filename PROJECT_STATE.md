# PROJECT_STATE.md: งานค้างล่าสุด

อัปเดต 2026-12-17 · แก้ไฟล์นี้ทุกครั้งที่ทำงานเสร็จหรือมีงานค้างใหม่ (ลบแถวที่เสร็จและไม่มีอะไรต้องทำต่อ)
กฎร่วมอยู่ที่ `AGENTS.md` · นโยบายที่ผู้ใช้ตัดสินแล้วและรายละเอียดโมดูลอยู่ที่ `docs/MODULE_NOTES_TH.md` · ภาพรวมระบบชุดเก่า (2026-09, ล้าสมัยบางส่วน) และรายงานตรวจปุ่ม 2026-12-05 อยู่ที่ `docs/archive/PROJECT_STATE_2026-09_TH.md`
2026-12-10: ลบสคริปต์ใช้ครั้งเดียวที่ root, `backup_v3/`, `artifacts/layout/` (ภาพที่ `check:layout` สร้างใหม่ได้) และเอกสาร spec รุ่นเก่าที่เลิกใช้ ดูย้อนหลังได้จากประวัติ git · แม่แบบ PR วิธีทดสอบ และแนวทางประหยัด token ย้ายไป `docs/AI_WORKFLOW_TH.md`

## งานส่งต่อระหว่าง AI

กติกาอยู่ที่ `AGENTS.md` หัวข้อ E · เริ่มงานให้อ่านตารางนี้ก่อน แถวที่เสร็จแล้วลบได้หลังรวม PR

| จาก → ถึง | เรื่อง | branch / PR | สถานะ |
|---|---|---|---|
| Gemini → Claude | แก้ข้อ "ควรแก้" จาก PR #142 (`gemini/ui-phase1-copy-fix`): เปลี่ยน `copyDocNumber` ใน `DocumentPageHeader` เป็น opt-in (ค่าเริ่มต้น `false` เลิกเดาด้วย regex) และเปิดเฉพาะหน้าเอกสารจริง 11 หน้า + `projects/new` + `sales/quotations/new` (ปิดใน `expense-claims/new`, `orders/new`, `wht/new` ที่ค่าเริ่มต้นไม่ใช่ค่าว่างแล้ว) | `gemini/ui-phase1-copy-fix` | รอ Claude |
| Claude → Gemini | เศษสายแยกทีละชิ้นบนหน้าจอ (รายการสินค้า หน้าเบิก รายการ Lot ตรวจนับ) และเปลี่ยนตัวเลือกหน่วย "เมตร" เป็น "ม." · รายละเอียดใน `docs/MODULE_NOTES_TH.md` ข้อ 3.1 | API อยู่ใน `claude/cable-offcuts` | ส่งแล้ว รอ Gemini |
| Gemini → Claude | ตรวจ PR เฟส 2 ตารางหลัก (`gemini/ui-phase2-table-ux`): เพิ่ม `ActiveFilterChips`, `RowActionMenu` (`FloatingLayer`), `NexusTable` opt-in `pageSize` (แบ่งหน้าด้วย CSS คง auto-sort ครบทั้งตาราง + ไม่ซ่อน `pin`) และ `stickyMaxHeight`, เชื่อมใช้ใน `procurement/page.tsx` และ `sales/page.tsx` (ลด raw controls 341→339, link buttons 23→20) ไม่แตะ `DocumentItemsTable.tsx` | `gemini/ui-phase2-table-ux` | รอ Claude |

## งานค้าง

| เรื่อง | สถานะ | ทำต่ออย่างไร |
|---|---|---|
| ตั้งค่าบริษัท: เขตเวลา สกุลเงิน อัตรา VAT/WHT (กฎข้อ 6) | PR #3, #4, #44 รวมแล้ว · PR ล่าสุด: สูตรวันที่ฝั่งหน้าจอ (รวมงาน `gemini/ui-datetime-sweep`), ใบลดหนี้ รับสินค้า POS ตารางรายการ ใช้ VAT/WHT จากตั้งค่า + `npm run check:regional` | หน้าจอยังใช้เขตเวลาค่าเริ่มต้น (Bangkok) · วันที่เริ่มต้นของเอกสารใช้ `useToday()` ตามเขตเวลาบริษัท (PR #65) · จุดเก่าใน baseline เหลือ 0 (branch `claude/regional-leftovers` ลบหน้าต่างตัวอย่าง 4 ไฟล์ที่ไม่มีหน้าไหนเปิดใช้) · ยังไม่ทำ: หลายสกุลเงิน เอกสาร TH/EN e-Tax |
| ตารางรายการสินค้า (แถวร่าง ช่องตัวเลข งวดชำระเริ่มว่าง) | รวมแล้ว (PR #25) · งานหน้าตา G1–G4 (`gemini/items-table-ui`) + ปรับการ์ดหน้าสร้างใบเสนอราคา 5 แถว/โหมดไร้กรอบ/ปุ่มอิสระสูงขึ้น + `ChoiceInput` จำแยกต่อผู้ใช้ (รวมชื่อโครงการและช่องลักษณะเดียวกันทั่วระบบ) + รวม `gemini/next-upgrade-16-5-1` + แยก `counterId`/`formatId` ออกจาก `idService` ไม่ให้ `sequence-server` ลาก `firebase-client` ใน branch `gemini/quotation-cards-ui` | Claude ตรวจ `/api/field-history` และระบบออกเลขที่แล้ว 2026-12-17: แก้ใน `claude/field-history-rules`, `claude/sequence-company-timezone` · เหลือ G8–G9 ตาม `docs/GEMINI_HANDOFF_ITEMS_TABLE_TH.md` |
| ขยายมาตรฐานการ์ดและฟอร์มกลางไปทุกหน้า (`FormPrimitives.tsx`) | รวมเข้า `main` แล้ว (PR #60) · แก้ `ReadonlyFieldValue` และเลขที่เอกสารใน `DocumentPageHeader` ให้ชี้ดูข้อความเต็ม (`OverflowTip`/`title`) และคัดลอกได้ (`select-text`) ใน PR #74 · เพิ่ม `px-2.5` ช่องราคากลาง BOM ใน `gemini/product-units-pages` | เหลือเก็บเล็กน้อย 1 จุด: `sales/quotations/[id]` ช่องที่อยู่ย่อใส่ `title={fullAddress}` ตอนล็อก (รอปิด branch เก่า `claude/project-name-choice`) |
| หน่วยสินค้าหลายขนาด (สายขด→เมตร, RJ45 ลัง→หัว) ผู้ใช้สั่ง 2026-12-11 | รวมเข้า `main` ครบแล้วทั้งฝั่งเซิร์ฟเวอร์และหน้าจอ: ตารางหน่วย + หน้ารายละเอียด/สร้างสินค้า + ราคาต่อหน่วยหลัก + สต็อกหน่วยหลัก + เอกสารขาย/จัดซื้อ/รับสินค้า + `noUsageSort` (PR #52–#112) | เหลือทดสอบบนหน้าจอจริงตามรายการด้านล่าง · นโยบายใน MODULE_NOTES ข้อ 9 และ 3.1 |
| ไฟล์แนบใบเสนอราคา | รวมเข้า `main` แล้ว (PR #62 + `gemini/attachments-card-ui` PR #72) | ยังไม่รองรับ DWG และ PDF เกิน ~550 KB (ต้องใช้ Cloud Storage) · ยังไม่ได้ลองบนหน้าจอจริง |
| ส่วนลดท้ายบิลเกินจริง (ใบเสนอราคา) | `claude/doc-discount-cap`: `calculateERPDocument` จำกัด % ไม่เกิน 100 และไม่ติดลบ · API สร้าง/บันทึกใบเสนอราคาไม่รับส่วนลดรวมเกินมูลค่ารายการ (400) | หน้าจอ (Gemini, PR #47): ตัดค่าตอนสลับ ฿ เป็น % และแสดง `summary.error` ก่อนกดบันทึก · `claude/erp-logic-money` รวม main แล้ว คงการจำกัดนี้ไว้ในแบบสตางค์ |
| ตรวจปุ่มที่ไม่ใช้ค่ากลาง | Claude ทำ `PillLink` + guard แล้ว (PR #22) · Gemini กวาดรอบแรกแล้ว (`gemini/ui-primitives-sweep` รวมแล้ว) | Gemini ทยอยลดจุดที่เหลือ นับด้วย `scripts/check-ui-primitives.js` แล้วรัน `--update` · รายการเดิมดู archive |
| หน้าจอของ API ที่ Claude ทำไว้ 2026-12-02 | รวมเข้า `main` ครบทั้ง 5 โมดูลแล้ว: `ewallet-ui` (#69), `sales-deposits-ui` (#70), `executive-cards-ui` (#71), `wht-received-ui` (#93), `petty-cash-ui` (#98) | เหลือทดสอบบนหน้าจอจริง |
| ใบเสนอราคา: สลับรูปแบบภาษี (PR #20, `src/lib/vat-markup.ts`) | ผู้ใช้ตัดสินแล้ว 2026-12-10: เปลี่ยนโหมดใดก็ตาม แปลงราคาและส่วนลดแบบจำนวนเงิน (บรรทัด + ท้ายบิล) ให้ยอดก่อน VAT คงเดิม · branch `claude/quotation-tax-mode-switch` | ไม่รวม VAT ↔ ไม่มี VAT ราคาเดิม (ยอดรวมลดลงเท่า VAT) · ยังไม่ได้ลองบนหน้าจอจริง |
| ตั้งเวลาออกจากระบบอัตโนมัติ (PR #14, #18) | ผู้ใช้ยืนยันว่าขึ้น 2026-12-05 | Gemini ตรวจ modal (หัว `Modal` ยังมีข้อความอังกฤษ) |
| ช่องเลือกที่พิมพ์ค้นได้ · ที่อยู่ลูกค้า (PR #20) · ข้อความล้นกรอบ (PR #21) · PDF ขอบเขตงาน | รวมแล้ว · ยังไม่ตรวจหน้าจริง | Gemini/ผู้ใช้ตรวจหน้าจอ · ใบเสนอราคาที่ส่งแล้วและขอบเขตงานยาว ควรตรวจว่าลูกค้าได้ข้อความครบ |
| โควตาฐานข้อมูลหมดเร็ว (PR #13 listener ใช้ร่วม) | deploy แล้ว | ดูกราฟ Usage เทียบก่อนแก้ · `claude/shared-list-reads` ย้ายจุดที่เหลือใน inventory/sales/procurement แล้ว · ขั้นต่อไปถ้ายังไม่พอ: ลดการโหลดสินค้าทั้งชุดใน `useProducts` |
| สินค้า 33 รหัสจากไฟล์ราคา (สถานะร่าง) | แก้หมวดแล้ว 2026-11-29 | ผู้ใช้ตรวจชื่อ/สเปกแล้วเปลี่ยนเป็นใช้งาน |
| สูตร BOM โซลาร์รุ่นใหม่ (แผง 630W, PLP, Optimizer, RSD) | รอไฟล์ Excel แม่แบบจากผู้ใช้ | ไฟล์สูตรแบบแบนมีเงื่อนไข GEN/MP/PB/O:/P: ที่ยังไม่ชัด |
| เทียบชื่อผู้ขายใน Stock PSG (A8) | รอไฟล์ครบจากผู้ใช้ | — |
| `firestore.rules` | deploy แล้ว 2026-12-17 17:17 น. ตรงกับ `main` (e225496) · รอ deploy เพิ่ม: `field_history`, `field_history_users` เขียน/อ่านผ่าน API เท่านั้น (`claude/field-history-rules`) | deploy จาก `D:\NEXUS-ERP-deploy` หลัง `git checkout --detach origin/main` ไม่ใช้โฟลเดอร์ที่ค้าง branch เก่า |
| ย้ายรหัสบัญชีเก่า (`scripts/migrate-account-codes.mts`) | มีในโค้ดแล้ว | ถามผู้ใช้ว่ารันสคริปต์แล้วหรือยัง |
| แอพหน้างานและลูกค้า (NEXUS Field) ผู้ใช้สั่ง 2026-12-17 | เฟส 0 สัญญา `src/lib/field-service.ts` (branch `claude/project-thread-crb717`) · เอกสารออกแบบ https://claude.ai/artifact/4ZTnFFwvgQBg5cpE4y9y4a | ผู้ใช้รวม PR สัญญา → Claude เฟส 1 (SLA/เลื่อนนัด/คิวตรวจ/rules) พร้อมกับ Gemini ทำหน้าจอเฟส 1–2 · เลิก `work_orders` ย้ายเช็กอินไป `visits` |

**ข้อควรรู้ของ API ที่รอหน้าจอ**
- มัดจำ `/api/sales/deposits`: เก็บใน `receipts` (`docKind: "deposit"`, เล่ม RE) · ยกเลิกใช้ action `cancel` (ใช้ `/api/finance/document-cancel` ไม่ได้) · ใบกำกับที่หักมัดจำแล้วยกเลิกคืนมัดจำไม่ได้ ให้ทำใบลดหนี้
- การ์ดผู้บริหาร `/api/reports/executive` (`include: ["cashCalendar","taxDue","topSales"]`): วันยื่นภาษีเป็นของไทย (`TAX_DUE_DAY` ใน `src/lib/dashboard-cards.ts`) ไม่คิดวันขยาย
- เงินสดย่อย `/api/finance/petty-cash` (บัญชี 1111-01): ผู้ใช้ต้อง deploy rules หลังแอป · ยังไม่มีหัก ณ ที่จ่ายในใบสำคัญจ่าย
- e-Wallet (บัญชี 1114-00): ยังไม่หักค่าธรรมเนียมอัตโนมัติ · ถอนเข้าธนาคารลงสมุดรายวัน Dr 1112-00 / Cr 1114-00

## รอทดสอบกับฐานข้อมูลจริงหรือเบราว์เซอร์ (รวมทดสอบทีเดียวหลัง 15:00 น.)

- ต้นทุนจริงโครงการ (`claude/project-actual-cost`): เปิดแท็บงบประมาณ & กำไร ยอดต้นทุนจริงและกำไรคาดการณ์ต้องเท่าหน้ารายละเอียดโครงการเดียวกัน · อนุมัติใบสั่งซื้อโครงการแล้วยอดผูกพันเปลี่ยน
- งานบริการ BOM 7 หมวด: การคำนวณผ่านแล้ว 2026-11-29 · เหลือเปิดในหน้าจอ แล้วบันทึกราคาขายตาม markup
- ใบเสนอราคา: บรรทัดไฟเบอร์ (core และระยะ) → ต้นทุนและราคาเปลี่ยนตาม · ปุ่ม "เติมขอบเขตงานจาก BOM" · PDF แสดงขอบเขตงาน ข้อยกเว้น การรับประกัน
- เมนู "เพิ่มเติม" ในหน้าโครงการ และเมนูพิมพ์ในใบสั่งขายที่มีใบส่งของ
- ตารางขยายรายการอุปกรณ์ BOM (PR #5): แก้จำนวน ลบ เพิ่ม แล้วบันทึก (ใช้งานบริการ TEST แล้วลบ)
- หน้านำเข้าราคาผู้ขาย: จับคู่ชื่อแล้วนำเข้า → ครั้งหน้าต้องจับคู่ให้เอง (`nameAliases`)
- ตารางรายการสินค้า (PR #25)
- ใบเสนอราคา (`calculateERPDocument` คิดเป็นสตางค์แล้ว, branch `claude/erp-logic-money`): เปิดใบเสนอราคาเดิมที่มีส่วนลดเอกสารและหัก ณ ที่จ่าย ยอดรวม/VAT/WHT ต้องเท่าเดิมหรือต่างไม่เกิน 0.01 บาท
- แท็บตั้งค่า "ภาษาและภูมิภาค": เปิดดูค่าเดิม (ต้องเป็นค่าไทย) บันทึกโดยไม่เปลี่ยนอะไร แล้วดู audit log ว่าไม่มีรายการเปลี่ยนค่า
- หน้ามัดจำและการ์ดผู้บริหาร (`gemini/sales-deposits-ui`, `gemini/executive-cards-ui` PR #70–#71): ตรวจปุ่ม e-Wallet (2 คอลัมน์) และการ์ดภาษี "ไม่มีรายการ" บนหน้าจอจริง
