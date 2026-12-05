# 🛡️ NEXUS ERP (Intelligence OS) — Master Project State Report (PROJECT_STATE.md)
> **เอกสารรายงานสถานะจริงของโปรเจกต์ (Codebase Audit & Discovery Report)**
> สแกนและอัปเดตล่าสุด: 23 กันยายน 2026 (NEXUS OS V3.2)

> **กฎร่วมสำหรับ AI ทุกตัว (pull ก่อนเริ่มงาน, เงินเป็นสตางค์, financialLedgers ผ่าน API, SUPERADMIN ด้วย claim, รหัสบัญชี XXXX-XX):** และการแบ่งบทบาท Gemini กับ Claude ดูที่ `AGENTS.md`

---

## 📁 1. โครงสร้างโฟลเดอร์ระดับบนสุด (Top-Level Folder Structure)

```
NEXUS-ERP/
├── src/                          # โค้ดหลักของแอปพลิเคชัน Next.js (App Router V15/16)
│   ├── app/                      # Next.js Route Handlers และ UI Pages
│   │   ├── (authenticated)/      # หน้าเพจที่ต้องผ่านการยืนยันตัวตน (มี Sidebar & Header)
│   │   │   ├── dashboard/        # ศูนย์ควบคุมหลัก Executive Command Center
│   │   │   ├── sales/            # โมดูลงานขาย (Quotations, Sales Orders, Customers)
│   │   │   ├── inventory/        # โมดูลคลังสินค้า (Products, Stock Ledgers, Serial Numbers)
│   │   │   ├── procurement/      # โมดูลการจัดซื้อ (Purchase Requests, POs, Suppliers)
│   │   │   ├── projects/         # โมดูลบริหารโครงการ IT (Projects, Milestones, KitEditor, Compliance)
│   │   │   ├── finance/          # โมดูลการเงินและบัญชี (GL, Chart of Accounts, Invoices)
│   │   │   ├── accounting/       # หน้ารายงานและปรับปรุงรายการบัญชี double-entry
│   │   │   ├── hr/               # โมดูลบริหารบุคคลและบันทึกเวลาช่าง (Attendance, Timesheets)
│   │   │   ├── ai/               # ศูนย์ควบคุม AI Hub (Genkit, OCR Receipts, PO Scanning)
│   │   │   ├── pos/              # หน้าจอขายหน้าร้าน Point of Sale
│   │   │   ├── mobile/           # Mobile Portal สำหรับช่างสนาม
│   │   │   ├── reports/          # รายงานสรุปเชิงผู้บริหาร
│   │   │   └── settings/         # ตั้งค่าองค์กร และ Tenant Isolation Config
│   │   ├── api/                  # Backend Next.js Route Handlers (REST endpoints)
│   │   │   ├── ai/               # AI Endpoints (/api/ai/vision, /api/ai/scan-po)
│   │   │   ├── documents/        # /api/documents (สรุปข้อมูลเอกสาร multi-tenant)
│   │   │   ├── health/           # System status endpoint
│   │   ├── login/                # หน้าเข้าสู่ระบบ
│   │   ├── register/             # หน้าลงทะเบียนบริษัทใหม่
│   │   ├── globals.css           # Global Design System Tokens, CSS Variables & Rules
│   │   └── layout.tsx            # Root Layout
│   ├── components/               # React Modular UI Components
│   │   ├── ui/                   # Reusable Capsule Design System (Base.tsx, SmartComponents.tsx)
│   │   ├── projects/             # Component เฉพาะ Project Hub (KitEditor, Gantt, Compliance)
│   │   ├── inventory/            # Component คลังสินค้า
│   │   ├── sales/                # Component งานขายและออกเอกสาร
│   │   ├── finance/              # Component บัญชีและการเงิน
│   │   ├── hr/                   # Component บุคลากรและเวลาช่าง
│   │   ├── ai/                   # Component AI Review & OCR Visualizer
│   │   └── common/               # Sidebar, Header, Navigation controls
│   ├── services/                 # Business Logic & Firestore Services (Core Engines)
│   ├── lib/                      # SDK Bridges (Firebase Client/Admin, Genkit AI, Utilities)
│   ├── types/                    # TypeScript Data Interfaces & Schemas (database.ts, inventory.ts)
│   ├── context/                  # React Context Providers (AuthContext, TenantContext)
│   ├── hooks/                    # Custom React Hooks (useAuth, useTenant, useFirestore)
│   └── utils/                    # Data binding helpers & Export engines
├── docs/                         # เอกสารสถาปัตยกรรมและแผนการพัฒนา (Master Implementation Plans)
├── public/                       # Static Assets & Web Fonts
└── scripts/                      # Helper Scripts & Automation Utilities
```

