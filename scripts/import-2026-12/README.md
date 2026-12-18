# อัปเดตสินค้า InterLink (Price List 2569 คัดตามงาน · ธ.ค. 2569)

ผู้ใช้สั่งและอนุมัติเขียนฐานข้อมูลจริง 2026-12-17: นำรายการที่คัดแล้ว 677 รายการ (`interlink-2569-filtered.json`) ไปอัปเดตในบริษัท `COM-NEXUS-01`
สินค้าเกือบทั้งหมดนำเข้าแล้วเมื่อ 28–29 พ.ย. (ดู `scripts/import-2026-11/README.md`) รอบนี้จึง **เติมเฉพาะช่องที่ว่าง ไม่ทับของเดิม**

| ช่อง | ทำอะไร |
|---|---|
| ต้นทุน `costPrice` | = ราคา List −15% (ประมาณการ) เติมเฉพาะสินค้าที่ยังไม่มีต้นทุนเลย (ไม่มี costPrice, latestCost, quotedCost) และบันทึก `costEstimate` ไว้ เพื่อค้นหาแล้วแทนด้วยราคาจริงจาก InterLink ทีหลัง |
| ราคาขาย | = ราคา List เติมเฉพาะที่ยังเป็น 0 · ถ้าต่างจากไฟล์ ไม่แก้ แค่รายงาน |
| รุ่น ยี่ห้อ หมวด หมวดย่อย สเปก รหัสสินค้าของผู้ขาย | เติมเฉพาะที่ว่าง |
| ชื่อ หน่วย สถานะสินค้า | ไม่แก้ หน่วยที่ต่างจากไฟล์รายงานใน `upd-plan.txt` |
| ไม่พบในระบบ | สร้างใหม่ตามไฟล์ (ถ้าเกิน 50 ตัว สคริปต์หยุดให้ตรวจก่อน) |

## วิธีรัน (หลัง 15:00 น. · ปิดแท็บ NEXUS ทุกแท็บ · dev server ที่ :3000)

```bash
npm run dev
UPD_STEP=snapshot npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink   # อ่าน ~4,000 ครั้ง
UPD_STEP=plan     npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink   # ไม่แตะฐานข้อมูล → upd-plan.txt
UPD_STEP=apply    npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink   # เขียนจริง รันซ้ำได้ (ทำต่อจาก upd-done.json)
UPD_STEP=verify   npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink
```

โฟลเดอร์ repo อื่นที่ไม่ใช่ `D:/NEXUS-ERP` ตั้ง `NEXUS_ROOT` · เจอ `RESOURCE_EXHAUSTED` หยุดทันที แล้วรันต่อวันถัดไป

ค้นสินค้าที่ต้นทุนยังเป็นค่าประมาณ: `companies/COM-NEXUS-01/products` ที่มี `costEstimate` (ได้ราคาจริงแล้วให้แก้ต้นทุนและลบ `costEstimate`)

## ปรับราคา 296 รายการ (ผู้ใช้เลือก 2026-12-18 "แก้ทั้งต้นทุนและราคาขาย")

รอบ apply พบสินค้า 296 ตัวที่ยังเป็นค่าจากไฟล์รุ่นแรก (ต้นทุน = ราคา List เต็ม · ราคาขาย = List ×1.3 ปัดขึ้นหลักสิบ) ซึ่งขัดกับหลัก "List = ราคาขายหน้าร้าน · ต้นทุน = List −15%"
ขั้นนี้แก้เฉพาะตัวที่ตรงรูปแบบนั้นทั้งสองช่อง (ตัวอื่นไม่แตะ รายงานใน `reprice-plan.txt`) และเก็บค่าเดิมไว้ใน `costEstimate.replaced`

```bash
UPD_STEP=snapshot       npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink
UPD_STEP=reprice-plan   npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink
UPD_STEP=reprice-apply  npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink   # เกิน 320 ตัวหยุดให้ตรวจ
UPD_STEP=reprice-verify npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink
```
