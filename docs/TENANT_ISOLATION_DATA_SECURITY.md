# การแยกข้อมูลแต่ละบริษัทและความปลอดภัย (เลิกใช้แล้ว)

ไฟล์นี้ (V3.2, 2026-04) ไม่ใช่แหล่งอ้างอิงแล้ว ที่มาจริง: กฎ `firestore.rules` · เทสต์ `scripts/test-tenant-rules.js` (`npm run test:rules`) · กฎร่วม `AGENTS.md` ข้อ 2, 3, 13 · ข้อมูลหลักแชร์ในเครือ `docs/MODULE_NOTES_TH.md` ข้อ 1

**ห้ามคัดลอกตัวอย่าง rules จากฉบับเดิม** ฉบับเดิมมี `match /{collectionName}/{docId}` ที่ `allow read, write` ทุก collection ของบริษัท ซึ่ง allow หลาย match รวมกันแบบ OR จะลบล้าง `apiOnlyCollection` (ดู `AGENTS.md` ข้อ 2) และตรวจสิทธิ์จาก `token.role` ไม่ใช่ claim `superadmin` · ดูฉบับเดิมได้จากประวัติ git