---

## 🗄️ 2. Schema จริงของระบบ (Actual Database Schema & Field Mapping)

> **ข้อสังเกตสำคัญ (Spec vs Reality):** ระบบใช้ **Firebase Firestore** แบบ Multi-Tenancy Scoped (ไม่ใช่ Prisma SQL แบบดั้งเดิมใน Spec) โดยทุก Collection อยู่ภายใต้มาตรฐาน `BaseDocument`

### Base Document Mixin Interface (`BaseDocument`)
```typescript
export interface BaseDocument {
  id: string;          // Primary Document Key
  companyId: string;   // Tenant ID (Multi-tenancy Scoped)
  createdAt: any;      // Firestore ServerTimestamp
  updatedAt: any;      // Firestore ServerTimestamp
  createdBy: string;   // Operator User UID
  updatedBy: string;   // Operator User UID
  isDeleted: boolean;  // Soft Delete Flag
}
```

### รายชื่อ Collections & Model Interfaces ที่มีอยู่จริง

| ชื่อ Collection จริง | TypeScript Interface | ฟิลด์หลักที่มีอยู่จริง | หมายเหตุการเทียบกับ Spec |
| :--- | :--- | :--- | :--- |
| `users` | `UserProfile` | `email`, `displayName`, `role` (`SUPERADMIN` \| `ADMIN` \| `ENGINEER` \| `SALES` \| `ACCOUNTANT` \| `HR` \| `PURCHASING`), `permissions`, `status`, `lastLogin` | ใช้ `role` uppercase ตรงตาม spec |
| `companies` | `CompanyConfig` | `name`, `taxId`, `address`, `phone`, `website`, `logoUrl`, `settings` (`currency`, `timezone`, `idFormats`, `focAccounts`) | เก็บค่าตั้งค่าเลขเอกสาร `idFormats` แยกตามประเภท |
| `customers` | `Customer` | `customerId`, `name`, `taxId`, `contactPerson`, `email`, `phone`, `address` (`billing`, `shipping`) | ใช้ `address` เป็น object แยก `billing` และ `shipping` |
| `quotations` | `Quotation` | `documentNo` *(spec ใช้ docNumber)*, `issueDate`, `dueDate`, `customerInfo` (`customerId`, `name`, `taxId`, `branch`, `address`), `isVatRegistered`, `vatType`, `items` (`itemCode`, `description`, `quantity`, `unitPrice`, `discount`, `totalAmount`, `isFOC`), `subTotal`, `totalDiscount`, `vatAmount`, `grandTotal`, `remarks`, `status`, `paymentTermDays`, `probability`, `expectedRevenue` | ฟิลด์รหัสเอกสารใช้ `documentNo` |
| `sales_orders` | `SalesOrder` | `documentNo`, `quotationId`, `projectId`, `customerInfo`, `items`, `subTotal`, `vatAmount`, `grandTotal`, `status` (`draft` \| `confirmed` \| `processing` \| `delivered` \| `cancelled`), `fulfillmentStatus` (`pending` \| `partial` \| `fulfilled`) | มี `fulfillmentStatus` สำหรับคุม stock reservation |
| `products` | `Product` | `sku`, `name`, `type` (`GOODS` \| `KIT` \| `SERVICE_LABOR`), `trackSerial`, `unit`, `costPrice`, `sellingPrice`, `incomeAccountId`, `expenseAccountId`, `wac`, `category`, `brand`, `stockQty` | รองรับ `incomeAccountId` / `expenseAccountId` สำหรับ Smart Accounting Link |
| `stock_ledgers` | `StockLedger` | `productId`, `warehouseId`, `onHand`, `reserved`, `refType` (`GR` \| `SO` \| `PROJECT` \| `ADJUSTMENT`), `refId`, `movementQty`, `movementCost` | คำนวณ `available` = `onHand - reserved` ตามกฎ 3-State Lock |
| `serial_numbers` | `SerialNumber` | `productId`, `serial`, `status` (`IN_STOCK` \| `RESERVED` \| `SOLD` \| `INSTALLED` \| `RMA`), `warrantyExpireAt`, `installedProjectId` | ใช้ `warrantyExpireAt` สำหรับ Smart Warranty Trigger |
| `projects` | `Project` | `projectCode`, `projectName`, `customerId`, `complianceType` (`GOVERNMENT` \| `PRIVATE_COMMERCIAL`), `status` (`PLANNING` \| `IN_PROGRESS` \| `ON_HOLD` \| `COMPLETED` \| `CLOSED`), `budget` (`plannedMaterialCost`, `plannedLaborCost`, `plannedSubcontractCost`, `actualMaterialCost`, `actualLaborCost`, `actualSubcontractCost`), `milestones` | มี sub-objects คุมงบ `planned` vs `actual` สำหรับ Profit Rainbow |
| `purchase_orders` | `PurchaseOrder` | `documentNo`, `supplierId`, `supplierName`, `items` (`productId`, `qtyOrdered`, `qtyReceived`, `unitCost`), `status` (`DRAFT` \| `SENT` \| `PARTIAL_RECEIVED` \| `RECEIVED` \| `CLOSED`), `totalAmount` | ใช้ `documentNo` ตัวล็อค `PO-YYMM-XXXX` |
| `goods_receipts` | `GoodsReceipt` | `documentNo`, `purchaseOrderId`, `receivedAt`, `items`, `receivedBy` | บันทึกของเข้าเพื่อ trigger การคำนวณ WAC ใหม่ |
| `journal_entries` | `JournalEntry` | `docNumber`, `refType`, `refId`, `entryDate`, `lines` (`accountId`, `debit`, `credit`), `isImmutable` | บันทึกลงสมุดรายวันทั่วไปแบบ Double-Entry (Debitต้องเท่ากับCredit) |
| `audit_logs` | `AuditLog` | `action` (`CREATE` \| `UPDATE` \| `DELETE` \| `LOGIN` \| `EXPORT`), `module`, `targetId`, `reason`, `changes` (`before`, `after`), `metadata` | สร้างแบบ Immutable Append-only |

