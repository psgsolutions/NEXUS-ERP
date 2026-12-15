import * as admin from "firebase-admin";
import { ApiAuthError } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { canViewCost } from "@/lib/permissions";
import {
  nextSellingCostStatus, normalizeSellingCosts, sellingCostCustomerOf, sellingCostErrors, sellingCostSummary, type SellingCostLine,
} from "@/lib/selling-costs";

type Doc = Record<string, any>;
type Actor = { uid: string; email?: string | null };

/**
 * ค่าใช้จ่ายการขายเก็บแยกที่ companies/{c}/quotation_selling_costs/{quotationId} (server เท่านั้น)
 * ไม่เก็บในใบเสนอราคา เพราะทุกคนในบริษัทอ่านใบเสนอราคาได้ · audit log ของใบจึงห้ามใส่ยอดหรือชื่อผู้รับ
 */
export const sellingCostRef = (companyId: string, quotationId: string) =>
  adminDb.doc(`companies/${companyId}/quotation_selling_costs/${quotationId}`);

/** อ่านรายการจากหน้าจอ · undefined = หน้าจอไม่ได้ส่ง (คงของเดิม) · ชื่อพนักงานใช้จากทะเบียนผู้ใช้ ไม่เชื่อหน้าจอ */
export async function readSellingCostInput(companyId: string, roles: string[], raw: unknown): Promise<SellingCostLine[] | undefined> {
  if (raw === undefined) return undefined;
  if (!canViewCost(roles)) throw new ApiAuthError(403, "ไม่มีสิทธิ์แก้ค่าใช้จ่ายการขาย");
  if (!Array.isArray(raw)) throw new ApiAuthError(400, "ข้อมูลค่าใช้จ่ายการขายไม่ถูกต้อง");
  if (raw.length > 30) throw new ApiAuthError(400, "ค่าใช้จ่ายการขายใส่ได้ไม่เกิน 30 รายการ");
  const lines = normalizeSellingCosts(raw);
  const ids = Array.from(new Set(lines.filter((l) => l.type === "STAFF_COMMISSION" && l.payeeId).map((l) => l.payeeId)));
  if (ids.some((id) => id.includes("/"))) throw new ApiAuthError(400, "พนักงานไม่ถูกต้อง");
  const docs = ids.length ? await adminDb.getAll(...ids.map((id) => adminDb.doc(`users/${id}`))) : [];
  const users = new Map(docs.map((d) => [d.id, d.data()]));
  return lines.map((l) => {
    if (l.type !== "STAFF_COMMISSION" || !l.payeeId) return l;
    const u = users.get(l.payeeId);
    if (!u || u.companyId !== companyId) throw new ApiAuthError(400, "ไม่พบพนักงานผู้รับค่าคอมในบริษัทนี้");
    return { ...l, payeeName: String(u.displayName || u.name || u.email || l.payeeId).slice(0, 200) };
  });
}

/**
 * สร้างข้อมูลที่จะเก็บ (คิดยอดใหม่จากรายการใบเสนอราคาทุกครั้ง) · null = ไม่มีอะไรต้องเก็บ
 * input undefined = ใช้รายการเดิมแล้วคิดยอดใหม่ตามราคาล่าสุด
 */
export function buildSellingCosts(a: {
  quotationId: string; companyId: string; header: Doc; quoteLines: Doc[]; vatRate: number;
  prev?: Doc | null; input?: SellingCostLine[]; user: Actor; resetApproval?: boolean;
}): Doc | null {
  const prev = a.prev || null;
  if (a.input === undefined ? !prev?.lines?.length : !a.input.length && !prev) return null;
  const customer = sellingCostCustomerOf(a.header);
  const lines = (a.input ?? normalizeSellingCosts(prev!.lines)).map((l) =>
    l.type === "CUSTOMER_REBATE" ? { ...l, payeeId: customer.id || "", payeeName: customer.name || "", payeeTaxId: customer.taxId || "" } : l);
  const error = Object.values(sellingCostErrors(lines, customer))[0];
  if (error) throw new ApiAuthError(400, `ค่าใช้จ่ายการขาย: ${error}`);
  const { lines: computed, ...totals } = sellingCostSummary(lines, {
    lines: a.quoteLines, taxType: a.header.taxType, vatRate: a.vatRate, docDiscountType: "AMOUNT", docDiscountValue: a.header.docDiscountAmount,
  });
  const status = a.resetApproval ? (lines.length ? "PENDING" : "NONE") : nextSellingCostStatus(prev, lines, totals.total);
  const approved = status === "APPROVED";
  const changed = a.input !== undefined || status !== prev?.status || totals.total !== prev?.summary?.total;
  return {
    quotationId: a.quotationId, companyId: a.companyId, lines: computed, summary: totals, status,
    approvedTotal: approved ? prev!.approvedTotal : 0,
    approvedBy: approved ? prev!.approvedBy || "" : "",
    approvedAt: approved ? prev!.approvedAt || "" : "",
    createdBy: prev?.createdBy || a.user.uid,
    updatedBy: a.user.uid,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    history: changed ? addHistory(prev, a.user, a.input === undefined ? "RECALCULATE" : "SAVE", totals.total, computed) : prev?.history || [],
  };
}

/** ฉบับแก้ไข (-R) ใช้รายการเดิม แต่ต้องอนุมัติใหม่ */
export function copySellingCosts(prev: Doc | undefined, quotationId: string, user: Actor): Doc | null {
  if (!prev?.lines?.length) return null;
  return {
    ...prev, quotationId, status: "PENDING", approvedTotal: 0, approvedBy: "", approvedAt: "",
    updatedBy: user.uid, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    history: addHistory(prev, user, "REVISION", prev.summary?.total || 0, prev.lines),
  };
}

export const sellingCostPending = (d: Doc | null | undefined) => d?.status === "PENDING";

/** ฟิลด์ที่เปลี่ยนเมื่อผู้บริหารอนุมัติ */
export function approveSellingCosts(d: Doc, user: Actor): Doc {
  const total = d.summary?.total || 0;
  return {
    status: "APPROVED", approvedTotal: total, approvedBy: user.uid, approvedAt: new Date().toISOString(),
    updatedBy: user.uid, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    history: addHistory(d, user, "APPROVE", total, d.lines || []),
  };
}

/** ประวัติ 50 ครั้งล่าสุด (เก็บยอดต่อผู้รับ ณ ตอนนั้น) */
function addHistory(prev: Doc | null, user: Actor, action: string, total: number, lines: Doc[]) {
  return [...(prev?.history || []), {
    at: new Date().toISOString(), by: user.uid, byName: user.email || user.uid, action, total,
    items: lines.map((l) => ({ type: l.type, payeeName: l.payeeName, amount: l.amount })),
  }].slice(-50);
}
