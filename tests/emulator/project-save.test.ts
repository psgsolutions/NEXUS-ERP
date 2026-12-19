import * as admin from "firebase-admin";
import { beforeAll, describe, expect, it, vi } from "vitest";

// กันยิงฐานจริง: ต้องเป็น emulator เท่านั้น
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("ต้องรันผ่าน firebase emulators:exec (ดู tests/emulator/vitest.config.mts)");

vi.mock("@/lib/api-auth", async (orig) => ({ ...(await orig<object>()), requireApiUser: async () => ({ uid: "eng", email: "eng@example.com", role: "ENGINEER", roles: ["ENGINEER"], companyId: "P1" }) }));
import { POST as create } from "@/app/api/projects/create/route";
import { POST as update } from "@/app/api/projects/update/route";
import { defaultTimeline, PROCUREMENT_METHODS, suggestedProcurementMethod } from "@/lib/project-templates";
import { normalizeProfile } from "@/lib/project-plan";

let db: admin.firestore.Firestore;
const call = async (api: (r: Request) => Promise<Response>, body: object) => {
  const r = await api(new Request("http://x", { method: "POST", body: JSON.stringify({ companyId: "P1", ...body }) }));
  return { code: r.status, ...(await r.json()) };
};
const START = "2030-01-01", END = "2030-03-31";
/** ฟอร์มหน้าสร้างโครงการ: งานราชการติดตั้ง ราคาขายก่อน VAT 400,000 (รวม VAT 428,000) */
const form = (x: object = {}) => ({
  projectName: "ติดตั้งกล้องวงจรปิด", newCustomerName: "โรงเรียนทดสอบ", selectedCustomerId: "", sectorType: "Government", projectStage: "CONTRACTED",
  projectTypeCode: 4, startDate: START, endDate: END, warrantyMonths: 12, projectManagerUid: "eng",
  items: [{ id: "1", name: "กล้อง", qty: 10, unit: "ตัว", price: 40_000, cost: 30_000 }], labors: [], expenses: [],
  financePlan: {}, profitPlan: {}, targetMargin: 20, timeline: defaultTimeline(4, START, END), docSections: {}, resources: [],
  governmentDetails: { budgetAmount: 0, referencePrice: 0, budgetSource: "งบประมาณประจำปี", fiscalYear: 2573, procurementMethod: suggestedProcurementMethod(428_000) },
  ...x,
});
const doc = async (id: string) => (await db.doc(`companies/P1/projects/${id}`).get()).data()!;

beforeAll(async () => {
  admin.initializeApp({ projectId: "demo-nexus" });
  db = admin.firestore();
  await db.doc("companies/P1").set({ name: "P" });
  await db.doc("users/eng").set({ companyId: "P1", roles: ["ENGINEER"], status: "ACTIVE", name: "วิศวกร" });
});

describe("บันทึกโครงการ", () => {
  it("ฉบับร่างที่มีแค่ชื่อ ลูกค้า และวันที่ บันทึกได้ แล้วแก้ไขต่อได้", async () => {
    const r = await call(create, { ...form({ items: [], timeline: [], projectTypeCode: null, projectStage: "PLANNING" }), asDraft: true });
    expect(r).toMatchObject({ code: 200, status: "Draft" });
    const u = await call(update, { ...form(), projectDocId: r.projectId, asDraft: true });
    expect(u.code, JSON.stringify(u)).toBe(200);
    expect((await doc(r.projectId)).budgetSummary.grandTotalWithVat).toBe(428_000);
  });
  it("งานราชการไม่เกิน 5 แสนรวม VAT ส่งขออนุมัติได้ เป็นวิธีเฉพาะเจาะจง ไม่มีหลักประกันซอง", async () => {
    const r = await call(create, form());
    expect(r, JSON.stringify(r)).toMatchObject({ code: 200, status: "Pending Approval" });
    const p = await doc(r.projectId);
    expect(p.governmentDetails).toMatchObject({ procurementMethod: "วิธีเฉพาะเจาะจง", budgetAmount: 0, referencePrice: 0 });
    expect(p.milestones.reduce((s: number, m: any) => s + m.amount, 0)).toBeCloseTo(428_000, 2);
  });
  it("มีแผนงานติดตั้ง: ทั้งวิธีเฉพาะเจาะจงและ e-bidding บันทึกฉบับร่างได้", async () => {
    for (const m of ["วิธีเฉพาะเจาะจง", PROCUREMENT_METHODS[0]]) {
      const r = await call(create, { ...form({ planProfile: normalizeProfile({}, "Government"), planOverrides: {}, governmentDetails: { procurementMethod: m } }), asDraft: true });
      expect(r.code, JSON.stringify(r)).toBe(200);
      expect((await doc(r.projectId)).plan.tasks.length).toBeGreaterThan(5);
    }
  });
});