---

## 🌐 3. รายชื่อ API Routes ที่มีอยู่จริง (Actual Active API Endpoints)

| HTTP Method | API Path | ไฟล์ที่อยู่ | หน้าที่ / การทำงาน |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/documents` | `src/app/api/documents/route.ts` | สรุปข้อมูลเอกสารในคลัง Multi-tenant ของบริษัทปัจจุบัน |
| `POST` | `/api/projects/create` | `src/app/api/projects/create/route.ts` | บันทึกสร้างโครงการใหม่แบบ Server-Side Atomic Dual-Write (Subcollection + Root Index) ผ่าน Firebase Admin SDK พร้อม RBAC Check (`projects:edit`) และ Audit Log |
| `POST` | `/api/stock/reserve` | `src/app/api/stock/reserve/route.ts` | บริหารสต็อกและตัดยอดแบบ Server-Side Transaction |
| `POST` | `/api/projects/wip-expense` | `src/app/api/projects/wip-expense/route.ts` | บันทึกต้นทุนงานระหว่างก่อสร้าง (WIP Asset) เข้าโครงการและสมุดรายวันทั่วไป |
| `POST` | `/api/ai/vision` | `src/app/api/ai/vision/route.ts` | ดึงข้อมูลยอดเงิน Vendor และหมวดหมู่จากใบเสร็จรับเงินด้วย Gemini 2.5 Flash OCR |
| `POST` | `/api/ai/scan-po` | `src/app/api/ai/scan-po/route.ts` | สแกนเอกสาร PO ของลูกค้าและแปลงเป็นรายการสินค้าอัตโนมัติ |

---

## 🛠️ 4. Service / Utility Functions ที่ reusable ในระบบ

### 1. Document Numbering Service (`src/lib/idService.ts` & `src/lib/sequence-engine.ts`)
* `generateDocNumber(companyId: string, docType: 'QU' | 'SO' | 'PO' | 'PRJ' | 'INV')`: สร้างรหัสเอกสารรันอัตโนมัติตามแพตเทิร์นองค์กร ป้องกันเลขชนแบบ Atomic Transaction

### 2. Audit Logging Service (`src/services/audit.service.ts` & `src/lib/audit-logger.ts`)
* `auditService.logCreate(userId, companyId, module, targetId, data)`: บันทึกประวัติการสร้าง
* `auditService.logUpdate(userId, companyId, module, targetId, before, after)`: บันทึกประวัติการแก้ไขและเก็บ Diff
* `auditService.logDelete(userId, companyId, module, targetId, reason)`: บันทึกการลบแบบ Soft Delete

### 3. Inventory & WAC Engine (`src/services/inventoryService.ts` & `src/lib/stock-service.ts`)
* `reserveStock(productId, qty, refId)`: ล็อคสต็อกสินค้าแบบ 3-State Lock (`available = onHand - reserved`)
* `calculateWAC(oldOnHand, oldWAC, receivedQty, receivedCost)`: คำนวณราคาทุนเฉลี่ยถ่วงน้ำหนักใหม่เมื่อมี Goods Receipt
* `checkStockAvailability(productId, qty)`: ตรวจสอบจำนวนสต็อกพร้อมขาย

### 4. Double-Entry GL Engine (`src/services/accountingEngine.ts` & `src/lib/auto-journal-service.ts`)
* `postJournalEntry(entry)`: ตรวจสอบดุลบัญชี (Debit === Credit) ก่อนบันทึกลงสมุดรายวันทั่วไป
* `createReversalEntry(journalEntryId, reason)`: กลับรายการบัญชีแทนการแก้ไขเอกสารเด็ดขาด (Immutable Ledger)

### 5. Tax & Document Conversion Engine (`src/services/taxEngine.ts` & `src/services/documentFlow.service.ts`)
* `taxEngine.calculateTax(amount, taxMode)`: คำนวณ Subtotal, VAT (7%) และ GrandTotal
* `documentFlowService.convertQuotationToSalesOrder(quotationId)`: แปลงใบเสนอราคาเป็น Sales Order พร้อมสั่งจองสต็อก
* `projectCostingService.calculateProfitRainbow(projectId)`: คำนวณ GP% และเปรียบเทียบ Planned vs Actual Cost

### 6. Authentication & Security Engine (`src/lib/permissions.ts`)
* `hasPermission(userRole, requiredPermission)`: ตรวจสอบสิทธิ์การเข้าถึงข้อมูลตาม RBAC

---

## 🎨 5. UI Components ที่ reuse ได้ (Reusable UI Controls)

> ทุก Control อยู่ภายใต้คลาส **Standard Height Capsule System (`h-8` / `h-9` rounded-full)** และ **Glassmorphism Theme**

### จาก `src/components/ui/Base.tsx`
* `PillButton`: ปุ่มกดแบบโปร่งใส (`variant`: `"glass"` \| `"primary"` \| `"save"` \| `"confirm"` \| `"warning"` \| `"danger"`)
* `PillInput`: ช่องกรอกข้อมูลแคปซูล ความสูง `h-8` ตัวอักษร `14px`
* `PillSelect`: Dropdown Selector สไตล์แคปซูลโปร่งใส
* `PillTabs`: แถบสลับแท็บเมนูทรงแคปซูล
* `PillCheckbox`: ช่องติ๊กเลือกสไตล์เนออน
* `GlassCard`: การ์ดแสดงข้อมูลแบบกระจกพร้อมขอบ Glow (`bg-neutral-900/90 border border-white/15 rounded-3xl`)
* `DocumentStatusBadge`: ป้ายแสดงสถานะเอกสารภาษาไทย (ร่าง, รออนุมัติ, ผ่านการอนุมัติ, บันทึกบัญชีแล้ว ฯลฯ)
* `NexusTable` / `StrategicTable`: ตารางข้อมูลความหนาแน่นสูง ตัวเลขใช้ `font-mono` ชิดขวา
* `MasterMetricCard`: การ์ดสรุปตัวเลข KPI ประจำหน้าจอ
* `Modal` / `SlideOver`: หน้าต่างป๊อบอัพและพาเนลสไลด์จากด้านข้าง
* `Toast`: ป้ายแจ้งเตือนผลการทำงาน (Success, Error, Warning)

### จาก `src/components/ui/SmartComponents.tsx`
* `SmartSelect`: Dropdown ค้นหาและกรอกข้อมูลในช่องเดียว (typing & filter ไร้ปุ่ม "+ เพิ่ม" ซ้ำซ้อน)
* `StepperInput`: ปุ่มปรับเพิ่ม-ลดตัวเลขทรงตั้ง (ChevronUp / ChevronDown)
* `NumberInput`: ช่องกรอกตัวเลขแบบฟอร์แมตทศนิยมและคอมม่าอัตโนมัติ
* `SmartTable`: ตารางข้อมูลพร้อมระบบกรองและจัดเรียงคอลัมน์ dynamic

---

## 🎨 6. Design Tokens & Theme Variables

### Colors (`tailwind.config.ts` & `src/app/globals.css`)
* Base Background: `--background: #0D0D0D` (Dark Void Surface)
* Primary Accent: `--nexus-teal: #00FFD1` / `text-nexus-teal`
* Secondary Accent: `--nexus-blue: #0090FF` / `text-nexus-blue`
* Danger/Alert: `--danger: #FF3B30`
* Warning: `--warning: #FFCC00`
* Success/Save: `emerald-500` / `#10B981`

