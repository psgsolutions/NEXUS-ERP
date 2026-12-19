/**
 * สัญญา (contract) ของแอพหน้างานและลูกค้า (NEXUS Field) — เฟส 0
 * เอกสารออกแบบ: https://claude.ai/artifact/4ZTnFFwvgQBg5cpE4y9y4a
 *
 * ไฟล์นี้มีแค่ type ป้ายสถานะ ตัวเลือก ค่าเริ่มต้น และชื่อ action ของ API
 * ตรรกะ SLA และนัดหมายอยู่ที่ src/lib/field-sla.ts ห้ามเปลี่ยนชื่อในไฟล์นี้โดยไม่แจ้ง Gemini
 *
 * ที่เก็บข้อมูล (ทุกเอกสารมี companyId, createdBy/updatedBy, isDeleted · เขียนผ่าน API เท่านั้น):
 *  companies/{c}/service_tickets/{TK}                  ใบแจ้งซ่อมเดิม + ฟิลด์ใน TicketFieldExtras
 *  companies/{c}/service_tickets/{TK}/appointments/{id} นัดหมาย 1 แถวต่อ 1 ครั้ง ไม่เขียนทับ
 *  companies/{c}/service_tickets/{TK}/visits/{id}       การเข้าหน้างานจริง (เวลา server)
 *  companies/{c}/service_tickets/{TK}/sla_segments/{id} ช่วงนับ/หยุดนับ SLA
 *  companies/{c}/service_tickets/{TK}/internal/{id}     บันทึกภายใน — API ลูกค้าไม่อ่านส่วนนี้
 *  companies/{c}/customer_accounts/{uid}                บัญชีลูกค้าที่ผูกกับ customerId
 *  companies/{c}/reminders/{id}                         การเตือน (ช่าง หัวหน้า ผู้จัดการ ลูกค้า)
 *  companies/{c}/service_reports/{id}                   รีพอร์ต PDF จาก snapshot + hash
 *
 * หลักที่ไม่เปลี่ยน: ข้อมูลที่ลูกค้าเห็นต้องตรงกับที่เกิดขึ้นจริง ซ่อนได้ ลดรายละเอียดได้ แต่ไม่สร้างเวลาที่ไม่ได้เกิดขึ้น
 */

// ───────────── ใบแจ้งซ่อม: สถานะเพิ่ม ─────────────

/** ปิดเคส รอติดตาม: ลูกค้าตกลงปิดก่อน แล้วกลับมาแก้ถาวรตามวันที่ตกลง · ลูกค้าเห็นว่า "แก้ไขเบื้องต้น รอดำเนินการต่อ" */
export const TICKET_STATUS_CLOSED_FOLLOWUP = "CLOSED_FOLLOWUP" as const;

/** ระดับรายละเอียดของรีพอร์ตลูกค้า · ค่าเริ่มต้น DATE (ผู้ใช้ตัดสิน 2026-12-17) */
export type ReportLevel = "DETAIL" | "DATE" | "STATUS";
export const REPORT_LEVELS: { value: ReportLevel; label: string; hint: string }[] = [
  { value: "DETAIL", label: "ละเอียด", hint: "วันและเวลาเข้า-ออกจริง สำหรับสัญญาที่กำหนดเวลา" },
  { value: "DATE", label: "ระดับวัน", hint: "วันที่เข้างานและวันปิดงาน ไม่แสดงชั่วโมง" },
  { value: "STATUS", label: "สถานะ", hint: "สถานะและผลงานเท่านั้น" },
];

export interface TicketFieldExtras {
  contractRef?: string;
  reportLevel?: ReportLevel;
  currentAppointmentId?: string;
  rescheduleCount?: number;
  /** ผลจาก server เท่านั้น หน้าจอห้ามคำนวณเอง */
  sla?: SlaSummary;
  followUpJobNo?: string;
}

// ───────────── นัดหมายและการเลื่อนนัด ─────────────

