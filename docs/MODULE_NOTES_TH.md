# บันทึกโมดูลสำหรับพัฒนาต่อ (คลังสินค้า · BOM · จัดซื้อ · ข้อมูลหลัก)

สรุปฟีเจอร์ ต.ค.–ธ.ค. 2569: ไฟล์หลัก ที่เก็บข้อมูล ข้อห้าม และนโยบายที่ผู้ใช้ตัดสินแล้ว อ่านคู่กับ `AGENTS.md` (กฎที่อยู่ใน AGENTS แล้วไม่เขียนซ้ำที่นี่)

## 1. ข้อมูลหลักแชร์ในเครือ (products / suppliers / contractors / customers)

- กลาง `groups/{g}/{entity}/{id}` (ชื่อ SKU บาร์โค้ด ยี่ห้อ/รุ่น หน่วยหลัก เลขภาษี) · ของบริษัท `companies/{c}/{entity}/{id}` id เดียวกัน (สต็อก ต้นทุน ราคาขาย เครดิต `supplierConfig` `serviceRecipe` ราคากลาง `packOf`)
- `src/lib/master-data.ts`: `MASTER_SCHEMAS` กำหนดฟิลด์ identity/shared/unique ฟิลด์นอก schema ไปอยู่เอกสารของบริษัท · server ใช้ `product-store.server.ts`, `master-store.server.ts` · หน้าจอใช้ `useMasterData`, `useMasterRecords` (`useProducts`, `useSuppliers`, …)
- `/api/master-data` (create, update, remove, adopt) ออกรหัส CUS/SUP/SUB/PRD ในทรานแซกชัน คีย์ห้ามซ้ำที่ `groups/{g}/unique_keys` · ห้ามเก็บข้อมูลหลักไว้แค่ใต้ `companies/{id}`
- คู่ค้า: คีย์ห้ามซ้ำ = taxId + branchCode + unitName (ว่างใช้ชื่อ) · ชื่อบนเอกสารภาษีใช้ `partyDocName()` (`src/lib/party-identity.ts`) · เลขภาษีตรวจ mod 11

## 2. ล็อตสินค้าและต้นทุน FIFO

- `src/lib/stock-service.ts` (`processStockMovements`) + `src/lib/stock-lots.ts` · วิธีคิดต้นทุน `companies.settings.costMethod` (ค่าเริ่มต้น FIFO)
- IN สร้างล็อต `companies/{C}/stock_lots/LOT-YYMM-0001` (ผู้ขาย PO GR โครงการ วันที่รับ) · OUT ตัดล็อตที่ผู้ใช้เลือก (`lots`) ก่อน แล้ว FIFO
- ตัวเลือก: `skipGl` บน OUT ไม่ลงต้นทุนขาย (ตรวจนับ แบ่งบรรจุ) · `costFrom {index, share}` บน IN เอาต้นทุนจาก OUT ชุดเดียวกัน · `extraReads` / `extraWrites(tx, applied)` เขียนเอกสารอื่นในทรานแซกชันเดียว (`applied`: `transactionIds`, `lotNos`, `unitCosts`, `totalValues`)
- `stock_lots` อ่านผ่าน `/api/inventory/lots` เท่านั้น (open, product, trace, importOpening) · หน้าจอ `LotPicker`, `ProductLotsCard`

## 3. แบ่งบรรจุ (Repack)

- `/inventory/repack`, `/api/inventory/repack` (list, run), `src/lib/repack.ts`
- ห่อเล็กผูกต้นทางด้วย `product.packOf {productId, pieces, pieceUnit}` (ของบริษัท) ต้นทางจำ `repackPieces`
- บันทึกด้วย `processStockMovements` ครั้งเดียว: OUT ต้นทาง (`skipGl`) แล้ว IN ห่อเล็ก (`costFrom`) มูลค่าคลังเท่าเดิม ไม่ลงต้นทุนขาย · เลข `RP-YYMM-0001` ที่ `companies/{C}/repacks`
- เศษไม่ครบห่อ: เก็บเป็นสินค้าแยกชิ้น หรือตัดเป็นเศษสูญเสีย (เฉพาะเมื่อเหลือน้อยกว่า 1 ห่อ)
- ฉลาก JsBarcode CODE128 จากบาร์โค้ด (ไม่มีใช้ SKU) 3 ขนาด เลือกแสดงราคาได้