### Fonts & Typography Rules (`globals.css` - Mandatory)
* Main Body & UI Text: `font-sarabun` / `14px` (`text-[14px]` เท่ากับ Sidebar Menu)
* Header Labels: `12px - 13px` `font-bold` / `font-semibold` `text-white/60`
* Monospace Numbers: `font-mono` (ใช้สำหรับรหัสเอกสาร, SKU, ราคา, ยอดเงิน, Serial Numbers)
* **Italic Usage Rule:** ปิดการใช้งานตัวเอียง 100% (`font-style: normal !important;`)

### Radius & Border Rules
* Controls: `rounded-full` (Capsule shape)
* Modular Cards: `rounded-3xl` (`border border-white/15`) พร้อมขอบเน้นขอบซ้าย `border-l-4` ตามหมวดหมู่

---

## 🔐 7. Environment Variables ที่ใช้จริงในโปรเจกต์

| ชื่อ Environment Variable | สถานที่ใช้งาน | วัตถุประสงค์ / ความสำคัญ |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | `src/lib/firebase-client.ts` | กำหนด Project ID สำหรับ Firebase Client SDK |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | `src/lib/firebase-client.ts` | API Key สำหรับการสื่อสารกับ Firebase Services |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | `src/lib/firebase-client.ts` | Domain ยืนยันตัวตนผ่าน Firebase Auth |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | `src/lib/firebase-client.ts` | Storage Bucket สำหรับอัปโหลดรูปภาพใบเสร็จ |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | `src/lib/firebase-client.ts` | Messaging Sender ID สำหรับระบบแจ้งเตือน Push Notification |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | `src/lib/firebase-client.ts` | App Identification ID ของ Web App |
| `FIREBASE_CLIENT_EMAIL` | `src/lib/firebase-admin.ts` | Service Account Email สำหรับ Firebase Admin SDK |
| `FIREBASE_PRIVATE_KEY` | `src/lib/firebase-admin.ts` | Service Account Private Key สำหรับสิทธิ์ความปลอดภัย Server-side |
| `GEMINI_API_KEY` | `src/lib/genkit.ts` | API Key เชื่อมต่อ Gemini 2.5 Flash เพื่อประมวลผล OCR & Scanning |

