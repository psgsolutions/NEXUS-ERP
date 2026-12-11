---
description: อ่าน AGENTS.md ที่ root ก่อนเริ่มงานทุกครั้ง (กติการ่วมและการแบ่งบทบาท Gemini กับ Claude)
---

# อ่าน `AGENTS.md` ที่ root ก่อนเริ่มงาน

กติกาชุดหลักของ repo นี้อยู่ที่ `AGENTS.md` ที่ root (ไม่ใช่ `.agents/AGENTS.md`) ถ้าไฟล์ใดในโฟลเดอร์ `.agents/` ขัดกับ `AGENTS.md` ที่ root ให้ยึด `AGENTS.md` ที่ root

ในนั้นมี: กฎร่วมที่ห้ามละเมิด (หัวข้อ A), เจ้าของไฟล์แต่ละพื้นที่ของ Gemini และ Claude (หัวข้อ B), ไฟล์ที่ติดจองและ `node scripts/ai-busy.mjs` (หัวข้อ C), PR เล็กรวมเร็ว (หัวข้อ D) และการส่งต่องาน (หัวข้อ E) ส่วนแม่แบบ PR คอมเมนต์ตรวจ และวิธีทดสอบอยู่ใน `docs/AI_WORKFLOW_TH.md`
