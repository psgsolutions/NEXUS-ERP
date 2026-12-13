# PROJECT_STATE.md: งานค้างล่าสุด

อัปเดต 2026-12-09 · แก้ไฟล์นี้ทุกครั้งที่ทำงานเสร็จหรือมีงานค้างใหม่ (ลบแถวที่เสร็จและไม่มีอะไรต้องทำต่อ)
กฎร่วมอยู่ที่ `AGENTS.md` · นโยบายที่ผู้ใช้ตัดสินแล้วและรายละเอียดโมดูลอยู่ที่ `docs/MODULE_NOTES_TH.md` · ภาพรวมระบบชุดเก่า (2026-09, ล้าสมัยบางส่วน) และรายงานตรวจปุ่ม 2026-12-05 อยู่ที่ `docs/archive/PROJECT_STATE_2026-09_TH.md`
2026-12-10: ลบสคริปต์ใช้ครั้งเดียวที่ root, `backup_v3/`, `artifacts/layout/` (ภาพที่ `check:layout` สร้างใหม่ได้) และเอกสาร spec รุ่นเก่าที่เลิกใช้ ดูย้อนหลังได้จากประวัติ git · แม่แบบ PR วิธีทดสอบ และแนวทางประหยัด token ย้ายไป `docs/AI_WORKFLOW_TH.md`

## งานส่งต่อระหว่าง AI

กติกาอยู่ที่ `AGENTS.md` หัวข้อ E · เริ่มงานให้อ่านตารางนี้ก่อน แถวที่เสร็จแล้วลบได้หลังรวม PR

