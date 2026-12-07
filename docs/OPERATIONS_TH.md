# คู่มือดูแลระบบ NEXUS ERP (ทดสอบ · สำรองข้อมูล · ตั้งค่า)

สำหรับผู้ดูแลระบบและนักพัฒนา · ขั้นตอน deploy และลำดับ (แอปก่อน แล้ว indexes แล้ว rules) ดู [DEPLOY_GUIDE_TH.md](DEPLOY_GUIDE_TH.md) · ตรวจรับระบบดู [UAT_CHECKLIST_TH.md](UAT_CHECKLIST_TH.md)

## 1. การทดสอบ

| คำสั่ง | ทดสอบอะไร | ต้องมี |
|---|---|---|
| `npm run typecheck` / `lint` / `test` | ชนิดข้อมูล รูปแบบโค้ด ฟังก์ชันคำนวณ (ไม่แตะฐานข้อมูล) | – |
| `npm run test:rules` | กฎ Firestore บน emulator | Java 21 |
| `npm run test:e2e` | API กับฐานข้อมูลจริง | `npm run dev` + `.env.local` |
| `npm run check:data` | เอกสาร TEST ค้าง / ตัวนับเลขเอกสารเพี้ยน | `.env.local` |

**`test:e2e` ใช้ฐานข้อมูลจริงและโควตาร่วมกับระบบจริง ห้ามรันทั้งชุด** (เคยทำโควตาหมด) รันเฉพาะชุด `npm run test:e2e -- d2 p6` (ดูรายชื่อ `-- --list`)
- สร้างข้อมูลติด **TEST** แล้วลบเอง · เก็บและคืนตัวนับเลขเอกสารรอบทุกชุด ถ้ามีผู้ใช้ออกเอกสารระหว่างนั้นเลขจะถูกทับ: **รันนอกเวลาทำงาน** และดูผล `ตัวนับต่ำกว่าเลขจริง` ตอนจบ
- ลบ audit log ของผู้ใช้ทดสอบเมื่อจบ (สำรองที่ `tests/e2e/.out/`) · ไม่ยิงนอก localhost เว้นแต่ `E2E_ALLOW_REMOTE=1`
- ชุดอีเมล (`d5`, `p6e`): `MOCK_SMTP=1` และเปิด dev server ด้วย `SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_USER=x SMTP_PASS=x` (ไม่มีอีเมลออกจริง)

## 2. สำรองและกู้คืนข้อมูล

**สำรอง** (อ่านอย่างเดียว ทุก collection ยกเว้น `rate_limits`) ก่อน deploy กฎ/ย้ายข้อมูลทุกครั้ง
```
npm run backup:firestore                           # -> backups/firestore-<project>-<วันเวลา>.jsonl.gz
node scripts/backup-firestore.mjs --out=D:/Backup  # เก็บที่อื่น
```
ไฟล์มีข้อมูลทั้งระบบ (ลูกค้า พนักงาน เงินเดือน) เก็บในที่ปลอดภัย ห้าม commit (`backups/` อยู่ใน .gitignore)

**กู้คืน** (ค่าเริ่มต้นตรวจอย่างเดียว) ใช้ `--only` ให้แคบที่สุด เพราะเอกสารบัญชี/ภาษีย้อนหลังอาจไม่ตรงกับที่ออกหลังวันสำรอง
```
node scripts/restore-firestore.mjs <ไฟล์> --only=companies/COM-NEXUS-01/invoices   # dry-run: หาย/เหมือน/ต่าง
... --apply               # สร้างเฉพาะที่หาย
... --apply --overwrite   # เขียนทับที่ต่างด้วย
```

**สำรองอัตโนมัติแบบฟรี (ใช้อยู่ ตั้งเมื่อ 6 พ.ย. 2569)**
- Task Scheduler งาน **NEXUS-ERP Firestore Backup** ทุกวัน 12:30 น. (ปลุกจาก sleep · เครื่องปิดรันเมื่อเปิด · ล้มเหลวลองใหม่ 3 ครั้งทุก 10 นาที)
- `scripts/scheduled-backup.ps1` สำรองลง `D:\NEXUS-ERP\backups` คัดลอกไป `G:\My Drive\NEXUS-ERP-Backup` ลบไฟล์เก่ากว่า 14 วันทั้งสองที่
- ผลอยู่ที่ `backups/backup-log.txt` ควรดูสัปดาห์ละครั้ง · สั่งทันที `Start-ScheduledTask -TaskName "NEXUS-ERP Firestore Backup"`
- ตั้งใหม่/ย้ายเครื่อง: `powershell -ExecutionPolicy Bypass -File scripts\scheduled-backup.ps1 -Register` (ตัวเลือก `-At 17:30`, `-CopyTo "E:\Backup"`, `-KeepDays 30`)
- ข้อจำกัด: วันละครั้ง (หายได้สูงสุด 1 วัน) ไม่มีกู้ย้อนเวลา เครื่องต้องเปิด · ใช้โควตาอ่าน ~1,000 จาก 50,000 ต่อวัน

