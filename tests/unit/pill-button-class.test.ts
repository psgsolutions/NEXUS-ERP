import { describe, expect, it, vi } from "vitest";
import { pillButtonClass } from "@/components/ui/Base";

// Base.tsx ใช้ useChoiceUsage ซึ่งอ่านผู้ใช้ปัจจุบัน · เทสต์นี้ไม่ต้องเปิด Firebase
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({}) }));

describe("pillButtonClass", () => {
  it("ใช้ความสูงกลางของปุ่มเล็กเมื่อไม่ระบุ", () => {
    expect(pillButtonClass()).toContain("h-[var(--control-h-sm)]");
  });

  it("แปลง h-9 / h-12 เป็นค่ากลาง ไม่เหลือความสูงตั้งต้น", () => {
    const md = pillButtonClass("primary", "h-9");
    expect(md).toContain("h-[var(--control-h-md)]");
    expect(md).not.toContain("h-[var(--control-h-sm)]");
    expect(pillButtonClass("glass", "h-12")).toContain("h-[var(--control-h-lg)]");
  });

  it("ปุ่มลบใช้สีโปร่ง ไม่ใช่สีทึบ", () => {
    expect(pillButtonClass("danger").split(" ")).toContain("bg-danger/20");
    expect(pillButtonClass("danger").split(" ")).not.toContain("bg-danger");
  });
});