---

## 📊 8. ตารางสรุปสถานะการเทียบ Roadmap 6 เฟส (Roadmap Progress Audit)

```
[Phase 0: Foundation]    --> 🟩 100% Complete (Multi-tenancy, RBAC, idService, Audit Logger, Firestore Rules)
[Phase 1: Inventory]     --> 🟩  95% Complete (Products, StockLedger, Real-time WAC Engine, Serials, Supplier Matrix PO Integration Done)
[Phase 2: Commerce]      --> 🟩  95% Complete (Customers, Quotation, SO, vatType Carry-over, One-Click Tax Invoice & Billing Note Automation Done)
[Phase 3: Project Hub]   --> 🟩  85% Complete (Project Budget, Profit Rainbow, WIP Asset Site Expense Posting from Mobile Technician Portal Done)
[Phase 4: Accounting]    --> 🟩  85% Complete (Double-Entry Engine, COA, Post-Journal API, Tax Filing ภ.พ.30/ภ.ง.ด.3/ภ.ง.ด.53 Export Engine Done)
[Phase 5: AI Hub]        --> 🟩  85% Complete (Real-time Gemini 1.5 Flash Vision API, Scan-PO API, Warranty MA Proposal Auto-Cron Engine Done)
```

### รายละเอียดข้อสรุปงานที่เสร็จสมบูรณ์และสิ่งที่ได้รับการปรับปรุงล่าสุด:
1. **Phase 1 Inventory & Procurement (95%):** 
   - ระบบคำนวณราคาทุนถัวเฉลี่ยถ่วงน้ำหนัก (WAC) แบบ Real-time ทันทีที่มี Goods Receipt (GR) แบบ Atomic Transaction
   - ระบบดึงประวัติราคาเปรียบเทียบผู้จำหน่ายย้อนหลัง (Supplier Matrix) 2-3 รายล่าสุดเข้าสู่ฟอร์มสร้าง Purchase Order แบบ One-Click
2. **Phase 2 Commerce & CRM (95%):** 
   - ระบบบันทึกและส่งต่อ `vatType` (Quotation -> SalesOrder -> TaxInvoice)
   - ปุ่มกด "ออกใบกำกับภาษี" แบบ One-Click (`variant="save"`) สร้างเอกสาร Tax Invoice (`INV-YY-XXXX`) และ Billing Note (`BN-YY-XXXX`) พร้อมกันใน Atomic Transaction
3. **Phase 3 Project Hub (85%):** 
   - บันทึกต้นทุนงานระหว่างก่อสร้าง (WIP Asset - บัญชี 114100) จาก Mobile Technician Portal เข้าสู่ระบบบัญชี GL พร้อม Sync ค่า `Project.actualCost` และ `wipValue` อัตโนมัติ
