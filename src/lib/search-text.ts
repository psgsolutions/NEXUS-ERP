/**
 * ค้นหาหลายคำ (ผู้ใช้สั่ง 2026-12-19): เว้นวรรค = อีกคำหนึ่งที่ต้องเจอด้วย
 * "สาย panduit 305" เจอแถวที่มีครบทั้งสามคำ จะอยู่คนละช่องหรือสลับลำดับกันก็ได้ ไม่สนตัวพิมพ์เล็กใหญ่
 * ไม่สนช่องว่างและเครื่องหมายในคำ: "cat6" เจอ "Cat 6", "CAT.6" (แบบเดียวกับการค้นแคตตาล็อกผู้ขาย)
 */
const norm = (v: unknown) => String(v ?? "").normalize("NFC").toLowerCase();

const compact = (s: string) => s.replace(/[\s\-_/.(),:]+/g, "");

/** คำค้นแต่ละคำ (ตัดช่องว่างซ้ำและคำซ้ำ) */
export const searchWords = (query: unknown): string[] => [...new Set(norm(query).split(/\s+/).filter(Boolean))];

/** เตรียมคำค้นครั้งเดียวแล้วใช้กับทุกแถว: rows.filter((r) => hit(r.name, r.sku)) · ไม่พิมพ์อะไร = ผ่านทุกแถว */
export function searchMatcher(query: unknown): (...fields: unknown[]) => boolean {
  const words = searchWords(query);
  if (!words.length) return () => true;
  const short = words.map(compact);
  return (...fields) => {
    // คั่นช่องด้วยขึ้นบรรทัดใหม่ คำค้นไม่มีช่องว่างอยู่แล้ว จึงไม่เจอคำที่เกิดจากการต่อสองช่องเข้าด้วยกัน
    const parts = fields.flat(2).map(norm);
    const text = parts.join("\n"), tight = parts.map(compact).join("\n");
    return words.every((w, i) => text.includes(w) || (short[i].length >= 2 && tight.includes(short[i])));
  };
}

/** ตรวจแถวเดียว · หลายแถวใช้ searchMatcher จะเร็วกว่า */
export const matchesSearch = (query: unknown, ...fields: unknown[]): boolean => searchMatcher(query)(...fields);
