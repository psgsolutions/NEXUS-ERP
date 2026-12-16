import { adminDb } from "./firebase-admin";
import { projectCostLines, projectCostState, summarizeCosts, type CostLine } from "./project-costs";

/**
 * ต้นทุนจริงของโครงการจากเอกสารต้นทาง + ยอดสรุปที่เก็บไว้บนเอกสารโครงการ
 *  - costSummary (ยอดรายหมวด จริง/ผูกพัน, at = เวลาเริ่มอ่าน) ให้ตารางรวมโครงการอ่านได้โดยไม่ต้องเปิดเอกสารทุกใบ
 *  - costStaleAt = เวลาที่มีเอกสารต้นทุนเปลี่ยนล่าสุด (markProjectCostStale) → คำนวณใหม่เมื่อมีคนเปิดดู
 */
const WIP_ACCOUNT = "1161-00";
type Costs = { lines: CostLine[]; committed: CostLine[] };

/** null = ไม่พบโครงการใต้บริษัท */
export async function loadProjectCosts(companyId: string, projectDocId: string): Promise<Costs | null> {
  const base = `companies/${companyId}`;
  const ref = adminDb.doc(`${base}/projects/${projectDocId}`);
  const at = Date.now();
  const project = await ref.get();
  if (!project.exists) return null;

  const where = (col: string, field: string, value: string) => adminDb.collection(`${base}/${col}`).where(field, "==", value).get();
  // เอกสารที่ถูกยกเลิก/ลบ (VOID, isDeleted) ไม่นับเป็นต้นทุน
  const live = (d: FirebaseFirestore.QueryDocumentSnapshot) => d.data().isDeleted !== true;
  const [expenses, pos, journals, sos, jobs] = await Promise.all([
    where("expenses", "projectId", projectDocId), where("purchase_orders", "projectId", projectDocId), where("journal_entries", "projectId", projectDocId),
    where("sales_orders", "projectId", projectDocId), where("jobs", "links.projectId", projectDocId),
  ]);

  // ต้นทุนสินค้าที่ตัดจากคลัง (รายการบัญชีอ้างอิงเลขเอกสาร): เบิกตามใบสั่งขาย และวัสดุที่จ่ายให้ช่างตามใบงาน
  const issues = [
    ...sos.docs.filter(live).map((d) => ({ ref: d.id, docNo: String(d.data().documentNo || d.id) })),
    ...jobs.docs.filter((d) => (d.data().equipment || []).some((e: any) => e.kind === "MATERIAL" && Number(e.issuedQty) > 0)).map((d) => ({ ref: String(d.data().jobNo || d.id), docNo: String(d.data().jobNo || d.id) })),
  ];
  // ของที่ลูกค้าคืนเข้าคลังตามใบลดหนี้ของใบกำกับจากใบสั่งขายเหล่านี้ (รายการบัญชีอ้างเลขใบลดหนี้ เครดิตต้นทุนขาย = ต้นทุนลดลง)
  const invoiceIds = Array.from(new Set(sos.docs.filter(live).map((d) => String(d.data().invoiceDocId || "")).filter(Boolean)));
  const notes = (await Promise.all(invoiceIds.map((id) => where("cndn", "invoiceDocId", id)))).flatMap((q) => q.docs);
  issues.push(...notes.filter((d) => d.data().stockReturned === true).map((d) => ({ ref: String(d.data().documentNo || d.id), docNo: String(d.data().documentNo || d.id) })));

  const stockIssueJournals = (await Promise.all(issues.map(async (x) =>
    (await where("journal_entries", "reference", x.ref)).docs.map((j) => ({ soNo: x.docNo, journal: { ...j.data(), id: j.id } }))))).flat();

  const costs = projectCostLines({
    expenses: expenses.docs.filter(live).map((d) => ({ ...d.data(), id: d.id })),
    purchaseOrders: pos.docs.filter(live).map((d) => ({ ...d.data(), id: d.id })),
    siteJournals: journals.docs.map((j) => ({ ...j.data(), id: j.id })).filter((j: any) => (j.items || []).some((l: any) => String(l.accountCode) === WIP_ACCOUNT && (Number(l.debit) || 0) > 0)),
    stockIssueJournals,
  });

  // เก็บยอดสรุปเฉพาะเมื่อยอดเปลี่ยนหรือถึงรอบคำนวณใหม่ · เก็บไม่สำเร็จไม่กระทบการแสดงผล
  const costSummary = summarizeCosts(costs.lines, costs.committed, at);
  const state = projectCostState(project.data(), at);
  if (state.stale || state.key !== projectCostState({ costSummary }, at).key) {
    await ref.update({ costSummary, actualCost: costSummary.actual }).catch((e) => console.error("[PROJECT_COST_SUMMARY]", projectDocId, e));
  }
  return costs;
}

/** เอกสารต้นทุนของโครงการเปลี่ยน → ให้คำนวณยอดสรุปใหม่ · เรียกหลังบันทึกเอกสารหลักสำเร็จ ไม่ทำให้งานหลักล้ม */
export async function markProjectCostStale(companyId: string, projectId: unknown): Promise<void> {
  const id = String(projectId || "").trim();
  if (!companyId || !id || id.includes("/")) return;
  try {
    await adminDb.doc(`companies/${companyId}/projects/${id}`).update({ costStaleAt: Date.now() });
  } catch (e: any) {
    if (e?.code !== 5) console.error("[PROJECT_COST_STALE]", id, e); // 5 = ไม่พบโครงการ (โครงการรุ่นเก่า)
  }
}
