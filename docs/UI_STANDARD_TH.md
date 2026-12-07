# มาตรฐาน UI แบบละเอียด

เพิ่มเติมจาก `AGENTS.md` ข้อ 9 (ขัดกันให้ยึดข้อ 9) · กันจอกระพริบ: `.agents/rules/anti-flicker-glassmorphism.md` · ตารางรายการสินค้า: `docs/DOCUMENT_TABLE_STANDARD_TH.md` · ล้นกรอบ ตาราง ช่องเลือก: `docs/MODULE_NOTES_TH.md` ข้อ 8

1. **ตรวจข้อมูลทุกช่องกรอกก่อนบันทึก**: ชนิด ช่องบังคับ ความยาว อีเมล เลขผู้เสียภาษี 13 หลัก พร้อมข้อความผิดพลาดที่ชัด
2. **ป้ายภาษาไทยไม่มีวงเล็บอังกฤษ** ("ข้อมูลลูกค้า" ไม่ใช่ "ข้อมูลลูกค้า (Customer Info)") ทั้ง label, placeholder, หัวตาราง
3. **คอมโพเนนต์กลางทรงแคปซูล** `PillInput`, `SmartSelect`, `StepperInput`, `PillTabs`, `PillButton` · `SmartSelect` พิมพ์และกรองในช่องเดียว ไม่มีปุ่ม "+ เพิ่ม" ค่าใหม่บันทึกเมื่อกดบันทึก · `StepperInput` ปุ่มขึ้นบน/ลงล่างแนวตั้ง
4. **ช่องอ่านอย่างเดียว** ไม่มีไอคอนหรือป้ายที่ดูกดได้ ใช้ `pointer-events-none select-none cursor-default`
5. **ตัวอักษร**: เนื้อหา/ค่าในตาราง/ช่องกรอก 14px `font-normal`/`font-medium` · ป้ายหัวช่องและหัวตาราง 12–13px `font-semibold`/`font-bold` `text-white/60` · ปุ่มและป้ายสถานะ `font-bold` 12–14px
6. **ปุ่มโปร่งเท่านั้น**: `PillButton` `variant` glass/primary/confirm/save/warning/danger ห้ามสีทึบ (`bg-nexus-teal text-black`, `bg-blue-500` ฯลฯ) และห้ามเขียนสีทับ `variant`
7. **การ์ด**: `bg-neutral-900/90 border border-white/15 rounded-3xl shadow-2xl hover:border-white/25` · ขอบซ้าย `border-l-4` ไล่สี teal → blue → purple-500 → emerald-500 · หัวการ์ด `bg-white/[0.04] border-b border-white/10` ป้ายลำดับ `01`, `02` · ระยะ `space-y-7`/`space-y-8`
8. **เมนูอยู่ชั้นบนสุด**: portal ไป `document.body` (`FloatingLayer`, `fixed z-[999999]`) ตามตำแหน่งต้นทางเมื่อ scroll/resize ห้าม `absolute` ในกล่อง `overflow-hidden`/`overflow-x-auto`
