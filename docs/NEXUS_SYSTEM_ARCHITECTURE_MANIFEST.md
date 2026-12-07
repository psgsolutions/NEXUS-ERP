# สถาปัตยกรรมระบบ NEXUS ERP

ฉบับเดิม (V3.2, 2026-04 ถึง 2026-10) **ไม่ใช่แหล่งอ้างอิงแล้ว** หลายจุดขัดกับโค้ดและกฎปัจจุบัน: ผังบัญชี 6 หลัก (11500, 21100, 41100), ต้นทุน WAC, สินค้าอยู่ที่ `/products` ระดับบนสุด, ปุ่มมาตรฐาน `h-9` · ดูฉบับเดิมได้จากประวัติ git

ที่มาจริงของแต่ละเรื่อง:

| เรื่อง | ดูที่ |
|---|---|
| กฎร่วม เงิน ภาษี รหัสบัญชี สิทธิ์ SUPERADMIN | `AGENTS.md` หัวข้อ A |
| แยกข้อมูลแต่ละบริษัท และสิทธิ์อ่าน/เขียน | `firestore.rules` · ข้อมูลหลักแชร์ในเครือ `docs/MODULE_NOTES_TH.md` ข้อ 1 |
| สต็อก ล็อต ต้นทุน FIFO แบ่งบรรจุ | `src/lib/stock-service.ts` · `docs/MODULE_NOTES_TH.md` ข้อ 2–3 |
| BOM ราคากลาง ราคาผู้ขาย | `docs/MODULE_NOTES_TH.md` ข้อ 5–6 |
| การลงบัญชีและผังบัญชี | `src/lib/journal-posting.ts`, `src/lib/chart-of-accounts.ts` (รูปแบบ `XXXX-XX`) |
| เลขเอกสาร | `src/lib/sequence-engine.ts`, `src/lib/idService.ts` |
| ลบแบบ soft delete และ audit log | `AGENTS.md` ข้อ 13 |
| นโยบายที่ผู้ใช้ตัดสินแล้ว (อนุมัติ สิทธิ์ตำแหน่ง วางบิลโครงการ) | `docs/MODULE_NOTES_TH.md` ข้อ 9 |
| มาตรฐานหน้าจอ | `docs/UI_STANDARD_TH.md` |
| ชนิดข้อมูล | `src/types/` · `docs/DATA_MODELS.md` |