/** CONFIRMED = ลูกค้ายืนยัน (SLA นับจากนัดใหม่) · INTERNAL = ยืนยันไม่ได้ บันทึกหลักฐานให้หัวหน้าตรวจ */
export type AppointmentMode = "CONFIRMED" | "INTERNAL";
export type RescheduleRequester = "CUSTOMER" | "COMPANY" | "FORCE_MAJEURE";
export type AppointmentStatus = "ACTIVE" | "SUPERSEDED" | "CANCELLED";
export type ConfirmMethod = "SIGNATURE" | "APP_TAP" | "LINK" | "EMAIL" | "DOCUMENT";
export type EvidenceChannel = "IN_PERSON" | "PHONE" | "LINE" | "EMAIL" | "OTHER";
export type ReviewResult = "PENDING" | "ACCEPTED" | "REJECTED";

export const RESCHEDULE_REASONS = [
  { value: "NO_ACCESS", label: "เข้าพื้นที่ไม่ได้" },
  { value: "CUSTOMER_UNAVAILABLE", label: "ลูกค้าไม่สะดวก" },
  { value: "WAITING_PARTS", label: "รออะไหล่" },
  { value: "WAITING_CUSTOMER_INFO", label: "รอข้อมูลหรือการตัดสินใจจากลูกค้า" },
  { value: "TECHNICIAN_UNAVAILABLE", label: "ช่างไม่ว่าง" },
  { value: "WEATHER_FORCE_MAJEURE", label: "สภาพอากาศ/เหตุสุดวิสัย" },
  { value: "OTHER", label: "อื่น ๆ" },
] as const;
export type RescheduleReason = (typeof RESCHEDULE_REASONS)[number]["value"];

export interface Evidence {
  channel: EvidenceChannel;
  contactName: string;
  contactRole?: string;
  note?: string;
  /** id ไฟล์แนบจาก /api/attachments (ownerType service_ticket) */
  files?: string[];
}

export interface Appointment {
  id: string;
  seq: number;
  plannedStart: string; // ISO
  plannedEnd?: string;
  previousId?: string;
  mode: AppointmentMode;
  requestedBy: RescheduleRequester;
  reasonCode?: RescheduleReason;
  reasonText?: string;
  evidence?: Evidence[];
  confirmation?: { by: string; method: ConfirmMethod; at: string; signaturePath?: string };
  review?: { result: ReviewResult; by?: string; at?: string; note?: string };
  status: AppointmentStatus;
  createdBy: string;
  createdAt: string;
}

// ───────────── การเข้าหน้างาน ─────────────

export type VisitOutcome = "DONE" | "WORKAROUND" | "NO_ACCESS" | "CUSTOMER_ABSENT" | "PARTS_NEEDED";
export const VISIT_OUTCOMES: { value: VisitOutcome; label: string }[] = [
  { value: "DONE", label: "แก้ไขเสร็จ" },
  { value: "WORKAROUND", label: "แก้ไขเบื้องต้น ใช้งานได้" },
  { value: "NO_ACCESS", label: "เข้าพื้นที่ไม่ได้" },
  { value: "CUSTOMER_ABSENT", label: "ลูกค้าไม่อยู่" },
  { value: "PARTS_NEEDED", label: "ต้องรออะไหล่" },
];

export interface Gps { lat: number; lng: number; accuracy: number }

/** แก้เวลาที่บันทึกผิด: ต้องมีผู้อนุมัติ เก็บค่าเดิมเสมอ ค่าใหม่ต้องเป็นเวลาจริงพร้อมหลักฐาน */
export interface TimeCorrection {
  field: "checkInAt" | "checkOutAt";
  from: string;
  to: string;
  reason: string;
  evidence?: string[];
  requestedBy: string;
  requestedAt: string;
  review: { result: ReviewResult; by?: string; at?: string; note?: string };
}

export interface Visit {
  id: string;
  jobNo: string;
  appointmentId?: string;
  /** เวลาจาก server ตอนกด */
  checkInAt?: string;
  checkOutAt?: string;
  /** เวลาในเครื่องตอนกด (ใช้เมื่อส่งช้าเพราะออฟไลน์) */
  checkInDeviceAt?: string;
  checkOutDeviceAt?: string;
  gpsIn?: Gps;
  gpsOut?: Gps;
  outcome?: VisitOutcome;
  photos?: string[];
  signaturePath?: string;
  signedBy?: string;
  corrections?: TimeCorrection[];
}

// ───────────── SLA ─────────────

