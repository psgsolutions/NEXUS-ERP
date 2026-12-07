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


## 🧭 9. งานค้างล่าสุด (อัปเดต 2026-12-05 · แก้หัวข้อนี้ทุกครั้งที่ทำงานเสร็จหรือมีงานค้างใหม่)

รายละเอียดโมดูลและนโยบายที่ผู้ใช้ตัดสินแล้วอยู่ใน `docs/MODULE_NOTES_TH.md`

**ข้อมูลในเอกสารนี้ที่ล้าสมัยแล้ว:**
- ต้นทุนสินค้าใช้ล็อตและ FIFO เป็นค่าเริ่มต้นแล้ว (ไม่ใช่ WAC แบบ real-time อย่างที่หัวข้อ 4 และ 8 เขียน) ส่วน WAC ยังเลือกได้ในตั้งค่าบริษัท
- รหัสบัญชีเปลี่ยนเป็นรูปแบบ `XXXX-XX` แล้ว (เช่น 114100 → ดู `docs/ACCOUNT_CODE_MIGRATION_TH.md`)

### งานค้าง

- **ตารางรายการสินค้า (2026-12-07):** พฤติกรรม (PR #25 `claude/items-table-behaviour`) รวมเข้า main แล้ว · งานหน้าตาส่วนแรก (G1–G4) ทำแล้วใน branch `gemini/items-table-ui` · ปรับการ์ดและช่องกรอกหน้า `/sales/quotations/new` + คอมโพเนนต์กลาง (`Base`, `SmartComponents`, `QuotationTermsCards`, `DocumentAttachmentsCard`, `useNumberText`) ให้สูงเท่ากัน 30px และใช้โหมดอ่านไร้กรอบ + ความสามารถแบบตารางสินค้าแล้วใน branch `gemini/quotation-cards-ui` (ตรวจ offline ผ่านครบ ยังไม่ได้เปิดหน้าจริงกับ Firestore) · เหลือหน้าแก้ไข `/sales/quotations/[id]` และ G8–G9 หลังรวม `claude/project-name-choice`
- **บั๊กค้าง (Claude):** ไฟล์แนบใบเสนอราคาไม่ได้ถูกอัปโหลดจริง (`DocumentAttachmentsCard`) · ตารางรายการยังฝัง VAT 7 และอัตรา WHT ในโค้ด

| เรื่อง | สถานะ | ทำต่ออย่างไร |
|---|---|---|
| ตารางขยายรายการอุปกรณ์ในงานบริการ (เพิ่ม ลบ ปรับจำนวน) | รวมเข้า main และ deploy แล้ว 2026-11-30 (PR #5) | ดู `docs/MODULE_NOTES_TH.md` หัวข้อ 5 · ยังไม่ได้ทดสอบบนหน้าจริง |
| นำเข้าชุดข้อมูล InterLink / ราคากลาง / ราคาผู้ขาย (โฟลเดอร์ `file/`) | **เสร็จแล้ว 2026-11-29** ตรวจยอดครบ · ลบสินค้ากลางซ้ำ `PW-GEN-PB` แล้ว | `scripts/import-2026-11/README.md` |
| สินค้า 33 รหัสที่สร้างจากไฟล์ราคา (สถานะร่าง) | แก้หมวดแล้ว 2026-11-29 | ผู้ใช้ตรวจชื่อและสเปก แล้วเปลี่ยนเป็นใช้งาน |
| ตั้งเวลาออกจากระบบอัตโนมัติรายผู้ใช้ (เมนูผู้ใช้ › ความปลอดภัย) | รวมเข้า main แล้ว (PR #14) · เมนูผู้ใช้ที่ถูกบังแก้แล้ว (PR #18) ผู้ใช้ยืนยันว่าขึ้น 2026-12-05 | ต้องให้ Gemini ตรวจหน้าจอ modal (หัว modal ยังมีข้อความอังกฤษจากคอมโพเนนต์ `Modal`) |
| ช่องเลือกลูกค้าและรายการข้อมูลพิมพ์ค้นไม่ได้ | รวมเข้า main แล้ว (`claude/searchable-dropdowns` 2026-12-05) · ทดสอบคอมโพเนนต์ในเบราว์เซอร์ผ่าน (ไม่ต่อฐานข้อมูล) | ยังไม่ได้ทดสอบหน้าจริง (โควตาหมด) · ต้องให้ Gemini ตรวจหน้าจอ · กฎอยู่ใน MODULE_NOTES |
| ใบเสนอราคา: สลับรูปแบบภาษีแล้วราคาเพี้ยน (100 บาทเป็น 108) | รวมและ deploy แล้ว 2026-12-05 (PR #20 · `src/lib/vat-markup.ts` + เทสต์ · ใช้อัตรา VAT ของบริษัท · โหมดรวม VAT ต่อชิ้นปัดขึ้นเป็นบาทเต็ม) | รอผู้ใช้ตัดสิน: โหมด "บวกเพิ่ม" ไม่แปลงส่วนลดแบบจำนวนเงิน และเลือกต่อจาก "รวม VAT ปกติ" จะบวก VAT ซ้ำ |
| ที่อยู่ลูกค้าไม่ตรงกันระหว่างทะเบียนกับใบเสนอราคา (ล้นช่อง) | รวมและ deploy แล้ว 2026-12-05 (PR #20 · `src/lib/address.ts` + เทสต์) | ยังไม่ได้ตรวจหน้าจอจริง |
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
| ข้อความจากฐานข้อมูลล้นกรอบ/ช่องกรอก | รวมและ deploy แล้ว 2026-12-05 (PR #21) กฎกลางใน `globals.css` + `npm run check:overflow` | ผู้ใช้และ Gemini ตรวจหน้าจอจริง · กฎอยู่ใน MODULE_NOTES หัวข้อ 8 |
| ปุ่ม "สร้างรายการใหม่" หน้าภาพรวมดูแบน | branch `claude/dashboard-create-button` push แล้ว 2026-12-05 (สูง 26px → 40px) | รอผู้ใช้เปิด PR และรวม |
| `firestore.rules` | แก้ใน PR #2 (financialLedgers ผ่าน API เท่านั้น) | ผู้ใช้ต้อง deploy rules หลัง deploy แอป ถ้ายังไม่ได้ทำ |
| ย้ายรหัสบัญชีเก่าในข้อมูลจริง | มีสคริปต์แล้ว (`scripts/migrate-account-codes.mts`) | ถามผู้ใช้ว่ารันแล้วหรือยัง |
| ใบเสนอราคา PDF ตัดขอบเขตงาน/ข้อยกเว้น/การรับประกันที่ยาวเกินกล่อง และปุ่มเติมขอบเขตงานลบข้อยกเว้น | รวมเข้า main แล้ว (`claude/quotation-scope-pdf` 2026-12-04) · ตรวจด้วยการ render แม่แบบจริง | ต้องให้ Gemini ตรวจหน้าตาหน้าแนบท้าย · ใบเสนอราคาที่ส่งไปแล้วและมีขอบเขตงานยาวควรตรวจว่าลูกค้าได้ข้อความครบ |
| **ตรวจปุ่มทุกหน้าที่ไม่ใช้ค่ากลาง (`PillButton` / `--control-h-*` / ปุ่มโปร่ง F.6)** | Gemini สแกน 2026-12-05 · Claude ทำ `PillLink`, แก้ปุ่มใน `components/ui` และเพิ่มตัวตรวจใน branch `claude/shared-button-guard` | รวม PR แล้ว **Gemini ทยอยย้ายลิงก์ 23 จุดไป `PillLink` และแก้ปุ่มสีทึบ 6 จุด** (นับด้วย `check-ui-primitives.js` · ลดแล้วรัน `--update`) · ดูรายละเอียดด้านล่างหัวข้อ "รายงานตรวจปุ่มที่ไม่ใช้ค่ากลาง" — พบปุ่มสีทึบ 5 จุดในแอปหลัก, ปุ่มใน `src/components/ui/` ไม่ผ่าน `controlSize` 4 จุด, `<Link>`/`<a>` ทรงปุ่มใช้ `h-7`/`h-8`/`h-9`/`h-10` ดิบ 27 จุด (16 ไฟล์), `PillButton` เขียนสีทับ `variant` 26 จุด (22 ไฟล์) และ `<button>` ดิบ 338 จุด (73 ไฟล์) |

### รายงานตรวจปุ่มที่ไม่ใช้ค่ากลางทุกหน้าในระบบ (Gemini ตรวจ 2026-12-05 · แจ้ง Claude)

> **เกณฑ์ค่ากลางที่ตรวจ:** `PillButton` ใน `src/components/ui/Base.tsx` (`controlSize` แปลง `h-8`/`h-9`/`h-12` → `--control-h-sm` 26px / `--control-h-md` 30px / `--control-h-lg` 40px ใน `globals.css`), ทรงแคปซูล `rounded-full`, และสไตล์กระจกโปร่งใสเท่านั้น (กฎ `AGENTS.md` A.9 & F.6) · สแกนครบ **230 ไฟล์ `.tsx`** (`src/app/` 107 · `src/components/` 112 · อื่น ๆ 11) จากโค้ดฐาน `010d768` (หลังรวม PR #21)

#### 1. ปุ่มสีทึบตัน (ละเมิดกฎ F.6 ห้ามใช้ปุ่มสีทึบ) — 5 จุดในแอปหลัก (+2 จุดหน้าพื้นสว่าง)
- `src/components/ui/SecureDeleteAction.tsx:165` — `<PillButton variant="confirm" className="flex-1 bg-danger border-danger ...">` (เขียน `bg-danger` ทึบทับ `variant="confirm"` ควรใช้ `variant="danger"` เฉย ๆ)
- `src/app/(authenticated)/inventory/page.tsx:1079` — `<PillButton className="w-full text-xs bg-nexus-blue shadow-neon-blue">` (ทึบตัน ควรใช้ `variant="confirm"`)
- `src/app/register/user/page.tsx:180` — `<PillButton>` ใส่ `bg-nexus-blue text-white` / `bg-warning text-black` ทึบตัน (ควรใช้ `variant="confirm"` / `"warning"`)
- `src/app/(authenticated)/pos/page.tsx:244` — `<button>` ดิบ "ชำระเงิน F9" ใช้ `bg-nexus-teal text-surface-0` ทึบตัน + `h-12` ดิบ (48px แทน 40px)
- `src/components/pos/DailySummaryModal.tsx:78-79` — `<button>` ดิบแท็บ "ยอดขาย / สินค้าขายดี" ใช้ `bg-nexus-teal text-white` ทึบตัน + `py-2 rounded-xl`
- *(ข้อยกเว้นหน้าพื้นสว่าง)* `src/app/portal/repair/page.tsx:99,173` — ใช้ `bg-slate-900` / `bg-blue-600` และ `h-14` (หน้าลูกค้าแจ้งซ่อมพื้นสว่าง)

#### 2. คอมโพเนนต์ใน `src/components/ui/` เองที่ไม่ได้ใช้ค่าความสูงกลาง (`--control-h-*`) — 4 จุด
- `src/components/ui/Base.tsx:1279` — ปุ่มปิด `Modal` ใช้ `<button className="w-12 h-12 ...">` ตรง ๆ (48px ไม่ผ่าน `controlSize` · และบรรทัด 1276 ยังมีข้อความอังกฤษ `MASTER.STRATEGIC.V3.1_STRICT`)
- `src/components/ui/Base.tsx:1360` — `PillBackButton` ใช้ `<button className="w-10 h-10 ...">` (40px ตายตัว ไม่อยู่ในระบบ `h-8`/`h-9`/`h-12` ขณะที่หน้าอื่นใช้ `<PillButton className="w-9 h-9 p-0">` = 30px)
- `src/components/ui/SmartAddressPicker.tsx:48` — `<button className="... w-8 h-8 ...">` ไม่ผ่าน `controlSize` (32px แทน 26px)
- `src/components/ui/SmartComponents.tsx:389` — ปุ่มเพิ่มรายการใน dropdown ใช้ `<button className="w-full h-8 ... rounded-xl">` (32px แทน 26px)

#### 3. ลิงก์ `<Link>` / `<a>` ที่แต่งหน้าตาเป็นปุ่มเองด้วย `h-*` ดิบ (สูงไม่เท่า `PillButton` ข้าง ๆ) — 16 ไฟล์ · 27 จุด
> การเขียน `<Link className="h-8 rounded-full ...">` จะได้ Tailwind `h-8` = 32px แทน `--control-h-sm` = 26px (และ `h-9` = 36px แทน 30px)
- **หน้าตาราง/โมดูล (`h-8` ดิบ 32px):** `sales/page.tsx:1218,1223,1231,1300` (4 จุด), `procurement/page.tsx:609,614,622` (3 จุด), `hr/page.tsx:199`, `projects/new/page.tsx:1049`, `components/projects/ProjectBillingPanel.tsx:166`, `components/finance/CustomerRefundsPanel.tsx:25,34` (มีทั้ง `h-8` และ `h-7`)
- **ปุ่มหัวหน้า/ดาวน์โหลด (`h-9` ดิบ 36px):** `documents/page.tsx:108`, `documents/accounting/page.tsx:113` (`w-9 h-9 rounded-xl`), `components/documents/DocumentPdfViewer.tsx:159`, `components/shared/AttachmentPicker.tsx:112`, `components/shared/DocumentVaultUploader.tsx:126`
- **มือถือ/สาธารณะ (`h-10` / `h-11` ดิบ):** `mobile/technician/page.tsx:168,170` (`h-10` โทร/นำทาง), `app/d/[token]/page.tsx:77-78` (`h-11 bg-white` หน้าแชร์เอกสารพื้นสว่าง)
- **เลย์เอาต์/คู่มือ (แถบลิงก์ ไม่ใช่ปุ่มแอ็กชัน):** `AuthenticatedLayout.tsx:215,286,365`, `HelpPanel.tsx:91`, `Onboarding.tsx:163`, `CustomerRefundsPanel.tsx:43`

#### 4. `PillButton` ที่เขียนสี/ทรงทับค่ากลาง (`variant` / `rounded-full`)
- **เขียน `bg-*` / `border-*` ทับ `variant` (22 ไฟล์ · 26 จุด):**
  - ฟอร์มสร้าง/บันทึกที่ใส่ `bg-cyan-500/20` / `bg-amber-500/20` / `bg-warning/20` / `bg-emerald-500/20` ทับเอง: `customers/new/page.tsx:311`, `finance/assets/depreciation/new/page.tsx:222,227`, `finance/payouts/new/page.tsx:246`, `inventory/products/new/page.tsx:1665`, `procurement/wht/new/page.tsx:181`, `sales/orders/page.tsx:192`, `sales/quotations/[id]/page.tsx:1786,1789`, `sales/quotations/new/page.tsx:703,1581,1584`
  - โมดอล/คอมโพเนนต์ที่ไม่ได้ส่ง `variant` แล้วเขียนสีเอง: `BillingNoteModal.tsx:106`, `CNDNModal.tsx:131`, `CustomerModal.tsx:304`, `DocumentItemsTable.tsx:1039` (`variant="confirm"` แต่ทับด้วย `bg-danger/20`), `ExpenseModal.tsx:108`, `SupplierModal.tsx:309`, `WHTModal.tsx:99`, `OpportunityScorer.tsx:100` (ข้อความอังกฤษ "Generate Draft" ด้วย)
  - ปุ่ม toggle/active ที่ใส่ `bg-nexus-teal/...` ทับ `variant="ghost"`: `PriceBasePanel.tsx:57`, `PdfPages.tsx:92`, `RoleAssignDialog.tsx:98`, `mobile/technician/work-orders/page.tsx:549`
- **ทับทรงแคปซูล `rounded-full` ด้วย `rounded-xl` / `rounded-lg` / `rounded-none` (6 ไฟล์ · 11 จุด):**
  - `mobile/technician/work-orders/page.tsx:436,549,577` (`rounded-xl`), `PriceBasePanel.tsx:57` (`rounded-lg`), และปุ่มแถวในเมนูเลือก (`rounded-none`): `inventory/ref-prices/page.tsx:306`, `BomCalculator.tsx:166`, `ServiceRecipeEditor.tsx:211,217,276,281`, `SupplierProductsCard.tsx:88`

#### 5. ปุ่ม `<button>` ดิบนอก `src/components/ui/` (73 ไฟล์ · 338 ปุ่ม ไม่ผ่าน `PillButton` / `--control-h-*`)
- **กลุ่มหน้า/คอมโพเนนต์ทั่วไปที่ควรทยอยเปลี่ยนเป็น `PillButton` (60 ไฟล์ · 210 ปุ่ม):**
  - **หนาแน่น (≥ 5 ปุ่ม):** `pos/page.tsx` (15 · มี `h-7`/`h-8`/`h-11`/`h-12` ดิบ), `inventory/page.tsx` (13 · มี `h-6`/`h-7`), `projects/new/page.tsx` (13 · `h-9` ดิบ), `sales/page.tsx` (11 · `h-7`/`h-8` ดิบ), `inventory/locations/page.tsx` (10 · `h-6`/`h-9`/`h-12` ดิบ), `sales/quotations/[id]/page.tsx` (9 · `h-8` ดิบ), `service/dispatch/page.tsx` (9 · `h-8` ดิบ), `mobile/technician/page.tsx` (8 · `h-10`), `register/business/page.tsx` (7 · `h-8`/`h-9` ดิบ), `ChangeOrdersPanel.tsx` (7 · `h-8` ดิบ), `DocumentPdfViewer.tsx` (6 · `h-8` ดิบ), `ProjectPlanEditors.tsx` (6 · `h-6`/`h-8` ดิบ), `AttachmentPicker.tsx` (6 · `h-5`/`h-8` ดิบ), `mobile/technician/work-orders/page.tsx` (5 · ปุ่มหัวจอและการ์ด), `procurement/suppliers/new/page.tsx` (5 · `h-9` ดิบ), `support/page.tsx` (5 · `h-9` ดิบ), `SpecLibraryManager.tsx` (5 · `h-9` ดิบ)
  - **ขนาดกลาง/เล็ก (1–4 ปุ่ม):** `finance/subledgers/page.tsx` (4), `PdfPages.tsx` (4 · `h-7`), `documents/page.tsx` (3 · `h-8`), `inventory/pick/page.tsx` (3 · `h-8`), `inventory/products/new/page.tsx` (3 · `h-8`), `procurement/page.tsx` (3 · `h-8`), `ESignSettings.tsx` (3 · `h-7`/`h-32`), `documents/accounting/page.tsx` (2), `finance/advances/page.tsx` (2), `finance/expense-claims/photos/page.tsx` (2 · การ์ดกล้อง `h-24`), `projects/[id]/page.tsx` (2), `settings/users/page.tsx` (2), `login/page.tsx` (2), `register/user/page.tsx` (2 · `h-9`), `CustomerModal.tsx` (2), `SupplierMatrix.tsx` (2), `DailySummaryModal.tsx` (2 · สีทึบ), `RoleAssignDialog.tsx` (2), และอีก 25 ไฟล์ที่มีไฟล์ละ 1 ปุ่ม (`ai`, `executive`, `finance/journal-entries/new`, `finance/payments/new`, `finance/receipts/new`, `finance/refunds/new`, `hr`, `procurement/orders/new`, `projects/milestones/new`, `sales/cndn/new`, `sales/customers/[id]/_page`, `DocumentAttachmentsCard`, `PurchaseRequestModal`, `SalesOrderModal`, `RevenueExpenseChart`, `DocumentSharePanel`, `PaymentModal`, `ReceiptModal`, `UomHierarchyBuilder`, `BoqPurchasePanel`, `ContractPanel`, `LetterBuilder`, `OpportunityScorer`, `DocumentProfileSettings`, `DocumentVaultUploader`)
- **กลุ่มโครงสร้างพิเศษ/ผังลากวาง/ตาราง/เลย์เอาต์ (13 ไฟล์ · 128 ปุ่ม — ควรคงไว้หรือแยกพิจารณา):** `FreeLayoutEditor.tsx` (40), `Warehouse3D.tsx` (26), `sales/quotations/new/page.tsx` (19 · หน้าถูกล็อก), `DocumentDesigner.tsx` (11), `DocumentItemsTable.tsx` (10), `portal/repair/page.tsx` (4 · พื้นสว่าง), `AuthenticatedLayout.tsx` (4), `NavButtons.tsx` (3), `NotificationBell.tsx` (3), `HelpPanel.tsx` (3), `Guidance.tsx` (2), `Onboarding.tsx` (2), `EntitySelector.tsx` (1)

#### 6. แจ้ง Claude พิจารณา (มาตรฐานกลาง + guard)
1. **เพิ่ม `PillLink` (หรือ export `pillButtonClass()`) ใน `src/components/ui/Base.tsx`** เพื่อให้ `<Link>`/`<a>` ที่ทำหน้าที่เป็นปุ่ม (27 จุด) ใช้ `--control-h-*` และ `variant` เดียวกับ `PillButton` ได้จริง ไม่สูง 32px/36px แตกต่างจากปุ่มข้าง ๆ
2. **แก้ปุ่มใน `src/components/ui/` 4 จุด + `SecureDeleteAction.tsx:165`** (`PillBackButton` ควร map กับ `--control-h-md`, ปุ่มปิด `Modal` ผ่าน `controlSize`, `SecureDeleteAction` ใช้ `variant="danger"` แทน `bg-danger` ทึบ)
3. **ขยาย `scripts/check-ui-primitives.js`** ให้จับเพิ่ม: (ก) ปุ่มสีทึบตัน (กฎ F.6), (ข) `<Link>`/`<a>` ที่แต่งเป็นปุ่มด้วย `h-7`/`h-8`/`h-9`/`h-10` ดิบ, (ค) ปุ่มใน `src/components/ui/` ที่ไม่ผ่าน `controlSize` · จากนั้นให้ Gemini ทยอยกวาดแก้หน้าจอทีละกลุ่มเป็น PR ย่อยครับ

### รอทดสอบกับฐานข้อมูลจริงหรือเบราว์เซอร์ (ทดสอบรวมทีเดียวหลัง 15:00 น.)

- งานบริการ BOM 7 หมวด: **ตรวจระดับการคำนวณผ่านแล้ว 2026-11-29** (จำนวนวัสดุตรง Excel ทุกหมวด ต้นทุนต่างเฉพาะส่วนที่ราคากลางต่างจาก Excel) · เหลือเปิดในหน้าจอหลังสร้างสูตรใหม่ แล้วบันทึกราคาขายตาม markup
- ใบเสนอราคา: บรรทัดงานไฟเบอร์ (core และระยะ) → ต้นทุนและราคาเปลี่ยนตาม · ปุ่ม "เติมขอบเขตงานจาก BOM" · PDF แสดงขอบเขตงาน ข้อยกเว้น และการรับประกัน
- เมนูปุ่มในหน้ารายละเอียดโครงการ ("เพิ่มเติม") และเมนูพิมพ์ในใบสั่งขายที่มีใบส่งของ (หน้าคลังและการเงินผ่านแล้ว 2026-11-26)
- ตารางขยายรายการอุปกรณ์ BOM (PR #5): แก้จำนวน ลบ เพิ่ม แล้วบันทึก · ใช้งานบริการ TEST แล้วลบ
- หน้านำเข้าราคาผู้ขาย: จับคู่ชื่อแล้วนำเข้า → ครั้งหน้าชื่อต้องจับคู่ให้เอง (`nameAliases`)

**ผ่านแล้ว 2026-11-26:** แถวตัวอย่างในหน้าออกแบบเอกสาร · ตรวจสินค้าซ้ำ (นำเข้า, ใช้สินค้าเดิม, คำพ้อง, หน้าเพิ่มสินค้า) · แบ่งบรรจุครบ 8 จุด (สต็อก, ต้นทุนล็อต, ไม่ลงบัญชี, ฉลาก, ประวัติ)

---
*เอกสารนี้ถูกบันทึกใน `PROJECT_STATE.md` สำหรับใช้เป็น Context อ้างอิงระบบ NEXUS ERP (Intelligence OS)*
