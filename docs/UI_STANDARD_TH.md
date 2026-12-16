# มาตรฐาน UI แบบละเอียด

เพิ่มเติมจาก `AGENTS.md` ข้อ 9 (ขัดกันให้ยึดข้อ 9) · กันจอกระพริบ: `.agents/rules/anti-flicker-glassmorphism.md` · ตารางรายการสินค้า: `docs/DOCUMENT_TABLE_STANDARD_TH.md` · ล้นกรอบ ตาราง ช่องเลือก: `docs/MODULE_NOTES_TH.md` ข้อ 8

1. **ตรวจข้อมูลทุกช่องกรอกก่อนบันทึก**: ชนิด ช่องบังคับ ความยาว อีเมล เลขผู้เสียภาษี 13 หลัก พร้อมข้อความผิดพลาดที่ชัด
2. **ป้ายภาษาไทยไม่มีวงเล็บอังกฤษ** ("ข้อมูลลูกค้า" ไม่ใช่ "ข้อมูลลูกค้า (Customer Info)") ทั้ง label, placeholder, หัวตาราง
3. **คอมโพเนนต์กลางทรงแคปซูล** `PillInput`, `SmartSelect`, `StepperInput`, `PillTabs`, `PillButton` · `SmartSelect` พิมพ์และกรองในช่องเดียว ไม่มีปุ่ม "+ เพิ่ม" ค่าใหม่บันทึกเมื่อกดบันทึก · `StepperInput` ปุ่มขึ้นบน/ลงล่างแนวตั้ง
4. **ช่องอ่านอย่างเดียว** ไม่มีไอคอนหรือป้ายที่ดูกดได้ ใช้ `pointer-events-none select-none cursor-default`
5. **ตัวอักษร**: เนื้อหา/ค่าในตาราง/ช่องกรอก 14px `font-normal`/`font-medium` · ป้ายหัวช่องและหัวตาราง 12px `font-semibold`/`font-bold` `text-white/60` · ปุ่มและป้ายสถานะ `font-bold` 12–14px
6. **ปุ่มโปร่งเท่านั้น**: `PillButton` `variant` glass/primary/confirm/save/warning/danger ห้ามสีทึบ (`bg-nexus-teal text-black`, `bg-blue-500` ฯลฯ) และห้ามเขียนสีทับ `variant`
7. **การ์ดและฟอร์มกลาง** (`src/components/ui/FormPrimitives.tsx`, re-export ใน `Base.tsx` — ต้นแบบจากหน้าสร้างใบเสนอราคา):
   - ใช้ `FormCard`, `FormField`, `ReadonlyFieldValue`, `DocumentPageHeader` แทนการเขียน `<div>`/`<label>`/ฟังก์ชัน `Field` ซ้ำในแต่ละหน้า
   - `FormCard` เปิดโหมดไร้กรอบ (`nexus-clean-form`) เป็นค่าเริ่มต้น: `bg-neutral-900/90 border border-white/15 rounded-3xl p-4 shadow-2xl border-l-4` ไล่สี accent (`teal`/`blue`/`purple`/`emerald`/`amber`/`warning`/`rose`) · หัวการ์ด `text-base font-semibold text-white/85` มีเส้นคั่น `border-b border-white/10 pb-2` · การ์ดตารางรายการตั้ง `cleanForm={false}`
   - `FormField` แยกสายตาลาเบลกับข้อมูล: ลาเบล `11px font-medium text-white/50 pl-2.5` · ข้อมูลในการ์ด `15px font-semibold` สูง `32px` (มีค่าแล้วไร้กรอบ 3 ด้าน + เส้นใต้บาง, ช่องว่างกรอบแคปซูลจาง, ชี้/โฟกัสกรอบแคปซูลเต็ม) · แถบค้นหา/ตัวกรองหัวตารางและหน้า POS คงกรอบแคปซูลชัดไว้เหมือนเดิม
   - **แนวช่องกรอกในแถวเดียวกันต้องตรงระดับเดียวกันเสมอ**:
     - แถวที่มี `FormField` ใช้ `items-start` เสมอ ห้ามใช้ `items-end` (เพราะ hint/error ใต้ช่องจะดันช่องอื่นเยื้อง) และใช้ `grid` จำนวนคอลัมน์เดียวกันในการ์ดเดียวกัน แทน `flex-wrap + min-w` ที่ทำให้คอลัมน์แต่ละแถวไม่ตรงกัน
     - แถวหัวช่อง `FormField` สูงคงที่ `h-5` (`20px`) เท่ากันทั้งแบบมีและไม่มี `action`/`tip` · ป้ายเป็นบรรทัดเดียว ตัดด้วย `…` พร้อมชี้ดูข้อความเต็ม (`OverflowTip`) · แยกหน่วยท้ายป้าย เช่น `(บาท/ขด)` ด้วย prop `unit` หรืออัตโนมัติ ให้ชื่อช่องเป็นส่วนที่ตัด หน่วยไม่หาย
     - ใต้ช่องแสดงอย่างเดียว: มี `error` แสดง `error` แทน `hint` ด้วยขนาดและระยะเดียวกัน (`text-[11px] px-2.5 pt-1 leading-snug break-words`) อ่านชัดบนพื้นเข้มและไม่ทับช่องข้าง ๆ
     - ช่องกรอก ช่องเลือก ตัวปรับจำนวน ช่องอ่านอย่างเดียว และปุ่มในแถวเดียวกับช่องสูงเท่ากัน (`32px` ใน `FormCard`) · ปุ่มที่วางข้าง `FormField` ในแถวเดียวกันให้ครอบด้วย `data-field-action-align=""` และ `pt-[22px]` เพื่อให้ขอบบนตรงแนวช่อง (ไม่ใช่ตรงแนวหัวช่อง)
   - ปุ่มอิสระใช้ความสูงกลาง `--button-h-sm/md/lg` (`36/40/48px`), ปุ่มย่อยในแถว/ตาราง/หัวช่องใช้ `data-compact-controls=""` (`26/30px`)
