import { describe, expect, it } from "vitest";
import React from "react";
import path from "node:path";
import { renderToBuffer } from "@react-pdf/renderer";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { FreeLayoutDocument } from "@/lib/pdf/FreeLayoutDocument";
import { registerDocumentFonts } from "@/lib/pdf/StandardDocument";
import { sampleModelFor } from "@/lib/documents/build";
import { A4, defaultFreeLayout, normalizeDesign } from "@/lib/documents/design";
import { NOTES_MORE, splitNotes } from "@/lib/documents/notes-fit";

const BOX = { width: 280, height: 60, fontSize: 9, lineHeight: 1.35 };
const SCOPE = ["ขอบเขตงาน:", "งานไฟเบอร์ออปติก", ...Array.from({ length: 12 }, (_, i) => `${i + 1}. ติดตั้งและทดสอบสายไฟเบอร์ทุก core พร้อมส่งรายงานผลการทดสอบ ข้อกำหนดที่ ${i + 1}`)].join("\n");
const NOTES = [SCOPE, "ข้อยกเว้น: งานโยธาและค่าธรรมเนียมการไฟฟ้า", "การรับประกัน: รับประกันผลงาน 1 ปี"];
const squash = (s: string) => s.replace(/\s+/g, "").replace(/ํา/g, "ำ");

describe("แบ่งหมายเหตุที่ยาวเกินกล่อง", () => {
  it("ข้อความสั้นอยู่ในกล่องครบ ไม่มีหน้าแนบ", () => {
    expect(splitNotes(["กำหนดส่งมอบ: ภายใน 30 วัน"], BOX)).toEqual({ fit: ["กำหนดส่งมอบ: ภายใน 30 วัน"], overflow: [] });
  });
  it("ข้อความยาว: ในกล่อง + แนบท้าย รวมกันครบทุกบรรทัดตามลำดับ", () => {
    const { fit, overflow } = splitNotes(NOTES, BOX);
    expect(fit.at(-1)).toBe(NOTES_MORE);
    const lines = [...fit.slice(0, -1), ...overflow].flatMap((n) => n.split("\n")).filter((l) => l !== "ขอบเขตงาน (ต่อ):");
    expect(lines).toEqual(NOTES.flatMap((n) => n.split("\n")));
    expect(overflow[0].startsWith("ขอบเขตงาน (ต่อ):")).toBe(true);
  });
  it("กล่องเตี้ยมาก: ย้ายทั้งหมดไปแนบท้าย", () => {
    expect(splitNotes(NOTES, { ...BOX, height: 14 })).toEqual({ fit: [NOTES_MORE], overflow: NOTES });
  });
  it("PDF จริง: ทุกบรรทัดหน้าแรกอยู่ในกรอบ และส่วนที่เหลืออยู่หน้าแนบท้ายครบ", async () => {
    const layout = defaultFreeLayout("quotation");
    const box = layout.blocks.find((b) => b.kind === "notes")!;
    const design = normalizeDesign({ perDoc: { quotation: { free: { ...layout, enabled: true } } } });
    const seller = { name: "บริษัท ทดสอบ จำกัด", taxId: "0105555555555", branchCode: "00000", address: "1 ถนนทดสอบ", design } as any;
    const doc = { ...sampleModelFor("quotation", seller, "2026-12-04"), notes: NOTES };
    registerDocumentFonts(path.join(process.cwd(), "public"));
    const buf = await renderToBuffer(React.createElement(FreeLayoutDocument, { doc }) as any);
    const pdf = await getDocument({ data: new Uint8Array(buf), useSystemFonts: false }).promise;
    expect(pdf.numPages).toBe(2);
    const page = async (n: number) => (await (await pdf.getPage(n)).getTextContent()).items as any[];
    const first = await page(1), second = await page(2);
    // บรรทัดข้อกำหนดที่พิมพ์ในหน้าแรกต้องอยู่เหนือขอบล่างของกล่อง
    for (const i of first.filter((x) => /ข้อก|core/.test(x.str))) expect(A4.h - i.transform[5], i.str).toBeLessThanOrEqual(box.y + box.h);
    const all = squash([...first, ...second].map((x) => x.str).join(""));
    for (let n = 1; n <= 12; n++) expect(all, `ข้อ ${n}`).toContain(squash(`ข้อกำหนดที่ ${n}`));
    const tail = squash(second.map((x) => x.str).join(""));
    expect(tail).toContain(squash("ข้อยกเว้น: งานโยธา"));
    expect(tail).toContain(squash("รับประกันผลงาน 1 ปี"));
  }, 60000);
});