## 4. ตรวจสินค้าซ้ำ

- `src/lib/product-match.ts` (`createDuplicateFinder`, `findDuplicateCandidates`, `canonTokens`, `normalizeSynonyms`): คำพ้องไทย/อังกฤษ ทำสเปกให้รูปแบบเดียว (CAT6, 305m, 1/2in) · **สเปกขัดกันไม่จับคู่เด็ดขาด** (CAT6/CAT5e, ถุง 50/100)
- คำพ้องของบริษัท `companies/{C}/settings/product-match` ผ่าน `/api/inventory/product-match` แก้ที่การ์ดในหน้านำเข้า
- ใช้ที่หน้านำเข้า Excel (`src/lib/import/product-dups.ts`, ปุ่ม "ใช้สินค้าเดิม") และฟอร์มเพิ่มสินค้า (`findSimilarProducts`)
- ยังไม่ทำ: ตรวจซ้ำภายในไฟล์เดียวกัน, เครื่องมือรวมสินค้าซ้ำ

## 5. BOM งานติดตั้ง และราคากลาง

- ราคากลางอยู่ที่สินค้าของบริษัท: `bomCode` (เช่น `UTP-CAT6`), `refCost` ต่อหน่วยหลัก, `refCostUnit`/`refCostPer`, `refCostStatus` ("" / WEB / Y = ประมาณการ แสดงแดง ต้องยืนยัน) · สินค้ากลางผูกรุ่นที่ซื้อจริงด้วย `realModels [{productId, primary, per}]`
- หน้า `/inventory/ref-prices` + `/api/inventory/ref-prices` (list, match, apply, setRef, settings, saveSettings)
- `src/lib/bom.ts` ตัวคำนวณ (`expandBom`, `jobBom`) นิพจน์ปลอดภัย (ceil floor min max gt) ตั้งค่า `companies/{C}/settings/bom` · `src/lib/bom-kinds.ts` 7 หมวด LAN FIBER CCTV ELEC SOLAR DC TRAY (รูปแบบงาน `SVC-*` ช่องกรอก สูตร ขอบเขตงาน ข้อยกเว้น) · `src/lib/bom-quote.ts` บรรทัดใบเสนอราคา (`recipe.bomInputs`, `priceManual`, `bomRounding`) และใบขอซื้อจาก BOM (`src/lib/pr-draft.ts`)
- งานบริการใช้ `serviceRecipe` (วัสดุ + ค่าแรง + `bom`) แก้ที่ `ServiceRecipeCard` หรือ `/inventory/services/new`
  - ตารางขยาย: แก้จำนวน ลบ เพิ่มอุปกรณ์/ค่าแรง เก็บลง `serviceRecipe.bom.comps` เมื่อกดบันทึกค่าเริ่มต้น · รายการตามระยะเก็บส่วนต่างใน `adj` รายการคงที่แก้ `fixed` · สินค้าที่ไม่มีราคากลางใช้รหัส `@<productId>` (`productCode()`, `useBom().resolve`) คิดต้นทุนเฉลี่ย
  - งานบริการไม่มีสต็อก (ผู้ใช้ตัดสิน 2026-11-30): ใส่จำนวนในใบเสนอราคาได้เลย มีในรายการสินค้าเพื่อคำนวณราคาและจัดการอัตโนมัติ หน้าสินค้าจึงซ่อนแท็บควบคุมสต็อก ยอดคงเหลือ/จอง และมูลค่าคงคลัง (สต็อกที่ตัดคือวัสดุในสูตร)
- ราคาขาย: งาน BOM markup 30% จากต้นทุน · งานบริการแบบเดิม margin 20% (ราคา = ต้นทุน / 0.8)
- `priceManual`, `bomRounding` ส่งต่อ ใบเสนอราคา → ใบสั่งขาย → ใบแจ้งหนี้ (`sanitizeLines` ใน `doc-totals.ts`)
- เทสต์เทียบค่าจาก Excel จริง (`tests/unit/bom*.test.ts`) แก้สูตรแล้วผลต้องยังตรง Excel

