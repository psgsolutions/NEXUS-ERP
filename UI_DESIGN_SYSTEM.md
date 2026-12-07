# NEXUS ERP: ระบบออกแบบหน้าจอ (Design System)

มาตรฐานหลักอยู่ที่ `AGENTS.md` ข้อ 9 และ `docs/UI_STANDARD_TH.md` ไฟล์นี้เก็บเฉพาะเรื่องที่ไม่มีที่อื่น · ฉบับเดิม (สแกนโค้ดเมื่อ 2026-09-24) คัดลอกโค้ดคอมโพเนนต์ทั้งก้อนซึ่งเปลี่ยนไปแล้ว (เช่น ความสูง `h-8`/`h-9` ตายตัวก่อนมี `--control-h-*`, ตัวอย่างบันทึกลูกค้าด้วย `addDoc` ตรงซึ่งขัดกับ `AGENTS.md` ข้อ 7) ดูได้จากประวัติ git · **อ่านโค้ดจริงใน `src/components/ui/` แทนการคัดลอกจากเอกสาร**

## สีและพื้นผิว (`tailwind.config.ts`, `globals.css`)

| token | ค่า | ใช้กับ |
|---|---|---|
| `surface-0` | `#0D0D0D` | พื้นหลังหน้า ตารางหลัก |
| `surface-1` | `#0F0F12` | การ์ดชั้นแรก แผงข้าง หัว modal |
| `surface-2` | `#14141A` | modal ชั้นบน drawer dropdown |
| `nexus-teal` | `#00FFD1` | สีเน้นหลัก สถานะ active |
| `nexus-blue` | `#0090FF` | สีเน้นรอง ปุ่ม confirm |
| `danger` / `warning` | `#FF3B30` / `#FFCC00` | ลบ-ยกเลิก / รอดำเนินการ |
| `emerald-500` | `#10B981` | บันทึกสำเร็จ (`variant="save"`) |

ห้ามเขียนสีพื้นมืดตรง ๆ (`bg-[#0D0D0D]` ฯลฯ) นอก `globals.css`/`tailwind.config.ts` ตรวจด้วย `npm run check:hex-tokens`

## เอฟเฟกต์และการเคลื่อนไหว

- transition `duration-200`/`300` · ปุ่มใช้ hover ที่มากับ `variant` ของ `PillButton` (มี `active:scale-95` ในตัว) ไม่เขียนเพิ่มเอง · การ์ด `hover:border-white/25`
- เปิด modal `animate-in fade-in zoom-in-95 slide-in-from-bottom-2 duration-300` · เปิด dropdown `animate-in fade-in slide-in-from-top-2 duration-200`
- ปุ่มกำลังบันทึก: `disabled` + วงหมุน `w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin` + "กำลังบันทึก..."
- **`.glow-accent` / `.glow-accent-hover`** (`globals.css`) ใช้ได้สองที่เท่านั้น: ป้ายสถานะโครงการ "กำลังดำเนินการ" และ `PillButton variant="primary"` ตอน hover · ห้ามใส่ทุกปุ่ม/ป้าย

## โครงหน้าและคอมโพเนนต์

- `NexusPageLayout` (`src/components/layout/`): หัวตรึงบน + เนื้อหาซ้าย 75% / แผงสรุปขวา 25% เลื่อนแยกกัน (จอแคบเรียงแนวตั้ง)
- `GlassCard accentColor` teal/blue/purple/emerald/amber/rose = แถบสีขอบซ้าย (ลำดับใช้ดู `docs/UI_STANDARD_TH.md` ข้อ 7)
- `DocumentStepper` แถบสถานะเอกสาร (อ่านอย่างเดียว) · `DocumentFlowStepper` ลิงก์เอกสารต่อเนื่อง ใบเสนอราคา → ใบสั่งขาย → ใบแจ้งหนี้ → ใบวางบิล
- `SmartSelect` กรองในหน่วยความจำแบบ contains จาก `label` และ `description` ไม่มี debounce (กติกาการใช้ดู `docs/MODULE_NOTES_TH.md` ข้อ 8)
