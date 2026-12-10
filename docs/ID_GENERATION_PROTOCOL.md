# การออกรหัสและเลขเอกสาร

ฉบับเดิม (V8.5, 2026-04) เลิกใช้แล้ว รูปแบบในนั้น (`QUO-YY-XXXX`, `PUR-YY-XXXX`, `SKU-CAT-XXXXX`, `PRJ-YY-MNEMONIC-XXXX`) ไม่ตรงกับระบบปัจจุบัน ดูฉบับเดิมได้จากประวัติ git

- **ออกเลขที่ server เท่านั้น** ใน API ผ่าน `src/lib/sequence-server.ts` (`nexusSequenceServer`, `prepareSequence`) · ตัวนับแยกตามบริษัทและเพิ่มในทรานแซกชัน
- **รูปแบบตั้งได้ต่อบริษัท** ที่หน้าตั้งค่า ค่าเริ่มต้น `{PREFIX}-[YYMM]-[0000]` (เช่น `PO-2612-0001`) รองรับ `[YYYY]` `[YY]` `[BBBB]` `[BB]` (พ.ศ.) `[MM]` `[DD]` · ตัวแปลงรูปแบบ `resolveSequenceFormat()` ใน `src/lib/sequence-engine.ts` · prefix ที่มีดู `SequencePrefix` ในไฟล์เดียวกัน
- **รหัสข้อมูลหลัก** (CUS, SUP, SUB, PRD) ออกโดย `/api/master-data` ตอนสร้าง (`docs/MODULE_NOTES_TH.md` ข้อ 1)
- ออกรหัสแล้วห้ามเปลี่ยน · ข้อมูลทดสอบ: ห้ามคืนตัวนับก่อนลบเอกสาร TEST (`docs/MODULE_NOTES_TH.md` ข้อ 10)