## 6. ราคาผู้ขาย (Supplier Matrix)

- `product.supplierConfig[]` (ของบริษัท) ต่อผู้ขาย: `latestCost` (อัปเดตตอน GR) · `listPrice`/`listPriceAt`/`listPriceRef` ราคาก่อนส่วนลด **ไม่ใช่ต้นทุน** · `quotedCost`/`quotedAt`/`quoteRef`/`quoteProject` ใช้เป็น `latestCost` เฉพาะเมื่อยังไม่เคยรับของจากรายนั้น (`lastReceivedAt` ว่าง)
- นำเข้า: `/procurement/supplier-prices`, `/api/procurement/supplier-prices`, `src/lib/supplier-prices.ts` · ราคาวันที่ใหม่กว่าไม่ถูกทับ (นำเข้าซ้ำได้) · `priceInProductUnit`: หน่วยไม่ตรง = ไม่นำเข้า ตรงหน่วยแพ็คแปลงให้
- ชื่อผู้ขายที่ผู้ใช้จับคู่เองจำไว้ที่ `companies/{C}/suppliers/{id}.nameAliases`
- แคตตาล็อก SiS `supplier_catalogs/{G}__SIS` ผ่าน `/api/catalog` · **ห้ามนำเข้า SiS ทั้งหมด** (~26,000 รายการ กินโควตา) ใช้ adopt ทีละรายการ

## 7. แจ้งเตือนต้นทุนและงานบริการในเอกสาร

- หลังรับสินค้า ต้นทุนเปลี่ยนเกิน 5% สร้าง `price_alerts/{docType}_{docId}_{productId}` (อ่านผ่าน API) แจ้งเจ้าของเอกสาร PURCHASING EXECUTIVE · กด "ปรับ" เปลี่ยนเฉพาะต้นทุน ราคาขายคงเดิม
- งานบริการในเอกสารลูกค้าแสดงบรรทัดเดียวพร้อม "ประกอบด้วย …" · วัสดุตัดสต็อกตอนเบิก/รับงาน ใบสั่งขายจองวัสดุตามสูตร

## 8. กติกา UI ที่ตกลงกับผู้ใช้ (เพิ่มเติมจาก `docs/UI_STANDARD_TH.md`)

- ปุ่มหัวโมดูลอยู่ขวาบนของแถบแท็บ งานหลัก/ใช้บ่อยเป็นปุ่ม (ปุ่มสร้างหลักอยู่ท้าย) งานรองรวมด้วย `ModuleActions`/`ModuleActionMenu` (`src/components/ui/ModuleActions.tsx`)
- เมนูห้ามเขียน `absolute top-full` ในการ์ด · `PillSelect` เป็น combobox เขียนเอง (`role="combobox"`/`"option"`) ไม่ใช่ `<select>` สคริปต์ทดสอบต้องคลิกแล้วเลือก
- **เลือกข้อมูลจากฐานข้อมูลต้องพิมพ์ค้นได้:** ลูกค้า ผู้ขาย โครงการ พนักงาน สินค้า เอกสาร ผังบัญชี ใช้ `SmartSelect` เท่านั้น (`PillSelect` สำหรับตัวเลือกคงที่สั้น ๆ)
  - ค่าเป็นรหัสเอกสาร ใส่ `allowCustom={false}`: `onChange` ส่งเฉพาะรหัสที่เลือก หรือค่าว่างเมื่อลบ
  - `allowCustom` (พิมพ์ชื่อใหม่ได้) `onChange` ส่งทุกตัวอักษร หน้าจอต้องเก็บ "ข้อความค้น" แยกจาก "รหัสที่เลือก" ตั้งรหัสเมื่อพบในรายการเท่านั้น (ตัวอย่าง `sales/quotations`)
  - แสดงครั้งละ 100 ตัวเลือก ใส่รหัสหรือเลขผู้เสียภาษีใน `description` ให้ค้นเจอและแยกชื่อซ้ำ
