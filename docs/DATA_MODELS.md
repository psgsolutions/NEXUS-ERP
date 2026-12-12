# โครงสร้างข้อมูล (Firestore)

ไฟล์ฉบับเดิม (2026-09) ล้าสมัยแล้ว (path `/products` ที่ root, ต้นทุน WAC, ชื่อฟิลด์แบบ snake_case) จึงเหลือแค่ตัวชี้ไปยังที่มาจริง ดูฉบับเดิมได้จากประวัติ git

- **ชนิดข้อมูล:** `src/types/` (`database.ts`, `erp.ts`, `inventory.ts`, `invoice.ts`, `schema.ts`)
- **ข้อมูลหลักแชร์ในเครือ:** กลางที่ `groups/{g}/{entity}/{id}` ของบริษัทที่ `companies/{c}/{entity}/{id}` ฟิลด์ไหนอยู่ฝั่งไหนกำหนดใน `MASTER_SCHEMAS` (`src/lib/master-data.ts`) · ดู `docs/MODULE_NOTES_TH.md` ข้อ 1
- **สต็อกและต้นทุน:** ล็อตที่ `companies/{c}/stock_lots` ต้นทุน FIFO เป็นค่าเริ่มต้น · ดู `docs/MODULE_NOTES_TH.md` ข้อ 2
- **บัญชี:** ผังบัญชีรูปแบบ `XXXX-XX` ใน `src/lib/chart-of-accounts.ts` · การลงบัญชี `src/lib/journal-posting.ts` · ข้อมูลบัญชีเขียนผ่าน API เท่านั้น (`AGENTS.md` ข้อ 2)
- **ใครอ่าน/เขียน collection ไหนได้:** `firestore.rules`
- **ตั้งค่าบริษัท:** `companies/{id}.settings` อ่านด้วย `resolveCompanySettings()` (`src/lib/company-settings.ts`)