4. **Phase 4 Finance & Accounting (85%):** 
   - ระบบบันทึกสมุดรายวันทั่วไปผ่าน Server Endpoint (`POST /api/accounting/post-journal`) พร้อมตรวจสอบความเท่ากันของ Debit-Credit และ Period Lock
   - ระบบ Export รายงานภาษีกรมสรรพากร 3 รูปแบบ (ภ.พ.30, ภ.ง.ด.3, ภ.ง.ด.53) เป็น CSV (UTF-8 BOM) พร้อมระบบ Lock เตือนยื่นซ้ำ
5. **Phase 5 AI Hub (85%):** 
   - ปรับแต่ง `POST /api/ai/vision` และ `POST /api/ai/scan-po` เป็น Real-time Gemini 1.5 Flash Vision API ปราศจาก mock delay พร้อมระบบจัดการข้อผิดพลาดและ Flag สถานะ `NEEDS_REVIEW`
   - ระบบ Cron Job ประจำวัน (`/api/cron/warranty-ma-check`) ตรวจสอบอุปกรณ์ใกล้หมดประกันภายใน 30 วัน และร่างข้อเสนอสัญญา MA อัตโนมัติ พร้อมระบบป้องกันการสร้างเอกสารซ้ำ


## 🧭 9. งานค้างล่าสุด (อัปเดต 2026-11-30 · แก้หัวข้อนี้ทุกครั้งที่ทำงานเสร็จหรือมีงานค้างใหม่)

รายละเอียดโมดูลและนโยบายที่ผู้ใช้ตัดสินแล้วอยู่ใน `docs/MODULE_NOTES_TH.md`

**ข้อมูลในเอกสารนี้ที่ล้าสมัยแล้ว:**
- ต้นทุนสินค้าใช้ล็อตและ FIFO เป็นค่าเริ่มต้นแล้ว (ไม่ใช่ WAC แบบ real-time อย่างที่หัวข้อ 4 และ 8 เขียน) ส่วน WAC ยังเลือกได้ในตั้งค่าบริษัท
- รหัสบัญชีเปลี่ยนเป็นรูปแบบ `XXXX-XX` แล้ว (เช่น 114100 → ดู `docs/ACCOUNT_CODE_MIGRATION_TH.md`)

### งานค้าง