- **ข้อความจากฐานข้อมูลห้ามล้นกรอบ** (กฎกลางใน `globals.css` + `npm run check:overflow`): บรรทัดเดียว `truncate` · กล่องในแถว `flex-1`/`min-w-0` · หลายบรรทัด (ที่อยู่ หมายเหตุ) `break-words` + `line-clamp-*` · ปุ่ม/ป้ายข้าง ๆ `shrink-0` · ช่องกรอกใช้ `PillInput` · รูปแบบที่ล้นใหม่ให้เพิ่มกรณีใน `scripts/check-overflow.cjs`
- ที่อยู่คู่ค้า: อ่านด้วย `customerAddressParts()` ประกอบด้วย `formatAddress()` (`src/lib/address.ts`) ห้ามแยก/`join` เอง · ช่องหลัก `addressNo` (`address_detail` เขียนให้ตรงกัน) และบันทึก `address` ข้อความรวมทุกครั้ง
- ขนาดจริงของ h-8/h-9/h-12 ตั้งที่ `--control-h-*` ใน `globals.css` · ห้าม textarea ดิบ ใช้ `PillTextarea` · ตัวอักษร 11/12/14px ไม่ใช้ตัวเอียง
- ช่องกรอก line-height ≥ 1.9 (Sarabun) กันวรรณยุกต์ซ้อนถูกตัด ตรวจจากค่าที่วัด ไม่ใช่ภาพหน้าจอ
- ตาราง: แถวบรรทัดเดียว ไม่มี scroll แนวนอน ใช้ได้ที่จอ 1280–2560 · ข้อความชิดซ้าย วันที่/สถานะชิดกลาง เงิน/จำนวนชิดขวา · ห้ามตัดรหัส เลขที่ วันที่ ใช้ `NexusTable`/`NexusTableCell`
- `GlassCard` ส่งต่อ `data-*` ได้ ใช้เป็นตัวชี้เลื่อนหน้าหรือทดสอบ

## 9. นโยบายที่ผู้ใช้ตัดสินแล้ว (ห้ามเปลี่ยนโดยไม่ถาม)

- **อนุมัติ:** คนเดียวอนุมัติหลายขั้นได้ ห้ามเพิ่ม separation-of-duties · ผู้สร้างอนุมัติงานตัวเองได้ (โครงการ ใบเสนอราคา) ยกเว้นการลงบัญชี (SUPERADMIN ยกเว้น)
- **ตำแหน่งและสิทธิ์** (`src/lib/permissions.ts` ตรวจด้วย permission ไม่ใช่ชื่อตำแหน่ง): หลายตำแหน่งได้สิทธิ์รวม · ACCOUNTANT อนุมัติ PR/PO ≤ 500,000 · EXECUTIVE อนุมัติไม่จำกัด แต่การเงินและวางบิลดูได้อย่างเดียว · ENGINEER อนุมัติใบเสนอราคา ≤ 1,000,000 (รวม VAT) ไม่มีสิทธิ์วางบิลหรือออก PO · SALES ไม่เห็นต้นทุนและ GP
- **โครงการ:** วางบิลตามงวด เงินประกันผลงานตั้ง % ต่อโครงการ · ส่งมอบงวดออกใบแจ้งหนี้ (ภาษีขายยังไม่ถึงกำหนด) รับเงินแล้วออกใบกำกับภาษี/ใบเสร็จ (ม.78/1)
- **ราคา POS ไม่รวม VAT** (บวกตอนชำระ)
- **PSG กับ KG แยกกันเด็ดขาด:** ไม่แชร์ข้อมูลหลัก คนช่วยหลายบริษัทใช้บัญชีแยกต่อบริษัท
- **ไม่มี Firebase Storage** (ต้องแผน Blaze): ไฟล์แนบเป็น data URL บีบอัดเก็บใน Firestore
- **ใบเสนอราคาโหมดรวม VAT ต่อชิ้น (`INCLUSIVE_AUTO`, ลูกค้าราชการบางราย):** บวก VAT ในราคาต่อหน่วย ปัดขึ้นเป็นบาทเต็มก่อนคูณจำนวน แล้วถอดก่อนภาษี/VAT ท้ายใบ ราคาก่อน VAT ต้องไม่น้อยกว่าเดิม · ราคาที่ระบบใส่เองผ่าน `withAutoPrice()` (`src/lib/vat-markup.ts`) ราคาที่พิมพ์เองถือว่ารวม VAT แล้ว
- **กำไรและ markup คิดจากราคาก่อน VAT เสมอ** (หน้าจอ แผง BOM เกณฑ์อนุมัติฝั่งเซิร์ฟเวอร์ แจ้งเตือนต้นทุน) ใช้ `exVat()`/`vatIncludedRate()` · แผง BOM แสดงยอดรวม VAT คู่กันให้เทียบท้ายบิล
- **ออกจากระบบอัตโนมัติ:** ค่าเริ่มต้น 30 นาที ผู้ใช้ปรับ/ปิดของตัวเองได้ต่อเครื่อง (15/30 นาที, 1/2/4/8 ชม., ปิด) ที่เมนูผู้ใช้ › ความปลอดภัย บริษัทไม่บังคับ · เก็บใน `localStorage` `nx_idle_minutes:{uid}` (`src/lib/session-guard.ts`) ไม่เขียนฐานข้อมูล · "ปิดทุกแท็บแล้วต้องล็อกอินใหม่" และยกเว้นเครื่อง POS เหมือนเดิม · เมนูผู้ใช้บนแถบหัวต้องใช้ `FloatingLayer` (แบบ `absolute` ใน `header` ถูกเนื้อหาวาดทับ)