**ถ้าย้ายไปแพ็กเกจ Blaze** (ยังไม่ใช้ เพราะไม่ผูกบัตร) ค่าที่ตกลงไว้: สำรองรายวันเก็บ 14 วัน + PITR (ย้อนได้ 7 วัน) + กันลบฐานข้อมูล · ข้อมูลอยู่ `asia-southeast1`
```
gcloud firestore databases update --database="(default)" --enable-pitr --delete-protection
gcloud firestore backups schedules create --database="(default)" --recurrence=daily --retention=14d
# ซ้อมกู้ลงฐานใหม่ (ครั้งแรกและทุก 3 เดือน) แล้วลบทิ้ง
gcloud firestore databases restore --source-backup=<name จาก backups list> --destination-database=restore-test
gcloud firestore databases delete --database=restore-test
# กู้จาก PITR
gcloud firestore databases clone --source-database="projects/nexuserp-base/databases/(default)" --snapshot-time=<UTC> --destination-database=restore-pitr
```

## 3. Environment Variables ใน Vercel

| ชื่อ | ใช้ทำอะไร | จำเป็น |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_*` | Firebase ฝั่งเว็บ | ✅ |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | service account ฝั่ง server | ✅ |
| `CRON_SECRET` | ป้องกันงานประจำวัน | ✅ |
| `RATE_LIMIT_SALT` | ซ่อน IP ในตัวนับหน้าสาธารณะ | แนะนำ |
| `SMTP_USER`, `SMTP_PASS` (+ `SMTP_HOST`, `SMTP_PORT` ค่าเริ่มต้น smtp.gmail.com:465) | ส่งอีเมล (Gmail App Password) | ถ้าใช้อีเมล |
| `NEXT_PUBLIC_APP_URL` | โดเมนในลิงก์ที่ส่งลูกค้า (ไม่ตั้ง = โดเมนที่เปิดอยู่) | – |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | ผู้ช่วย AI | ถ้าใช้ AI |

## 4. งานประจำวัน (Vercel Cron 08:00 น.)

- `/api/cron/daily`: ใบเสนอราคาใกล้หมดอายุ ใบแจ้งหนี้ใกล้ครบ/เลยกำหนด (1/7/30 วัน) งวดงานที่ยังไม่เรียกเก็บ + อีเมลสรุปถึงผู้ดูแลการเงิน
- `/api/cron/warranty-ma-check`: บำรุงรักษา/รับประกัน
- แพ็กเกจ Hobby ได้ 2 cron งานใหม่ให้รวมใน `/api/cron/daily`

## 5. ย้ายข้อมูลจาก Excel (เริ่มใช้ระบบ)

- เมนู **ระบบงาน › นำเข้าข้อมูล Excel** (`/data-import`): ลูกค้า ผู้ขาย (สร้างผู้รับเหมารหัสเดียวกันให้) สินค้า/บริการพร้อมยอดยกมา · ดาวน์โหลดแม่แบบ กรอกชีต "ข้อมูล" · ระบบตรวจทุกแถวก่อนและตอนบันทึก แถวที่ไม่สำเร็จนำเข้าซ้ำได้ · สำรองก่อนนำเข้าไฟล์ใหญ่

**ยอดยกมาทางบัญชี** (สิทธิ์ finance:edit) ตามลำดับ:
1. นำเข้าลูกค้า ผู้ขาย สินค้า (สินค้า: เอาเครื่องหมาย **ลงบัญชียอดยกมาสินค้า** ออก ถ้ายอดอยู่ในงบทดลองแล้ว)
2. แท็บ **งบทดลองยกมา**: ยอดทุกบัญชี ณ วันก่อนเริ่มใช้ ต้องสมดุล → ได้ JV ร่าง อ้างอิง `OPENING-TB` แล้วอนุมัติที่สมุดรายวัน
3. แท็บ **ลูกหนี้/เจ้าหนี้คงค้าง**: รายใบที่ค้าง (จับคู่เลขผู้เสียภาษีก่อน แล้วชื่อ) · ไม่ลงบัญชีซ้ำ ไม่เข้ารายงานภาษี พิมพ์เป็นเอกสารของระบบไม่ได้ · รับ/จ่ายชำระต่อได้ปกติ (รับเงิน Cr ลูกหนี้ 1131-00 · จ่าย Dr เจ้าหนี้ 2111-00 เต็มจำนวน ไม่มีภาษีซื้อ · ใส่ "ยอดก่อน VAT" ให้หัก ณ ที่จ่ายถูก) · ลบที่นำเข้าผิดได้เฉพาะที่ยังไม่มีการรับ/จ่ายชำระ
4. ตาราง **กระทบยอดบัญชีคุมกับยอดรายตัว** (ลูกหนี้ 1131-00 / เจ้าหนี้ 2111-00 / สินค้า 1141-00) ผลต่างควรเป็น 0

## 6. ตัวช่วยผู้ใช้ใหม่

- ปุ่ม **?** มุมขวาบน = วิธีใช้หน้านั้น แก้ที่ `src/lib/help/guides.ts` (unit test ตรวจว่าทุกลิงก์ชี้หน้าที่มีจริง)
- popup ต้อนรับและรายการเริ่มต้นใช้งานตามตำแหน่ง: `src/lib/help/onboarding.ts` ความคืบหน้าเก็บที่ `users/{uid}.onboarding` ผ่าน `/api/onboarding`
- กล่อง "เมื่อกดบันทึก ระบบจะ…" และไอคอน ⓘ: `src/components/guide/Guidance.tsx`
- โหมดพื้นฐาน: เครื่องมือที่ใช้ไม่บ่อยอยู่หลัง "+ เครื่องมือขั้นสูง" ระบบจำค่าต่อผู้ใช้