export type SlaSegmentKind = "RUNNING" | "PAUSED";
export interface SlaSegment {
  id: string;
  kind: SlaSegmentKind;
  from: string;
  to?: string;
  reasonCode?: RescheduleReason;
  by: string;
  evidence?: string[];
}

/** SLA สองชุด: ตามสัญญา (นัดล่าสุดที่ลูกค้ายืนยัน หักช่วงหยุดนับ) และภายใน (นับจากนัดแรกเสมอ) */
export type SlaState = "ON_TRACK" | "AT_RISK" | "BREACHED" | "MET" | "PAUSED";
export interface SlaSummary {
  contractDueAt?: string;
  internalDueAt?: string;
  contractState: SlaState;
  internalState: SlaState;
  /** 0–100 ของเวลา SLA ตามสัญญาที่ใช้ไป */
  usedPercent?: number;
}

// ───────────── บันทึกภายใน ─────────────

export type InternalNoteKind = "NOTE" | "ATTEMPT" | "EVALUATION" | "COST";
export interface InternalNote {
  id: string;
  kind: InternalNoteKind;
  text: string;
  by: string;
  at: string;
}

// ───────────── บัญชีลูกค้า ─────────────

/** ล็อกอินด้วยอีเมลหรือ LINE Login (ผู้ใช้ตัดสิน 2026-12-17) */
export type CustomerLoginMethod = "EMAIL" | "LINE";
export interface CustomerAccount {
  uid: string;
  companyId: string;
  customerId: string;
  sites?: string[];
  role: "OWNER" | "STAFF";
  loginMethod: CustomerLoginMethod;
  status: "ACTIVE" | "DISABLED";
}

// ───────────── การเตือน ─────────────

export type ReminderKind = "MA" | "WARRANTY" | "SLA" | "APPOINTMENT" | "FOLLOW_UP" | "REVIEW";
export type ReminderAudience = "TECHNICIAN" | "SUPERVISOR" | "MANAGER" | "DISPATCHER" | "CUSTOMER";
export type ReminderChannel = "PUSH" | "LINE" | "IN_APP" | "EMAIL";

export interface FieldServiceSettings {
  /** เลื่อนนัดครบกี่ครั้งจึงแจ้งหัวหน้า */
  rescheduleAlertCount: number;
  /** หัวหน้าต้องตรวจคิวภายในกี่ชั่วโมงทำการ และเกินกี่ชั่วโมงส่งต่อผู้จัดการ */
  reviewWithinHours: number;
  reviewEscalateHours: number;
  /** เตือนที่กี่ % ของเวลา SLA ตามสัญญา */
  slaWarnPercents: number[];
  /** เตือนก่อนนัด (นาที) */
  appointmentLeadMinutes: number[];
  /** ยังไม่มีคนรับงานกี่นาทีจึงเตือนผู้จ่ายงาน */
  unassignedAlertMinutes: number;
  /** เลยนัดกี่นาทีโดยยังไม่เช็กอินจึงเตือนซ้ำและแจ้งหัวหน้า */
  lateCheckInMinutes: number;
  /** เวลาสรุปงานค้างรายวัน (HH:mm ตามเขตเวลาบริษัท) */
  dailyDigestTime: string;
  /** งานติดตามค้างเกินกี่วันจากวันที่ตกลงจึงแจ้งผู้จัดการ */
  followUpEscalateDays: number;
  defaultReportLevel: ReportLevel;
}

/** ค่าเริ่มต้น (companies/{id}.settings.fieldService ว่าง) · ผู้ใช้ตัดสิน 2026-12-17: แจ้งเมื่อเลื่อนครบ 3 ครั้ง, รีพอร์ตระดับวัน */
export const FIELD_SERVICE_DEFAULTS: Readonly<FieldServiceSettings> = Object.freeze({
  rescheduleAlertCount: 3,
  reviewWithinHours: 4,
  reviewEscalateHours: 8,
  slaWarnPercents: [50, 80],
  appointmentLeadMinutes: [1440, 120],
  unassignedAlertMinutes: 15,
  lateCheckInMinutes: 30,
  dailyDigestTime: "08:00",
  followUpEscalateDays: 3,
  defaultReportLevel: "DATE" as ReportLevel,
});