8. **เมนูอยู่ชั้นบนสุด**: portal ไป `document.body` (`FloatingLayer`, `fixed z-[999999]`) ตามตำแหน่งต้นทางเมื่อ scroll/resize ห้าม `absolute` ในกล่อง `overflow-hidden`/`overflow-x-auto`
9. **ธีมหน้าจอ (3 โหมดหลัก + การปรับแต่งของผู้ใช้)**: โหมดหลัก 3 แบบ (`มืด (ปัจจุบัน)` / `ตามระบบ` / `สว่าง`) และส่วน "ปรับแต่งเพิ่มเติม" ต่อผู้ใช้ (โทนมืด 5 โทน, โทนสว่าง 5 โทน, สีเน้นสำเร็จรูปหรือเลือกสีเองปรับ contrast อัตโนมัติ) · ค่าเริ่มต้นคือธีมมืดปัจจุบัน (`:root` เดิมไม่เปลี่ยน) · โทนมืดอื่นใช้ `<html data-dark-tone="...">` และโหมดสว่างใช้ `<html data-theme="light" data-theme-variant="...">` ผ่านตัวแปรสี RGB ใน `src/app/globals.css`, `tailwind.config.ts` และ `src/lib/theme.ts` · เงา/พื้นเน้นใช้ `rgb(var(--nexus-teal-rgb) / ...)` และตัวอักษรบน `bg-nexus-teal` เต็มสีปรับสีดำ (โหมดมืด) / ขาว (โหมดสว่าง) อัตโนมัติ · สลับผ่าน `ThemeSwitcher` (`src/components/ui/ThemeSwitcher.tsx`) + `useThemePrefs()` (`src/hooks/useThemePrefs.ts`) จำในเครื่อง (`nexus_theme_prefs`) และในบัญชี (`users/{uid}.uiTheme` ผ่าน `/api/account/theme`) พร้อม `THEME_BOOT_SCRIPT` ใน `src/app/layout.tsx` ไม่กระพริบตอนโหลดใหม่

- **วรรณยุกต์ไทยไม่ถูกตัด:** กล่องที่ตัดข้อความใช้ `truncate` / `line-clamp-*` / `thai-clip` ห้ามใช้ `overflow-hidden` คู่กับ `leading-none|tight|snug` (ตรวจด้วย `npm run check:overflow`)
