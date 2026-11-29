import { describe, expect, it } from "vitest";
import {
  addDays, addMonths, dateKeyIn, DEFAULT_TIMEZONE, isValidTimeZone, monthKeyIn, safeTimeZone, startOfDayMs,
  thisMonthIn, timeIn, timeZoneOffsetMs, todayIn, toMillis, zonedIso, zonedParts,
} from "@/lib/datetime";
import {
  displayYear, formatAmount, formatCurrency, resolveCompanySettings, THAI_DEFAULTS, validateCompanySettingsPatch,
} from "@/lib/company-settings";

// สูตรเดิมที่ฝังในโค้ด — เวลาไทยต้องได้ผลตรงกันทุกตัวอักษร
const legacyIso = (ms: number) => new Date(ms + 7 * 3600e3).toISOString();

// timestamp สุ่มแบบกำหนดได้ (LCG) ช่วง 1971–2099 + จุดขอบวัน/เดือน/ปีตามเวลาไทย
function sampleTimestamps(): number[] {
  const out: number[] = [];
  let seed = 20261129;
  for (let i = 0; i < 3000; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    out.push(Math.floor(3.2e10 + (seed / 2147483648) * 4.07e12));
  }
  for (const d of ["2026-12-31", "2027-01-01", "2024-02-29", "2026-03-01", "2025-06-30"]) {
    const midnightBkk = Date.parse(`${d}T00:00:00+07:00`);
    out.push(midnightBkk - 1, midnightBkk, midnightBkk + 1, midnightBkk - 7 * 3600e3);
  }
  return out;
}

describe("datetime: เวลาไทยตรงกับสูตรเดิม (+7 ชม.)", () => {
  const samples = sampleTimestamps();

  it("dateKeyIn / monthKeyIn / timeIn / zonedIso", () => {
    for (const ms of samples) {
      const iso = legacyIso(ms);
      expect(zonedIso(ms)).toBe(iso);
      expect(dateKeyIn(ms)).toBe(iso.slice(0, 10));
      expect(monthKeyIn(ms)).toBe(iso.slice(0, 7));
      expect(timeIn(ms)).toBe(iso.slice(11, 16));
      expect(dateKeyIn(ms, "Asia/Bangkok")).toBe(iso.slice(0, 10));
    }
  });

  it("todayIn / thisMonthIn ใช้เวลาไทยเป็นค่าเริ่มต้น", () => {
    const now = Date.parse("2026-11-29T17:30:00Z"); // 30 พ.ย. 00:30 เวลาไทย
    expect(todayIn(undefined, now)).toBe("2026-11-30");
    expect(thisMonthIn(undefined, now)).toBe("2026-11");
    expect(todayIn("UTC", now)).toBe("2026-11-29");
    expect(DEFAULT_TIMEZONE).toBe("Asia/Bangkok");
  });

  it("startOfDayMs = new Date(d + 'T00:00:00+07:00')", () => {
    for (const d of ["2026-01-01", "2026-11-29", "2024-02-29", "1999-12-31"]) {
      expect(startOfDayMs(d)).toBe(Date.parse(`${d}T00:00:00+07:00`));
    }
    expect(Number.isNaN(startOfDayMs("bad"))).toBe(true);
  });

  it("zonedParts ตรงกับ getUTC* ของเวลาที่เลื่อนแล้ว", () => {
    const ms = Date.parse("2026-12-31T18:05:00Z");
    expect(zonedParts(ms)).toEqual({ year: 2027, month: 1, day: 1, hour: 1, minute: 5 });
    expect(zonedParts("ไม่ใช่วันที่")).toBeNull();
  });
});

describe("datetime: เขตเวลาอื่น", () => {
  it("Asia/Singapore +8 และ America/New_York ตามเวลาออมแสง", () => {
    const ms = Date.parse("2026-07-01T16:30:00Z");
    expect(timeZoneOffsetMs(ms, "Asia/Singapore")).toBe(8 * 3600e3);
    expect(dateKeyIn(ms, "Asia/Singapore")).toBe("2026-07-02");
    expect(timeZoneOffsetMs(ms, "America/New_York")).toBe(-4 * 3600e3); // EDT
    expect(timeZoneOffsetMs(Date.parse("2026-01-15T12:00:00Z"), "America/New_York")).toBe(-5 * 3600e3); // EST
  });

  it("startOfDayMs ถูกต้องในวันเปลี่ยนเวลาออมแสง (Europe/London 29 มี.ค. 2026)", () => {
    expect(startOfDayMs("2026-03-29", "Europe/London")).toBe(Date.parse("2026-03-29T00:00:00Z"));
    expect(startOfDayMs("2026-03-30", "Europe/London")).toBe(Date.parse("2026-03-29T23:00:00Z"));
  });

  it("เขตเวลาไม่ถูกต้อง → เวลาไทย", () => {
    expect(isValidTimeZone("Mars/Base")).toBe(false);
    expect(isValidTimeZone("+07:00")).toBe(false);
    expect(safeTimeZone("")).toBe("Asia/Bangkok");
    const ms = Date.parse("2026-11-29T20:00:00Z");
    expect(dateKeyIn(ms, "Mars/Base")).toBe(legacyIso(ms).slice(0, 10));
  });
});

