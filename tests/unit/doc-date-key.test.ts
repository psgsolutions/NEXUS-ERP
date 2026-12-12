import { describe, expect, it } from "vitest";
import { docDateKey } from "@/lib/datetime";

describe("docDateKey", () => {
  it("เวลาหลังเที่ยงคืนของไทย ไม่ถอยเป็นวันก่อนหน้าแบบ UTC", () => {
    const ms = Date.parse("2026-12-12T01:30:00+07:00");
    expect(docDateKey({ seconds: ms / 1000 })).toBe("2026-12-12");
    expect(docDateKey(new Date(ms))).toBe("2026-12-12");
    expect(docDateKey("2026-12-11T18:30:00.000Z")).toBe("2026-12-12");
    expect(docDateKey("2026-12-11T18:30:00.000Z", "UTC")).toBe("2026-12-11");
  });

  it("วันที่ที่ผู้ใช้กรอก คืนตามเดิมทุกเขตเวลา", () => {
    expect(docDateKey("2026-12-12", "America/New_York")).toBe("2026-12-12");
    expect(docDateKey("2026-12-12T00:00:00", "America/New_York")).toBe("2026-12-12");
  });

  it("ค่าว่างหรืออ่านไม่ได้ คืนข้อความว่าง", () => {
    for (const v of [null, undefined, "", {}]) expect(docDateKey(v)).toBe("");
  });
});
