import { describe, expect, it } from "vitest";
import { counterId, formatId } from "@/lib/sequence-engine";
import * as sequenceServer from "@/lib/sequence-server";

describe("sequence-engine: counterId / formatId และแยกจาก firebase-client", () => {
  const yy = new Date().getFullYear().toString().slice(-2);

  it("สร้าง counterId ตามประเภทและบริษัท (SKU แยกหมวดไม่รีเซ็ตปี · CRM รวมกับ CUS)", () => {
    expect(counterId("INV", "comp_1")).toBe(`comp_1_INV-${yy}`);
    expect(counterId("CRM", "comp_1")).toBe(`comp_1_CUS-${yy}`);
    expect(counterId("CUS", "comp_1")).toBe(`comp_1_CUS-${yy}`);
    expect(counterId("SKU", "comp_1", "CCTV")).toBe("comp_1_SKU-CCT");
    expect(counterId("SKU", "comp_1", "กล้องวงจรปิด")).toBe("comp_1_SKU-KLA");
    expect(counterId("SKU", "comp_1")).toBe("comp_1_SKU-GEN");
  });

  it("จัดรูปแบบเลขเอกสารตามประเภท (PRJ, SKU, COMP, CRM/CUS, อื่นๆ)", () => {
    expect(formatId("PRJ", 7, "LAN")).toBe(`PRJ-${yy}-LAN-0007`);
    expect(formatId("SKU", 12, "NET")).toBe("SKU-NET-00012");
    expect(formatId("COMP", 3)).toBe(`COMP-${yy}-0003`);
    expect(formatId("CRM", 5)).toBe(`CUS-${yy}-0005`);
    expect(formatId("INV", 42)).toBe(`INV-${yy}-0042`);
  });

  it("sequence-server โหลดได้โดยไม่ดึง firebase-client", () => {
    expect(typeof sequenceServer.nexusSequenceServer).toBe("function");
    expect(typeof sequenceServer.prepareSequence).toBe("function");
    expect(typeof sequenceServer.nextCounterSequence).toBe("function");
    expect(typeof sequenceServer.prepareCounter).toBe("function");
  });
});
