import { describe, expect, it } from "vitest";
import { authErrorResponse, ApiAuthError, QUOTA_MESSAGE } from "@/lib/api-auth";
import { methodCode } from "@/lib/project-plan";
import { PROCUREMENT_METHODS, procurementMethodNote, suggestedProcurementMethod } from "@/lib/project-templates";

describe("วิธีจัดซื้อตามวงเงิน (รวม VAT)", () => {
  it("ไม่เกิน 5 แสน = เฉพาะเจาะจง · เกิน = e-bidding · ยังไม่รู้วงเงิน = e-bidding", () => {
    expect(methodCode(suggestedProcurementMethod(500_000))).toBe("specific");
    expect(methodCode(suggestedProcurementMethod(500_000.01))).toBe("e-bidding");
    expect(methodCode(suggestedProcurementMethod(0))).toBe("e-bidding");
    for (const a of [0, 1, 9e6]) expect(PROCUREMENT_METHODS).toContain(suggestedProcurementMethod(a));
  });
  it("เตือนเฉพาะเมื่อวิธีไม่เข้ากับวงเงิน", () => {
    for (const a of [0, 300_000, 800_000]) expect(procurementMethodNote(suggestedProcurementMethod(a), a)).toBe("");
    expect(procurementMethodNote("วิธีเฉพาะเจาะจง", 800_000)).toContain("เกิน 500,000");
    expect(procurementMethodNote(PROCUREMENT_METHODS[0], 300_000)).toContain("ใช้วิธีเฉพาะเจาะจงได้");
  });
});

it("โควตาเต็มบอกสาเหตุเป็นภาษาไทย · ข้อผิดพลาดอื่นไม่ถูกกลบ", async () => {
  const r = authErrorResponse(Object.assign(new Error("8 RESOURCE_EXHAUSTED: Quota exceeded."), { code: 8 }))!;
  expect(r.status).toBe(503);
  expect((await r.json()).error).toBe(QUOTA_MESSAGE);
  expect(authErrorResponse(new ApiAuthError(403, "x"))!.status).toBe(403);
  expect(authErrorResponse(new Error("อื่น ๆ"))).toBeNull();
});