| จาก → ถึง | เรื่อง | branch / PR | สถานะ |
|---|---|---|---|
| Claude → Gemini | ราคาทุนผู้ขายและการตั้งราคาขายเป็นต่อหน่วยหลัก แก้ได้ทุกช่อง (`SupplierMatrix`, `SupplierProductsCard`, `ProductSuppliersBox`, `inventory/products/new`, `inventory/[id]` แท็บราคา) ใช้ `src/lib/main-unit-price.ts` | `claude/main-unit-prices` (helper) | รอ Gemini ทำหน้าจอหลังรวม helper |
| Claude → Gemini | แนวช่องกรอกเท่ากันทุกแถว (`FormField` + แถวฟอร์มใช้ `items-start` แทน `items-end`) และข้อความใต้ช่องให้อ่านง่าย | `gemini/form-row-align` | รอ Gemini |
| Claude → Gemini | สต็อกแสดงและกรอกเป็นหน่วยหลัก (รายการสินค้า หน้าสินค้า ตรวจนับ ระดับสต็อก) ใช้ `src/lib/stock-packs.ts` | `claude/main-unit-stock` (helper) | รอ Gemini ทำหน้าจอหลังรวม helper |
| Claude → Gemini | ตรวจหน้าจอ: รายการที่เลือกบ่อยขึ้นบนสุดใน `PillSelect`/`SmartSelect` (เส้นคั่นใต้กลุ่มใช้บ่อย) และใส่ `noUsageSort` ในช่องที่ลำดับมีความหมาย (เดือน ขนาด ลำดับงวด) | `claude/frequent-choices` | รอ Gemini |
| Claude → Gemini | ตรวจหน้าจอ 5 branch ที่ Claude เพิ่ม commit: ปุ่ม e-Wallet ในหน้ามัดจำ (2 คอลัมน์), การ์ดภาษี "ไม่มีรายการ" | `gemini/sales-deposits-ui`, `gemini/executive-cards-ui` | รอ Gemini |
| Claude → Gemini | แก้ `ProductUnitsCard.tsx` ตามผลตรวจก่อนเปิด PR: ล็อกช่องระหว่างดูตัวอย่าง, ไม่รับตัวเลขที่อ่านไม่ได้, ตรึงบรรจุภัณฑ์หลัก | `gemini/product-units-card` | เสร็จ (รวมแล้ว) |
| Gemini → Claude | ตรวจซ้ำ PR 1 หน้าจอสินค้าหลายหน่วย (`ProductUnitsCard.tsx`): แก้ `shouldFollowBase` ใน `handleBaseUnitChange` ไม่ให้เปลี่ยน `mainUnit` ตามหน่วยเล็กสุดใหม่เมื่อ `mainUnit` คือ `stockUnit` เดิม (ทั้งกรณีกรอกทุน/เลือกกล่องเองก่อน แล้วค่อยเปลี่ยนเป็นเมตร) · ทดสอบครบทั้ง 3 ลำดับได้ เมตร 22/28 และ กล่อง 6,450.75/7,500 | `gemini/product-units-card` | เสร็จ (รวมแล้ว) |
| Gemini → Claude | ตรวจซ้ำ PR 2 หน้าจอสินค้าหลายหน่วย (`inventory/[id]/page.tsx`, `SupplierMatrix.tsx`, `SupplierProductsCard.tsx`, `ProductSuppliersBox.tsx`): ออกจากโหมดแก้ไข+รีเซ็ตทั้งฟอร์มพร้อมแจ้งเตือนเมื่อแปลงหน่วยระหว่างแก้ (จำด้วย ref แยกตาม productId), ซ่อน `ProductUnitsCard` ตอนแก้ไข, แสดง `บาท/<หน่วยเล็กสุด>` ใน `ProductSuppliersBox`, และลบ `data-price-pos-units-locked` | `gemini/product-units-pages` | เสร็จ (รวมแล้ว) |
| Gemini → Claude | ตรวจ PR แก้ตาม PR #77 (`inventory/[id]/page.tsx`): เพิ่ม `if (productsLoading) return;` ก่อนอ่าน `companyProducts` ใน `useEffect` ซิงก์สินค้า (รอครบ 3 แหล่ง root/กลาง/บริษัท ก่อนตรวจ `prevUnitsRef` กันเปิด `?edit=1` เด้งออกผิด) · ทดสอบจำลองครบทั้ง 3 เคสแล้ว | `gemini/product-units-loading-fix` | เสร็จ (Claude ตรวจผ่าน 7b0ad71 รอรวม PR) |
| Gemini → Claude | ตรวจ PR 3 หน้าสร้างสินค้าใหม่ (`inventory/products/new/page.tsx`): ใช้ `ProductUnitsEditor` แทน `UomHierarchyBuilder`, ผู้ใช้เลือกเปิดหลายหน่วยเอง (ไม่เปิดไม่ส่ง `unitPricing`), ส่ง `multiUnit`/`costUnit` ให้ `SupplierMatrix`, แปลงยอดยกมาและต้นทุนยกมาเป็นหน่วยเล็กสุดด้วย `toBaseMovement()` (ไม่ใช้ต้นทุนที่ปัดขึ้น) และแสดงชื่อหน่วยกำกับทุกช่อง | `gemini/product-units-new` | รวมแล้ว PR #78 · มีจุดแก้ตาม 3 จุด ใน gemini/product-units-new-fix |
| Gemini → Claude | ตรวจ PR แก้ตาม PR #78 (`inventory/products/new/page.tsx`): ล้างราคา/ระดับสต็อก/ราคาผู้ขายเมื่อเปลี่ยนหน่วยพร้อมแจ้งเตือนด้วย `effectiveBaseUnit` (ไม่ล้างตอน clone สินค้าหลายหน่วย), `baseUnitCostExact` ใช้ `mainCost` ก่อนเสมอ + ตัวอย่างต้นทุนยกมาตรงค่าจริง (แสดง "ใช้ต้นทุนต่อหน่วยเล็กสุด" เมื่อไม่มี `mainCost` และไม่ใช่หน่วยเล็กสุด), `applyClone` ล้าง `barcode` ทุก tier | `gemini/product-units-new-fix` | เสร็จ (แก้ 2 จุดเล็กหลัง Claude ตรวจ 0b36a95 รอรวม PR) |
| Claude → Gemini | ตรวจหน้าจอฟอร์มไร้กรอบ (หน้าสินค้าแท็บราคา, หน้าแก้ไขใบเสนอราคา) และแก้ `FormPrimitives.tsx` ให้ชี้ดูและคัดลอกข้อความอ่านอย่างเดียวได้ | `gemini/readonly-field-ux` (ต่อจาก PR #60) | เสร็จ (รวมแล้ว PR #74) |
| Claude → Gemini | ปรับหน้าตา `DocumentAttachmentsCard.tsx` (PR #62): ป้าย "รออัปโหลด" ไอคอน `Eye` หน้าต่างดูไฟล์มีชื่อไฟล์ ปิดด้วย `Escape` ปุ่ม `type="button"` ปิดปุ่มลบขณะ `busy` (ใช้ `openingKey` ที่ hook ให้) · ห้ามย้ายตรรกะออกจาก `src/hooks/useAttachments.ts` | `gemini/attachments-card-ui` (ต่อจาก #62) | เสร็จ (รอรวม PR) |
| Claude → Claude | วันที่เริ่มต้นที่เหลือ (`toISOString` = วันที่ UTC): `sales/page.tsx` `sales/orders/[id]` รอ `gemini/sales-deposits-ui` · modal อื่นทำแล้วใน `claude/today-modals` · `SalesOrderModal` `PaymentModal` `ReceiptModal` ลบใน #66 | - | รอ Claude |
| Gemini → Claude | ตรวจ G2 PR 1 เลือกหน่วยในบรรทัดเอกสารขาย (`DocumentItemsTable.tsx` + ส่ง `unitMode="sale"` จาก `sales/quotations/new`, `sales/quotations/[id]` พร้อม `isLocked`, `sales/orders/new`): ใช้ `lineUnitOptions`/`saleLineForUnit`/`productBaseUnit` + `withAutoPrice`, ไม่รวมแถวสินค้าซ้ำ (`onProductSelected` เรียก `updateItemFields` ตรง), เตือนหน่วยนอกสายโดยไม่แก้ค่าเดิม, ซ่อน `SupplierPriceSelector` และซ่อน `PriceBasePanel` เมื่อไม่ใช่หน่วยเล็กสุด, ขยายคอลัมน์หน่วยเป็น 80px (ผลรวม 980px พอดี) · หมายเหตุ: ยังไม่ใส่ `noUsageSort` บน `PillSelect` เพราะ `claude/frequent-choices` ยังไม่รวมเข้า main | `gemini/line-units-sales` | เสร็จ (รวมแล้ว PR #86) |
| Gemini → Claude | ตรวจ PR A (`gemini/form-row-align`): `FormField` หัวช่องสูงคงที่ `h-5` แยกหน่วยท้ายป้ายไม่ถูกตัดหาย + `OverflowTip`, แสดง `error` แทน `hint` ด้วยขนาด/ระยะเดียวกัน, เปลี่ยน `items-end` → `items-start` และใช้ `grid` ใน `inventory/products/new` + `SupplierMatrix` พร้อมกฎข้อ 7 ใน `docs/UI_STANDARD_TH.md` (ต้องรวมก่อนเริ่ม `gemini/main-unit-new`) | `gemini/form-row-align` | เสร็จ (รวมแล้ว PR #87) |
| Gemini → Claude | ตรวจซ้ำ `gemini/main-unit-detail` (ข้อ 3–4 + แก้ตามผลตรวจ 2a–d): แท็บราคา `inventory/[id]` ใช้ `unitPrice(productUnitChain(p), p.unitPricing, main.unit)` fallback `priceToMain` สำหรับราคาขายปลีก, `MasterMetricCard` ต้นทุนเฉลี่ยใช้ `costWACDisplay` และ `บาท/<หน่วยหลัก>`, จำชื่อหน่วยหลักตอนเข้าแก้ไข (รวม `?edit=1`) กันบันทึกเมื่อหน่วยหลักเปลี่ยน (อัตราเปลี่ยนแต่ชื่อเดิมบันทึกได้ปกติ), และ `ProductSuppliersBox`/`SupplierProductsCard` รวมจัดแถว `items-start` + `data-field-action-align` + `pt-[22px]` หลัง merge `main` | `gemini/main-unit-detail` | เสร็จ (Claude ตรวจ 518fd9a ผ่านแล้ว · เพิ่ม 2d รอรวม PR) |

## งานค้าง

| เรื่อง | สถานะ | ทำต่ออย่างไร |
|---|---|---|
| ตั้งค่าบริษัท: เขตเวลา สกุลเงิน อัตรา VAT/WHT (กฎข้อ 6) | PR #3, #4, #44 รวมแล้ว · PR ล่าสุด: สูตรวันที่ฝั่งหน้าจอ (รวมงาน `gemini/ui-datetime-sweep`), ใบลดหนี้ รับสินค้า POS ตารางรายการ ใช้ VAT/WHT จากตั้งค่า + `npm run check:regional` | หน้าจอยังใช้เขตเวลาค่าเริ่มต้น (Bangkok) · วันที่เริ่มต้นของเอกสารใช้ `useToday()` ตามเขตเวลาบริษัท (PR #65) · จุดเก่าใน baseline เหลือ 0 (branch `claude/regional-leftovers` ลบหน้าต่างตัวอย่าง 4 ไฟล์ที่ไม่มีหน้าไหนเปิดใช้) · ยังไม่ทำ: หลายสกุลเงิน เอกสาร TH/EN e-Tax |
| ตารางรายการสินค้า (แถวร่าง ช่องตัวเลข งวดชำระเริ่มว่าง) | รวมแล้ว (PR #25) · งานหน้าตา G1–G4 (`gemini/items-table-ui`) + ปรับการ์ดหน้าสร้างใบเสนอราคา 5 แถว/โหมดไร้กรอบ/ปุ่มอิสระสูงขึ้น + `ChoiceInput` จำแยกต่อผู้ใช้ (รวมชื่อโครงการและช่องลักษณะเดียวกันทั่วระบบ) + รวม `gemini/next-upgrade-16-5-1` + แยก `counterId`/`formatId` ออกจาก `idService` ไม่ให้ `sequence-server` ลาก `firebase-client` ใน branch `gemini/quotation-cards-ui` | **ต้องให้ Claude ตรวจ** `/api/field-history/route.ts` (per-user scope) และ `sequence-engine.ts`/`sequence-server.ts`/`idService.ts` · เหลือ G8–G9 ตาม `docs/GEMINI_HANDOFF_ITEMS_TABLE_TH.md` |
| ขยายมาตรฐานการ์ดและฟอร์มกลางไปทุกหน้า (`FormPrimitives.tsx`) | รวมเข้า `main` แล้ว (PR #60) · แก้ `ReadonlyFieldValue` และเลขที่เอกสารใน `DocumentPageHeader` ให้ชี้ดูข้อความเต็ม (`OverflowTip`/`title`) และคัดลอกได้ (`select-text`) ใน PR #74 · เพิ่ม `px-2.5` ช่องราคากลาง BOM ใน `gemini/product-units-pages` | เหลือเก็บเล็กน้อย 1 จุด: `sales/quotations/[id]` ช่องที่อยู่ย่อใส่ `title={fullAddress}` ตอนล็อก (รอปิด branch เก่า `claude/project-name-choice`) |
| หน่วยสินค้าหลายขนาด (สายขด→เมตร, RJ45 ลัง→หัว) ผู้ใช้สั่ง 2026-12-11 | ฝั่งเซิร์ฟเวอร์รวมเข้า `main` แล้ว (PR #52–#58, PR #75–#76, PR #83 `src/lib/line-units.ts`) · **G1 PR 1–3 รวมแล้ว (PR #73, #77, #78, #80)** · **G2 PR 1 (`gemini/line-units-sales`):** เลือกหน่วยในบรรทัดเอกสารขาย (ใบเสนอราคาและใบสั่งขาย) ด้วย `lineUnitOptions()`/`saleLineForUnit()` เสร็จแล้ว รอ Claude ตรวจ | **G2 PR 2 Gemini:** ใบขอซื้อ ใบสั่งซื้อ รับสินค้า (รอ Claude กำหนดวิธีคิดราคาซื้อตามหน่วย) · เติม `noUsageSort` ใน `DocumentItemsTable` หลัง `claude/frequent-choices` รวม · นโยบายใน MODULE_NOTES ข้อ 9 และ 3.1 |
| ไฟล์แนบใบเสนอราคา | PR #62 รวมแล้ว (เก็บจริงผ่าน `/api/attachments` · ตรรกะที่ `src/hooks/useAttachments.ts`) · Gemini ปรับหน้าตาการ์ดเพิ่มใน branch `gemini/attachments-card-ui` (ป้ายรออัปโหลด ไอคอน `Eye` หน้าต่างดูไฟล์มีชื่อไฟล์/`Escape`/`type="button"` ปิดปุ่มลบขณะ `busy`) | ยังไม่รองรับ DWG และ PDF เกิน ~550 KB (ต้องใช้ Cloud Storage) · ยังไม่ได้ลองบนหน้าจอจริง · รอรวม PR `gemini/attachments-card-ui` |
| ส่วนลดท้ายบิลเกินจริง (ใบเสนอราคา) | `claude/doc-discount-cap`: `calculateERPDocument` จำกัด % ไม่เกิน 100 และไม่ติดลบ · API สร้าง/บันทึกใบเสนอราคาไม่รับส่วนลดรวมเกินมูลค่ารายการ (400) | หน้าจอ (Gemini, PR #47): ตัดค่าตอนสลับ ฿ เป็น % และแสดง `summary.error` ก่อนกดบันทึก · `claude/erp-logic-money` รวม main แล้ว คงการจำกัดนี้ไว้ในแบบสตางค์ |
| ตรวจปุ่มที่ไม่ใช้ค่ากลาง | Claude ทำ `PillLink` + guard แล้ว (PR #22) · Gemini กวาดรอบแรกแล้ว (`gemini/ui-primitives-sweep` รวมแล้ว) | Gemini ทยอยลดจุดที่เหลือ นับด้วย `scripts/check-ui-primitives.js` แล้วรัน `--update` · รายการเดิมดู archive |
| หน้าจอของ API ที่ Claude ทำไว้ 2026-12-02 | Gemini มี branch แล้วแต่ยังไม่รวม: `gemini/wht-received-ui` (ทะเบียน 50 ทวิ), `gemini/sales-deposits-ui` (มัดจำ), `gemini/executive-cards-ui` (การ์ดผู้บริหาร), `gemini/petty-cash-ui` (เงินสดย่อย), `gemini/ewallet-ui` (e-Wallet) | Claude ตรวจ PR ก่อนรวม · ข้อควรรู้ของแต่ละ API อยู่ด้านล่าง |
| ใบเสนอราคา: สลับรูปแบบภาษี (PR #20, `src/lib/vat-markup.ts`) | ผู้ใช้ตัดสินแล้ว 2026-12-10: เปลี่ยนโหมดใดก็ตาม แปลงราคาและส่วนลดแบบจำนวนเงิน (บรรทัด + ท้ายบิล) ให้ยอดก่อน VAT คงเดิม · branch `claude/quotation-tax-mode-switch` | ไม่รวม VAT ↔ ไม่มี VAT ราคาเดิม (ยอดรวมลดลงเท่า VAT) · ยังไม่ได้ลองบนหน้าจอจริง |
| บัญชีรายได้ตามชนิดรายการ (สินค้า 4111-00 / บริการ 4112-00) | ใบกำกับภาษีทำแล้ว | ยังไม่แก้ใบเพิ่มหนี้ (`sales/cndn` ลง 4111-00 ทั้งหมด) และ POS (`posBatch.service.ts`) |
| ตั้งเวลาออกจากระบบอัตโนมัติ (PR #14, #18) | ผู้ใช้ยืนยันว่าขึ้น 2026-12-05 | Gemini ตรวจ modal (หัว `Modal` ยังมีข้อความอังกฤษ) |
| ช่องเลือกที่พิมพ์ค้นได้ · ที่อยู่ลูกค้า (PR #20) · ข้อความล้นกรอบ (PR #21) · PDF ขอบเขตงาน | รวมแล้ว · ยังไม่ตรวจหน้าจริง | Gemini/ผู้ใช้ตรวจหน้าจอ · ใบเสนอราคาที่ส่งแล้วและขอบเขตงานยาว ควรตรวจว่าลูกค้าได้ข้อความครบ |
| โควตาฐานข้อมูลหมดเร็ว (PR #13 listener ใช้ร่วม) | deploy แล้ว | ดูกราฟ Usage เทียบก่อนแก้ · ถ้ายังหมดเร็ว ย้าย `onSnapshot` ตรงใน inventory/sales/procurement ไป hook กลาง (MODULE_NOTES ข้อ 10) |
| สินค้า 33 รหัสจากไฟล์ราคา (สถานะร่าง) | แก้หมวดแล้ว 2026-11-29 | ผู้ใช้ตรวจชื่อ/สเปกแล้วเปลี่ยนเป็นใช้งาน |
| สูตร BOM โซลาร์รุ่นใหม่ (แผง 630W, PLP, Optimizer, RSD) | รอไฟล์ Excel แม่แบบจากผู้ใช้ | ไฟล์สูตรแบบแบนมีเงื่อนไข GEN/MP/PB/O:/P: ที่ยังไม่ชัด |
| เทียบชื่อผู้ขายใน Stock PSG (A8) | รอไฟล์ครบจากผู้ใช้ | — |
| `firestore.rules` (financialLedgers, `petty_cash` ผ่าน API) · ย้ายรหัสบัญชีเก่า (`scripts/migrate-account-codes.mts`) | มีในโค้ดแล้ว | ถามผู้ใช้ว่า deploy rules / รันสคริปต์แล้วหรือยัง |

**ข้อควรรู้ของ API ที่รอหน้าจอ**
- มัดจำ `/api/sales/deposits`: เก็บใน `receipts` (`docKind: "deposit"`, เล่ม RE) · ยกเลิกใช้ action `cancel` (ใช้ `/api/finance/document-cancel` ไม่ได้) · ใบกำกับที่หักมัดจำแล้วยกเลิกคืนมัดจำไม่ได้ ให้ทำใบลดหนี้
- การ์ดผู้บริหาร `/api/reports/executive` (`include: ["cashCalendar","taxDue","topSales"]`): วันยื่นภาษีเป็นของไทย (`TAX_DUE_DAY` ใน `src/lib/dashboard-cards.ts`) ไม่คิดวันขยาย
- เงินสดย่อย `/api/finance/petty-cash` (บัญชี 1111-01): ผู้ใช้ต้อง deploy rules หลังแอป · ยังไม่มีหัก ณ ที่จ่ายในใบสำคัญจ่าย
- e-Wallet (บัญชี 1114-00): ยังไม่หักค่าธรรมเนียมอัตโนมัติ · ถอนเข้าธนาคารลงสมุดรายวัน Dr 1112-00 / Cr 1114-00

## รอทดสอบกับฐานข้อมูลจริงหรือเบราว์เซอร์ (รวมทดสอบทีเดียวหลัง 15:00 น.)

- งานบริการ BOM 7 หมวด: การคำนวณผ่านแล้ว 2026-11-29 · เหลือเปิดในหน้าจอ แล้วบันทึกราคาขายตาม markup
- ใบเสนอราคา: บรรทัดไฟเบอร์ (core และระยะ) → ต้นทุนและราคาเปลี่ยนตาม · ปุ่ม "เติมขอบเขตงานจาก BOM" · PDF แสดงขอบเขตงาน ข้อยกเว้น การรับประกัน
- เมนู "เพิ่มเติม" ในหน้าโครงการ และเมนูพิมพ์ในใบสั่งขายที่มีใบส่งของ
- ตารางขยายรายการอุปกรณ์ BOM (PR #5): แก้จำนวน ลบ เพิ่ม แล้วบันทึก (ใช้งานบริการ TEST แล้วลบ)
- หน้านำเข้าราคาผู้ขาย: จับคู่ชื่อแล้วนำเข้า → ครั้งหน้าต้องจับคู่ให้เอง (`nameAliases`)
- ตารางรายการสินค้า (PR #25)
- ใบเสนอราคา (`calculateERPDocument` คิดเป็นสตางค์แล้ว, branch `claude/erp-logic-money`): เปิดใบเสนอราคาเดิมที่มีส่วนลดเอกสารและหัก ณ ที่จ่าย ยอดรวม/VAT/WHT ต้องเท่าเดิมหรือต่างไม่เกิน 0.01 บาท
- แท็บตั้งค่า "ภาษาและภูมิภาค": เปิดดูค่าเดิม (ต้องเป็นค่าไทย) บันทึกโดยไม่เปลี่ยนอะไร แล้วดู audit log ว่าไม่มีรายการเปลี่ยนค่า