describe("datetime: แปลงค่าและบวกวัน", () => {
  it("toMillis รองรับ Date, ms, Timestamp, ISO", () => {
    const ms = 1_764_400_000_000;
    expect(toMillis(ms)).toBe(ms);
    expect(toMillis(new Date(ms))).toBe(ms);
    expect(toMillis({ seconds: ms / 1000 })).toBe(ms);
    expect(toMillis({ _seconds: ms / 1000 })).toBe(ms);
    expect(toMillis({ toMillis: () => ms })).toBe(ms);
    expect(toMillis({ toDate: () => new Date(ms) })).toBe(ms);
    expect(toMillis(new Date(ms).toISOString())).toBe(ms);
    expect(Number.isNaN(toMillis(null))).toBe(true);
    expect(dateKeyIn(null)).toBe("");
  });

  it("addDays / addMonths ข้ามเดือน ปี และปีอธิกสุรทิน", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(addDays("2026-11-29", 30)).toBe("2026-12-29");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-11", 2)).toBe("2027-01");
    expect(addDays("x", 1)).toBe("");
  });
});

describe("company-settings: ค่าเริ่มต้นไทย", () => {
  it("ไม่มีค่า / ข้อมูลเก่า → ค่าไทยทั้งหมด", () => {
    const expected = { timezone: "Asia/Bangkok", currency: "THB", locale: "th-TH", calendar: "buddhist", vatRate: 7, whtRates: [0, 1, 2, 3, 5] };
    expect(resolveCompanySettings(undefined)).toEqual(expected);
    expect(resolveCompanySettings({ name: "บริษัท ก", settings: { costMethod: "FIFO" } })).toEqual(expected);
    expect(resolveCompanySettings({ settings: { timezone: "+07:00", currency: "baht", vatRate: "7", whtRates: [] } })).toEqual(expected);
  });

  it("รับทั้งเอกสารบริษัทและก้อน settings", () => {
    const sg = { timezone: "Asia/Singapore", currency: "SGD", locale: "en-SG", calendar: "gregorian", vatRate: 9, whtRates: [15, 0, 10, 10] };
    const want = { ...sg, whtRates: [0, 10, 15] };
    expect(resolveCompanySettings({ settings: sg })).toEqual(want);
    expect(resolveCompanySettings(sg)).toEqual(want);
  });

  it("คืนสำเนา ไม่แก้ THAI_DEFAULTS", () => {
    const s = resolveCompanySettings(null);
    s.whtRates.push(99);
    expect(THAI_DEFAULTS.whtRates).toEqual([0, 1, 2, 3, 5]);
  });

  it("validateCompanySettingsPatch ตรวจเฉพาะช่องที่ส่งมา", () => {
    expect(validateCompanySettingsPatch({ timezone: "Asia/Tokyo", vatRate: 10, other: 1 })).toEqual({ value: { timezone: "Asia/Tokyo", vatRate: 10 }, errors: {} });
    const bad = validateCompanySettingsPatch({ timezone: "x", currency: "XYZW", locale: "??", calendar: "lunar", vatRate: 7.125, whtRates: [-1] });
    expect(bad.value).toEqual({});
    expect(Object.keys(bad.errors).sort()).toEqual(["calendar", "currency", "locale", "timezone", "vatRate", "whtRates"]);
    expect(validateCompanySettingsPatch({ vatRate: 1.5 }).value).toEqual({ vatRate: 1.5 });
  });
});

describe("company-settings: รูปแบบตัวเลข", () => {
  it("formatAmount ค่าเริ่มต้น = toLocaleString('th-TH') แบบเดิม", () => {
    for (const n of [0, 1234.5, -99.999, 1e9, "12.345"]) {
      expect(formatAmount(n)).toBe((Number(n) || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    }
    expect(formatAmount(1234.5)).toBe("1,234.50");
  });

  it("formatCurrency ตามสกุลเงิน", () => {
    expect(formatCurrency(1234.5)).toBe((1234.5).toLocaleString("th-TH", { style: "currency", currency: "THB", minimumFractionDigits: 2 }));
    expect(formatCurrency(1234.5, { locale: "en-US", currency: "USD" })).toBe("$1,234.50");
  });

  it("displayYear พ.ศ./ค.ศ.", () => {
    expect(displayYear(2026)).toBe(2569);
    expect(displayYear(2026, "gregorian")).toBe(2026);
  });
});

describe("helper เดิมใน src/lib ที่ย้ายมาใช้ datetime.ts", async () => {
  const { periodOf } = await import("@/lib/period");
  const { toDateStr } = await import("@/lib/documents/format");
  const { lotAgeDays } = await import("@/lib/stock-lots");
  const { bkkParts } = await import("@/lib/hr");
  const { lastMonthKeys } = await import("@/lib/dashboard-metrics");
  const ms = Date.parse("2026-11-30T17:10:00Z"); // 1 ธ.ค. 2569 00:10 เวลาไทย

  it("ค่าเริ่มต้นยังเป็นเวลาไทย", () => {
    expect(periodOf(new Date(ms))).toEqual({ year: 2026, month: 12 });
    expect(toDateStr({ seconds: ms / 1000 })).toBe("2026-12-01");
    expect(bkkParts(ms)).toEqual({ date: "2026-12-01", time: "00:10" });
    expect(lastMonthKeys(2, ms)).toEqual(["2026-11", "2026-12"]);
    expect(lotAgeDays("2026-11-30", new Date(ms))).toBe(1);
  });

  it("รับเขตเวลาของบริษัทได้", () => {
    expect(periodOf(new Date(ms), "UTC")).toEqual({ year: 2026, month: 11 });
    expect(toDateStr(new Date(ms), "Europe/London")).toBe("2026-11-30");
    expect(bkkParts(ms, "Asia/Tokyo")).toEqual({ date: "2026-12-01", time: "02:10" });
    expect(lastMonthKeys(1, ms, "UTC")).toEqual(["2026-11"]);
  });
});