// ───────────── ชื่อ action ของ API (สัญญากับหน้าจอ) ─────────────

/**
 * POST /api/field — พนักงาน (ช่าง service:field, หัวหน้า service:supervise/projects:approve)
 * body: { companyId, action, ... }
 */
export const FIELD_API_ACTIONS = [
  "today", //            งานของฉันวันนี้ + งานค้าง/เกิน SLA
  "ticket", //           { ticketNo } รายละเอียดเคส นัด visits SLA บันทึกภายใน
  "checkIn", //          { ticketNo, jobNo, gps?, deviceAt? }
  "checkOut", //         { ticketNo, visitId, outcome, gps?, deviceAt?, photos?, signaturePath?, signedBy? } · DONE ต้องมีรูปและลายเซ็น · WORKAROUND ต้องมีรูป
  "reschedule", //       { ticketNo, plannedStart, plannedEnd?, mode, requestedBy, reasonCode, reasonText?, evidence?, confirmation? } · CONFIRMED ที่ลูกค้าเซ็นแล้วส่ง confirmation: { by, method, signaturePath? }
  "sendConfirmLink", //  { ticketNo, appointmentId, channel: "LINE" | "EMAIL" }
  "closeWithFollowUp", // { ticketNo, workDone, remaining, followUpDate, mode, evidence?, confirmation?, assignees? } → สร้างงานติดตาม
  "requestCorrection", // { ticketNo, visitId, field, to, reason, evidence } · evidence = id ไฟล์แนบ อย่างน้อย 1
  "addInternalNote", //  { ticketNo, kind, text }
  "pauseSla", //         { ticketNo, reasonCode, evidence } · เหตุผลที่ใช้ได้ดู SLA_PAUSE_REASONS และต้องมีหลักฐาน
  "resumeSla", //        { ticketNo }
  "reviewQueue", //      หัวหน้า: เลื่อนนัดแบบภายใน + คำขอแก้เวลา ที่รอตรวจ
  "review", //           หัวหน้า: { ticketNo, target: "appointment" | "correction", id, result, note? } · id ใช้ค่าจาก reviewQueue
  "slaBoard", //         หัวหน้า: งานทุกช่างเรียงตามเวลา SLA ที่เหลือ
] as const;
export type FieldApiAction = (typeof FIELD_API_ACTIONS)[number];

/**
 * POST /api/my — ลูกค้า (role CUSTOMER) เห็นเฉพาะ customerId ของบัญชีตัวเอง ข้อมูลผ่าน projection เท่านั้น
 * ไม่มีต้นทุน ราคาซื้อ บันทึกภายใน การประเมินช่าง หรือนัดแบบ INTERNAL ที่ยังไม่ยืนยัน
 */
export const MY_API_ACTIONS = [
  "tickets", //          เคสของฉัน
  "ticket", //           { ticketNo } สถานะ นัดปัจจุบัน ไทม์ไลน์ตาม reportLevel
  "create", //           { serialNumber?, symptom, photos?, siteId? }
  "assets", //           เครื่องที่ซื้อ วันหมดประกัน รอบ MA
  "confirmAppointment", // { ticketNo, appointmentId, signaturePath? }
  "signOff", //          { ticketNo, visitId, signaturePath }
  "reports", //          รีพอร์ต PDF ของฉัน
] as const;
export type MyApiAction = (typeof MY_API_ACTIONS)[number];

/** มุมมองที่ลูกค้าได้รับ (projection) */
export interface CustomerTicketView {
  ticketNo: string;
  status: string;
  statusLabel: string;
  category: string;
  productName?: string;
  serialNumber?: string;
  symptom: string;
  reportLevel: ReportLevel;
  currentAppointment?: { plannedStart: string; plannedEnd?: string; confirmed: boolean };
  /** การเลื่อนที่ลูกค้ายืนยันแล้วเท่านั้น */
  agreedReschedules: { from: string; to: string; confirmedBy: string; confirmedAt: string }[];
  /** เวลาที่แสดงตัดตาม reportLevel: DETAIL = วันและเวลา, DATE = วันที่, STATUS = ไม่มี */
  timeline: { at?: string; label: string }[];
  followUp?: { remaining: string; dueDate: string };
}