| เรื่อง | สถานะ | ทำต่ออย่างไร |
|---|---|---|
| ตารางขยายรายการอุปกรณ์ในงานบริการ (เพิ่ม ลบ ปรับจำนวน) | รวมเข้า main และ deploy แล้ว 2026-11-30 (PR #5) | ดู `docs/MODULE_NOTES_TH.md` หัวข้อ 5 · ยังไม่ได้ทดสอบบนหน้าจริง |
| นำเข้าชุดข้อมูล InterLink / ราคากลาง / ราคาผู้ขาย (โฟลเดอร์ `file/`) | **เสร็จแล้ว 2026-11-29** ตรวจยอดครบ · ลบสินค้ากลางซ้ำ `PW-GEN-PB` แล้ว | `scripts/import-2026-11/README.md` |
| สินค้า 33 รหัสที่สร้างจากไฟล์ราคา (สถานะร่าง) | แก้หมวดแล้ว 2026-11-29 | ผู้ใช้ตรวจชื่อและสเปก แล้วเปลี่ยนเป็นใช้งาน |
| ตั้งเวลาออกจากระบบอัตโนมัติรายผู้ใช้ (เมนูผู้ใช้ › ความปลอดภัย) | รวมเข้า main แล้ว (PR #14) · เมนูผู้ใช้ที่ถูกบังแก้แล้ว (PR #18) ผู้ใช้ยืนยันว่าขึ้น 2026-12-05 | ต้องให้ Gemini ตรวจหน้าจอ modal (หัว modal ยังมีข้อความอังกฤษจากคอมโพเนนต์ `Modal`) |
| ช่องเลือกลูกค้าและรายการข้อมูลพิมพ์ค้นไม่ได้ | แก้ใน branch `claude/searchable-dropdowns` 2026-12-05 · ทดสอบคอมโพเนนต์ในเบราว์เซอร์ผ่าน (ไม่ต่อฐานข้อมูล) | รวม PR แล้ว deploy · ยังไม่ได้ทดสอบหน้าจริง (โควตาหมด) · ต้องให้ Gemini ตรวจหน้าจอ · กฎอยู่ใน MODULE_NOTES |
| ใบเสนอราคา: สลับรูปแบบภาษีแล้วราคาเพี้ยน (100 บาทเป็น 108) | แก้ใน branch `claude/quotation-vat-toggle` 2026-12-05 (`src/lib/vat-markup.ts` + เทสต์ · ใช้อัตรา VAT ของบริษัท) | รวม PR แล้ว deploy · รอผู้ใช้ตัดสิน: โหมด "บวกเพิ่ม" ไม่แปลงส่วนลดแบบจำนวนเงิน และเลือกต่อจาก "รวม VAT ปกติ" จะบวก VAT ซ้ำ |
| ที่อยู่ลูกค้าไม่ตรงกันระหว่างทะเบียนกับใบเสนอราคา (ล้นช่อง) | แก้ใน branch `claude/customer-address` 2026-12-05 (ซ้อนบน `claude/quotation-vat-toggle` · `src/lib/address.ts` + เทสต์) · ยังไม่ได้เปิดหน้าจอจริง |
| โควตาฐานข้อมูลหมดเร็ว (สินค้า 2,254 รายการ ทำให้เปิดหน้าหนึ่งครั้งอ่าน ≈ 4,500 เอกสาร) | รวมและ deploy แล้ว (PR #13): listener ใช้ร่วมกัน + เช็กสถานะแบบแคช | ดูกราฟ Usage ของ Firestore เทียบก่อนแก้ · ถ้ายังหมดเร็วให้ย้าย `onSnapshot` ตรงใน inventory/sales/procurement มาใช้ hook กลาง (ดู MODULE_NOTES หัวข้อ 10) |
| สูตรงานบริการ BOM หมวดไฟเบอร์ 3 รูปแบบ (ปลอกหุ้มจุดต่อเป็นหน่วยเก่า) | **เสร็จ 2026-12-04** สร้างใหม่แล้ว (ODF2/FTB 2 แพ็ค, JOINT 1 แพ็ค) ตรวจซ้ำไม่มีส่วนต่าง | — |
| สูตร BOM โซลาร์รุ่นใหม่ (แผง 630W, PLP, Optimizer, RSD) | รอไฟล์ Excel แม่แบบรุ่นใหม่จากผู้ใช้ | ไฟล์สูตรแบบแบน (`file/NEXUS-สูตรBOM-SOW-…`) มีเงื่อนไข GEN/MP/PB/O:/P: ที่ยังไม่ชัด |
| เทียบชื่อผู้ขายใน Stock PSG (A8) | รอไฟล์ครบจากผู้ใช้ | — |
| บัญชีรายได้ตามชนิดรายการในใบกำกับภาษี (สินค้า 4111-00 / งานบริการและค่าแรง 4112-00) | เปิด PR 2026-12-02 (งานข้อ 1 จากรายการงานที่เพิ่มได้) | ยังไม่ได้แก้ใบเพิ่มหนี้ (`sales/cndn` ลง 4111-00 ทั้งหมด) และ POS (`posBatch.service.ts`) เพราะใบเพิ่มหนี้อยู่ใน PR #4 · ทำต่อหลัง PR #4 รวมแล้ว |
| ทะเบียนภาษีถูกหัก ณ ที่จ่าย (ติดตามหนังสือ 50 ทวิ จากลูกค้า) | API `/api/finance/wht-received` เปิด PR #9 2026-12-02 | ต้องให้ Gemini ทำหน้าจอทะเบียน (รายการ/สรุปรายลูกค้า/ปุ่มบันทึกเลขหนังสือ) |
| ใบรับเงินมัดจำ/ใบกำกับภาษี + หักมัดจำในใบกำกับภาษี | API `/api/sales/deposits` (รับ/ยกเลิก) และ `/api/sales/tax-invoice` หักมัดจำเอง, 2026-12-02 | เก็บใน `receipts` (`docKind: "deposit"`, เล่ม RE) ไม่ต้องแก้ rules · ต้องให้ Gemini ทำปุ่มรับมัดจำในใบสั่งขาย หน้ารายการ และแบบพิมพ์ · ยกเลิกผ่าน `/api/finance/document-cancel` ไม่ได้ (ไม่มี lines) ต้องใช้ action `cancel` · ใบกำกับภาษีที่หักมัดจำแล้วยังไม่มีทางยกเลิกคืนมัดจำ (ถ้าต้องยกเลิกใบกำกับให้ทำใบลดหนี้) |
| การ์ดแดชบอร์ดผู้บริหาร: ปฏิทินกระแสเงินสด, ภาษีที่ต้องยื่น, ยอดขายสูงสุด | API เพิ่มใน `/api/reports/executive` (ส่ง `include: ["cashCalendar","taxDue","topSales"]`), 2026-12-02 | ต้องให้ Gemini ทำการ์ดบนหน้าแดชบอร์ดผู้บริหาร · กำหนดยื่นภาษีเป็นของไทย (`TAX_DUE_DAY` ใน `src/lib/dashboard-cards.ts`) ไม่คิดวันขยายที่สรรพากรประกาศเป็นครั้งคราว |
| เงินสดย่อยแบบกำหนดวงเงิน (ตั้งวงเงิน / ใบสำคัญจ่าย PCV / เบิกชดเชย / ปรับวงเงิน / ปิด) | API `/api/finance/petty-cash`, บัญชีใหม่ 1111-01 เงินสดย่อย, 2026-12-02 | ผู้ใช้ต้อง deploy rules (`petty_cash` เขียนผ่าน API เท่านั้น) หลัง deploy แอป · ต้องให้ Gemini ทำหน้าจอเงินสดย่อย (รายการกองทุน, บันทึกใบสำคัญจ่ายสำหรับผู้ถือเงิน, เบิกชดเชย) และแบบพิมพ์ใบสำคัญจ่าย · ยังไม่มีหัก ณ ที่จ่ายในใบสำคัญจ่ายเงินสดย่อย |
| ช่องทางรับ/จ่ายเงิน e-Wallet | ทะเบียนบัญชีธนาคารมีชนิด `EWALLET` (ลง 1114-00 เงินใน e-Wallet) และวิธี `EWALLET` ในรับชำระ/จ่ายชำระ/คืนเงิน/มัดจำ, 2026-12-02 | ต้องให้ Gemini เพิ่มตัวเลือกชนิดบัญชีและวิธี e-Wallet บนหน้าจอ · ยังไม่มีการหักค่าธรรมเนียมผู้ให้บริการอัตโนมัติ และการถอนเงินเข้าธนาคารให้บันทึกสมุดรายวัน Dr 1112-00 / Cr 1114-00 |
| `firestore.rules` | แก้ใน PR #2 (financialLedgers ผ่าน API เท่านั้น) | ผู้ใช้ต้อง deploy rules หลัง deploy แอป ถ้ายังไม่ได้ทำ |
| ย้ายรหัสบัญชีเก่าในข้อมูลจริง | มีสคริปต์แล้ว (`scripts/migrate-account-codes.mts`) | ถามผู้ใช้ว่ารันแล้วหรือยัง |
| ใบเสนอราคา PDF ตัดขอบเขตงาน/ข้อยกเว้น/การรับประกันที่ยาวเกินกล่อง และปุ่มเติมขอบเขตงานลบข้อยกเว้น | แก้ใน branch `claude/quotation-scope-pdf` 2026-12-04 · ตรวจด้วยการ render แม่แบบจริง | รวม PR และ deploy · ต้องให้ Gemini ตรวจหน้าตาหน้าแนบท้าย · ใบเสนอราคาที่ส่งไปแล้วและมีขอบเขตงานยาวควรตรวจว่าลูกค้าได้ข้อความครบ |

### รอทดสอบกับฐานข้อมูลจริงหรือเบราว์เซอร์ (ทดสอบรวมทีเดียวหลัง 15:00 น.)

- งานบริการ BOM 7 หมวด: **ตรวจระดับการคำนวณผ่านแล้ว 2026-11-29** (จำนวนวัสดุตรง Excel ทุกหมวด ต้นทุนต่างเฉพาะส่วนที่ราคากลางต่างจาก Excel) · เหลือเปิดในหน้าจอหลังสร้างสูตรใหม่ แล้วบันทึกราคาขายตาม markup
- ใบเสนอราคา: บรรทัดงานไฟเบอร์ (core และระยะ) → ต้นทุนและราคาเปลี่ยนตาม · ปุ่ม "เติมขอบเขตงานจาก BOM" · PDF แสดงขอบเขตงาน ข้อยกเว้น และการรับประกัน
- เมนูปุ่มในหน้ารายละเอียดโครงการ ("เพิ่มเติม") และเมนูพิมพ์ในใบสั่งขายที่มีใบส่งของ (หน้าคลังและการเงินผ่านแล้ว 2026-11-26)
- ตารางขยายรายการอุปกรณ์ BOM (PR #5): แก้จำนวน ลบ เพิ่ม แล้วบันทึก · ใช้งานบริการ TEST แล้วลบ
- หน้านำเข้าราคาผู้ขาย: จับคู่ชื่อแล้วนำเข้า → ครั้งหน้าชื่อต้องจับคู่ให้เอง (`nameAliases`)

**ผ่านแล้ว 2026-11-26:** แถวตัวอย่างในหน้าออกแบบเอกสาร · ตรวจสินค้าซ้ำ (นำเข้า, ใช้สินค้าเดิม, คำพ้อง, หน้าเพิ่มสินค้า) · แบ่งบรรจุครบ 8 จุด (สต็อก, ต้นทุนล็อต, ไม่ลงบัญชี, ฉลาก, ประวัติ)

---
*เอกสารนี้ถูกบันทึกใน `PROJECT_STATE.md` สำหรับใช้เป็น Context อ้างอิงระบบ NEXUS ERP (Intelligence OS)*