## 10. ฐานข้อมูลจริงและโควตา (เพิ่มเติมจาก `AGENTS.md` ข้อ 10)

- dev ทดสอบ และระบบจริงใช้ `nexuserp-base` แผนฟรี: อ่าน 50,000 / เขียน 20,000 ต่อวัน
- หน้าที่ใช้ `useProducts` โหลดสินค้าทั้งหมด (2,254 × 2 ชั้น ≈ 4,500 อ่าน/ครั้ง ≈ 21 MB) เปิดได้ราว 11 ครั้งต่อวัน
- listener ใช้ร่วม: `useRealtimeCollection` + `src/lib/realtime-store.ts`/`realtime-shared.ts` (key = ผู้ใช้ + collection + บริษัท + เงื่อนไข) คงอยู่ 30 นาทีหลังออกจากหน้า คลิกเปลี่ยนหน้าไม่อ่านใหม่ แต่รีเฟรช/แท็บใหม่อ่านใหม่ทั้งชุด · ออกจากระบบล้างด้วย `resetRealtimeCollections`
- ห้าม `onSnapshot` ตรงกับ collection ใหญ่ ใช้ `useRealtimeCollection`/`useMasterRecords` (ยังเหลือใน inventory/page, inventory/[id], sales/page, procurement/page ควรทยอยย้าย)
- `/api/health` อ่าน 1 เอกสาร แคชใน `src/lib/health-cache.ts` (ตรง 10 วิ, `?cached=1` 5 นาที, ล้มเหลว 15 วิ) หน้าจอเรียกทุก 60 วิเฉพาะแท็บที่มองเห็น `ConnectionStatus` ใช้ค่าจาก `ConnectionContext`
- แต่ละการแก้ใช้ unit test, `tsc`, `check:static` · ทดสอบฐานจริง/เบราว์เซอร์ให้จดรวมไว้ทดสอบทีเดียวหลัง 15:00 · เขียนข้อมูลจำนวนมากทำต้นบ่าย แบ่งชุด
- ข้อมูลทดสอบ: ห้ามคืนตัวนับก่อนลบเอกสาร TEST (เลขชน) · ห้าม mock data ในหน้าจอ

## 11. หมายเหตุท้ายเอกสาร PDF (ผังลากวาง)

- กล่องในผังตัดข้อความเกินกรอบ ยกเว้นตารางรายการและหมายเหตุ: หมายเหตุที่เกินไปหน้าแนบท้าย (`src/lib/documents/notes-fit.ts`, เทสต์ `tests/unit/pdf-notes-overflow.test.ts`)
- ปุ่ม "เติมขอบเขตงานจาก BOM" ไม่แทนข้อยกเว้นเมื่อหมวดไม่มีข้อความมาตรฐาน (CCTV ไฟเบอร์)
- ยังไม่แก้: เทมเพลตมาตรฐาน (ไม่ใช่ผังลากวาง) วางหมายเหตุคู่ยอดรวมแบบห้ามแบ่งหน้า ถ้ายาวเกินหนึ่งหน้าอาจล้น
