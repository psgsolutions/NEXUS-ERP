import { NextResponse } from "next/server";
import { requireApiUser, authErrorResponse } from "@/lib/api-auth";
import * as admin from "firebase-admin";
import { adminDb } from "@/lib/firebase-admin";
import { auditServer } from "@/services/audit.server";
import { assertPeriodOpen } from "@/lib/period-close-service";
import { sumBaht } from "@/lib/money";

/**
 * [API-SERVER] Work In Progress (WIP) Site Expense & GL Posting API
 * Project: NEXUS ERP (Intelligence OS)
 * Endpoint: POST /api/projects/wip-expense
 */

// ผังบัญชีรูปแบบเดียวกับระบบ (1111-00, 2111-00, ...)
const ACCOUNTS_WIP = {
  WIP_ASSET: { code: "1161-00", name: "งานระหว่างทำ (WIP)" },
  CASH: { code: "1111-00", name: "เงินสด" },
  BANK: { code: "1112-00", name: "เงินฝากธนาคาร" },
  ACCOUNTS_PAYABLE: { code: "2111-00", name: "เจ้าหนี้การค้า" }
};

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { 
      companyId, 
      projectId, 
      amount, 
      paymentMethod = "cash", 
      note = "",
      receiptUrl = "",
      workOrderId = ""
    } = body;
    const apiUser = await requireApiUser(request, companyId);
    const userId = apiUser.email || apiUser.uid;

    // 1. Validations
    if (!companyId) {
      return NextResponse.json(
        { success: false, error: "[Tenant Isolation Violation] companyId is required!" },
        { status: 400 }
      );
    }
    if (!projectId) {
      return NextResponse.json(
        { success: false, error: "[Validation Error] projectId is required!" },
        { status: 400 }
      );
    }
    const expenseAmount = Number(amount);
    if (isNaN(expenseAmount) || expenseAmount <= 0) {
      return NextResponse.json(
        { success: false, error: "[Validation Error] Expense amount must be greater than 0!" },
        { status: 400 }
      );
    }

    const postingDate = new Date().toISOString();

    // 2. Period Lock Check
    await assertPeriodOpen(companyId, postingDate);

    // 3. Determine Credit Account based on Payment Method
    let creditAccount = ACCOUNTS_WIP.CASH;
    if (paymentMethod === "ap") {
      creditAccount = ACCOUNTS_WIP.ACCOUNTS_PAYABLE;
    } else if (paymentMethod === "bank") {
      creditAccount = ACCOUNTS_WIP.BANK;
    }

    // 4. Construct Balanced Double-Entry Journal Lines (Debit = Credit)
    const journalLines = [
      {
        accountCode: ACCOUNTS_WIP.WIP_ASSET.code,
        accountName: ACCOUNTS_WIP.WIP_ASSET.name,
        debit: expenseAmount,
        credit: 0,
        description: `ต้นทุน WIP โครงการ: ${projectId}`
      },
      {
        accountCode: creditAccount.code,
        accountName: creditAccount.name,
        debit: 0,
        credit: expenseAmount,
        description: `ชำระโดย: ${creditAccount.name}`
      }
    ];

    // Double-check Debit === Credit
    const totalDebit = journalLines.reduce((s, l) => s + l.debit, 0);
    const totalCredit = journalLines.reduce((s, l) => s + l.credit, 0);
    if (Math.abs(totalDebit - totalCredit) > 0.001) {
      throw new Error(`[GL Violation] Debit (${totalDebit}) does not equal Credit (${totalCredit})`);
    }

    // Verify project tenant before posting anything (โครงการอยู่ใต้บริษัท; ของเก่าอยู่ที่ root)
    let projectRef = adminDb.collection(`companies/${companyId}/projects`).doc(projectId);
    let projectSnap = await projectRef.get();
    if (!projectSnap.exists) {
      projectRef = adminDb.collection("projects").doc(projectId);
      projectSnap = await projectRef.get();
    }

    let oldActualCost = 0;
    let oldWipValue = 0;

    if (projectSnap.exists && projectSnap.data()?.companyId && projectSnap.data()?.companyId !== companyId) {
      return NextResponse.json(
        { success: false, error: "[Tenant Isolation Violation] project does not belong to this company" },
        { status: 403 }
      );
    }

    // Save Journal Entry (Server-Side)
    const journalDocRef = adminDb.collection(`companies/${companyId}/journal_entries`).doc();
    const journalData = {
      companyId,
      projectId,
      ...(workOrderId ? { workOrderId } : {}),
      date: admin.firestore.FieldValue.serverTimestamp(),
      bookType: "JV",
      description: `[WIP ASSET] บันทึกต้นทุนงานระหว่างก่อสร้าง โครงการ: ${projectId}${note ? ' (' + note + ')' : ''}`,
      reference: `WIP-${projectId}-${Date.now().toString().slice(-4)}`,
      receiptUrl,
      items: journalLines,
      totalDebit,
      totalCredit,
      // รายการอัตโนมัติรอฝ่ายบัญชีอนุมัติลงบัญชี (เหมือน journal อัตโนมัติอื่น ๆ)
      status: "draft",
      createdBy: userId,
      updatedBy: userId,
      isDeleted: false,
      createdAt: postingDate,
      updatedAt: postingDate
    };
    await journalDocRef.set(journalData);

    // 5. Update Project.actualCost and WIP Accumulation in Firestore
    if (projectSnap.exists) {
      const pData = projectSnap.data() || {};
      oldActualCost = pData.actualCost || pData.budgetSummary?.actualCost || 0;
      oldWipValue = pData.wipValue || 0;

      // แสดงผลเท่านั้น (audit log / คำตอบ) · ยอดที่เก็บบวกที่ฐานข้อมูล บันทึกพร้อมกันหลายรายการยอดไม่หาย
      const newActualCost = sumBaht([oldActualCost, expenseAmount]);
      const newWipValue = sumBaht([oldWipValue, expenseAmount]);

      // ไม่แตะ grossProfit/gpPercent: เป็นกำไรตามแผน กำไรคาดการณ์คิดตอนแสดงผล (projectOutlook)
      await projectRef.update({
        actualCost: admin.firestore.FieldValue.increment(expenseAmount),
        wipValue: admin.firestore.FieldValue.increment(expenseAmount),
        costStaleAt: Date.now(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedBy: userId
      });

      // Audit Log Activity
      await auditServer.logUpdate(
        userId,
        companyId,
        "PROJECT_WIP",
        projectId,
        { actualCost: oldActualCost, wipValue: oldWipValue },
        { actualCost: newActualCost, wipValue: newWipValue, journalId: journalDocRef.id }
      );
    }

    return NextResponse.json({
      success: true,
      journalId: journalDocRef.id,
      projectId,
      postedAmount: expenseAmount,
      totalDebit,
      totalCredit,
      updatedActualCost: sumBaht([oldActualCost, expenseAmount])
    });

  } catch (error: any) {
    const authRes = authErrorResponse(error);
    if (authRes) return authRes;
    console.error("[WIP_EXPENSE_POSTING_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to post WIP Expense" },
      { status: 500 }
    );
  }
}
