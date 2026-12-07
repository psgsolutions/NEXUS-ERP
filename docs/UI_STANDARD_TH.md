# มาตรฐาน UI แบบละเอียด

ย้ายมาจาก `AGENTS.md` หัวข้อ F เมื่อ 2026-12-07 เพื่อให้ไฟล์กติกาที่โหลดทุกรอบสั้นลง อ่านไฟล์นี้เมื่องานแตะหน้าจอ
ถ้าขัดกับ `AGENTS.md` กฎข้อ 9 ให้ยึดข้อ 9 (เช่น ความสูงปุ่มใช้ได้ h-8, h-9, h-12) · กฎกันจอกระพริบ (ห้าม `transform-gpu` คู่กับ `backdrop-blur`) อยู่ที่ `.agents/rules/anti-flicker-glassmorphism.md` · ตารางรายการสินค้าดู `docs/DOCUMENT_TABLE_STANDARD_TH.md` · ข้อความล้นกรอบดู `docs/MODULE_NOTES_TH.md` ข้อ 8

1. **ตรวจข้อมูลทุกช่องกรอก**: ชนิดข้อมูล ช่องบังคับ ความยาวสูงสุด รูปแบบอีเมล เลขผู้เสียภาษี 13 หลัก และแสดงข้อความผิดพลาดที่ชัด ก่อนบันทึกลง Firestore
2. **ป้ายข้อความภาษาไทยเท่านั้น**: ห้ามวงเล็บภาษาอังกฤษ เช่น ใช้ "ข้อมูลลูกค้า" ไม่ใช่ "ข้อมูลลูกค้า (Customer Info)" ใช้กับ `<Field>`, `<label>`, placeholder และหัวตาราง
3. **ช่องกรอกและปุ่มใช้คอมโพเนนต์กลาง** (`PillInput`, `SmartSelect`, `StepperInput`, `PillTabs`, `PillButton`) ทรงแคปซูล `rounded-full`
   - `SmartSelect`: พิมพ์และกรองในช่องเดียว ไม่มีปุ่ม "+ เพิ่ม" ในรายการ ค่าที่พิมพ์ใหม่บันทึกลงฐานข้อมูลเมื่อกดบันทึก
   - `StepperInput`: ปุ่มขึ้น/ลงเรียงแนวตั้ง (`ChevronUp` บน, `ChevronDown` ล่าง)
4. **ช่องอ่านอย่างเดียว** (เช่น รหัสสินค้าที่ระบบล็อก): ห้ามมีไอคอนหรือป้ายที่ดูเหมือนกดได้ ใช้ `pointer-events-none select-none cursor-default`
5. **ตัวอักษร**: เนื้อหา ค่าในตาราง และค่าในช่องกรอกใช้ 14px (`text-sm` / `text-[14px]` เท่าเมนูข้าง) น้ำหนัก `font-normal`/`font-medium` · ป้ายหัวช่องและหัวตาราง 12–13px `font-semibold`/`font-bold` สี `text-white/60` · ปุ่มและป้ายสถานะ `font-bold` 12–14px
6. **ปุ่มแบบโปร่ง (กระจก) เท่านั้น ห้ามปุ่มสีทึบ**: ใช้ `PillButton` `variant="glass" | "primary" | "confirm" | "save" | "warning" | "danger"` ห้ามเขียน `bg-nexus-teal text-black`, `bg-nexus-blue text-white`, `bg-blue-500` ที่ไม่มีค่าโปร่ง (`check:static` จับให้)
7. **การ์ด**: `bg-neutral-900/90 border border-white/15 rounded-3xl overflow-hidden shadow-2xl hover:border-white/25` · แถบสีขอบซ้าย `border-l-4` ไล่ตามลำดับการ์ด (teal, blue, purple-500, emerald-500) · หัวการ์ด `bg-white/[0.04] border-b border-white/10` พร้อมป้ายลำดับ `01`, `02` · ระยะห่างการ์ด `space-y-7`/`space-y-8`
8. **เมนูและดรอปดาวน์อยู่ชั้นหน้าสุดเสมอ**: เรนเดอร์ผ่าน portal ไปที่ `document.body` (`FloatingLayer`, `fixed z-[999999]`) คำนวณตำแหน่งจากต้นทางและอัปเดตเมื่อ scroll/resize ห้ามใช้ `absolute` ในกล่องที่มี `overflow-hidden`/`overflow-x-auto`
