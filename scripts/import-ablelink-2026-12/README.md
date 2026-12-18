# นำเข้าสินค้า Able Link (เว็บ ablelink.co.th · ธ.ค. 2569)

ผู้ใช้สั่ง 2026-12-17: นำสินค้าทุกตัวในหมวด Network Cabling, Networking, Security, UPS & Power บนเว็บ Able Link (1,905 รายการ `ablelink-2026-12.json`) เข้าฐานข้อมูลบริษัท `COM-NEXUS-01`
ไฟล์ Excel และรายงานต้นทางอยู่ในไฟล์โปรเจกต์ `imports/AbleLink-2026-12-17/`

| เรื่อง | ทำอย่างไร |
|---|---|
| ราคาขาย | = ราคา "SI Price (excl. VAT)" บนเว็บ (ก่อน VAT) |
| ต้นทุน `costPrice` | = ราคาขาย −60% **ค่าประมาณ** บันทึก `costEstimate` ไว้ให้ค้นแล้วแทนด้วยราคาจริงจาก Able Link · `supplierConfig.latestCost` = 0 (ยังไม่เคยซื้อจริง) |
| ผู้ขาย | ผูก `supplierConfig` กับ "บริษัท เอเบิลลิ้งค์ (ประเทศไทย) จำกัด" (`SUP-2611-0028`) ในข้อมูลกลาง · `supplierSku` = รหัสบนเว็บ (เช่น FFB-450) · `mpn` = รุ่น |
| สายแลนแบบกล่อง 22 รายการ | สร้างเป็นหลายหน่วย: หน่วยหลัก กล่อง หน่วยย่อย ม. สต็อกแสดง "50 กล่อง 72 ม." · FUL-001/005/010 = 100 ม. ที่เหลือใช้ 305 ม. (เว็บไม่ระบุ ผู้ใช้ยืนยัน 2026-12-18) · ราคาในไฟล์เป็นต่อกล่อง (`units.ts`) |
| หน่วย "ม." / "เมตร" | บันทึกเป็น "ม." ทั้งระบบ (ผู้ใช้ตัดสิน 2026-12-18) |
| หน่วยในระบบไม่ตรงกับไฟล์ | ไม่เติมต้นทุนและราคา (คนละหน่วย) รายงานใน `abl-plan.txt` |
| ไม่มีราคา (Call) / รุ่นซ้ำในเว็บ / อาจซ้ำ | สถานะ ร่าง (394 ตัว) |
| พบในระบบแล้ว (ตรงรุ่น/รหัสผู้ขาย/SKU) | เติมเฉพาะช่องที่ว่าง ไม่ทับ ชื่อ หน่วย สถานะ ราคาที่ต่างกันรายงานใน `abl-plan.txt` |
| พบหลายตัว | ข้าม รายงานใน `abl-plan.txt` |
| R-FS-40-B/G | ข้าม น่าจะซ้ำกับ NW-FCM-FS40B (ของเดิมไม่ได้กรอกรุ่น) |

## วิธีรัน (หลัง 15:00 น. · ปิดแท็บ NEXUS ทุกแท็บ · dev server ที่ :3000 · เช็ก `/api/health` ก่อน)

```bash
npm run dev
ABL_STEP=snapshot npx vitest run --config scripts/import-ablelink-2026-12/vitest.config.mts ablelink   # อ่านสินค้า+ผู้ขาย ครั้งเดียว
ABL_STEP=plan     npx vitest run --config scripts/import-ablelink-2026-12/vitest.config.mts ablelink   # ไม่แตะฐานข้อมูล → abl-plan.txt
ABL_STEP=apply    npx vitest run --config scripts/import-ablelink-2026-12/vitest.config.mts ablelink   # เขียนจริง ครั้งละ ABL_MAX ตัว (ค่าเริ่มต้น 700) รันซ้ำได้
ABL_STEP=verify   npx vitest run --config scripts/import-ablelink-2026-12/vitest.config.mts ablelink
```

สร้างสินค้าใหม่ 1 ตัว ≈ 6–7 writes (ข้อมูลกลาง ข้อมูลบริษัท ประวัติ unique key audit) → 1,905 ตัว ≈ 12,000 writes จึงแบ่งรอบละ 700 ตัว (~5,000 writes) ไม่ให้โควตาฟรีรายวัน (20,000) หมดจนระบบจริงใช้ไม่ได้
รอบไหนเจอ `RESOURCE_EXHAUSTED` สคริปต์หยุดทันที รันต่อหลังโควตารีเซ็ต (~15:00 น.) ได้เลย ตัวที่ค้างจะลองใหม่เอง (id คงที่ `PROD-ABL-<รหัส>` จึงไม่ซ้ำ)
รันจากโฟลเดอร์ที่เป็น `main` ล่าสุด · `.env.local` อ่านจาก `D:/NEXUS-ERP` เปลี่ยนด้วย `NEXUS_ENV_DIR`

ค้นสินค้าที่ต้นทุนยังเป็นค่าประมาณ: `companies/COM-NEXUS-01/products` ที่มี `costEstimate` (ได้ราคาจริงแล้วให้แก้ต้นทุนและลบช่องนี้)
