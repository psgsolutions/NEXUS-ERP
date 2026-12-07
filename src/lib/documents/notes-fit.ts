/**
 * หมายเหตุในผังลากวาง: กล่องมีความสูงตายตัว ข้อความที่เกินกรอบเคยถูกตัดทิ้งเงียบ ๆ (ขอบเขตงาน ข้อยกเว้น การรับประกันหาย)
 * จึงแบ่งตามบรรทัด: ส่วนที่พออยู่ในกล่อง ที่เหลือไปหน้าแนบท้าย
 * ประมาณความสูงแบบเผื่อไว้ (ย้ายไปแนบท้ายเร็วกว่าจำเป็นได้ แต่ต้องไม่มีข้อความหาย)
 */
import { textWidth } from "./design";

export const NOTES_MORE = "(ต่อในเอกสารแนบท้าย)";

export interface NotesBox { width: number; height: number; fontSize: number; lineHeight: number; gap?: number }

/** จำนวนบรรทัดที่พิมพ์จริงของข้อความหนึ่งบรรทัด (เผื่อการตัดคำ 10%) */
const rowsOf = (line: string, b: NotesBox) => Math.max(1, Math.ceil(textWidth(line, b.fontSize) / Math.max(1, b.width * 0.9)));

export function splitNotes(notes: string[], box: NotesBox): { fit: string[]; overflow: string[] } {
  const lh = box.fontSize * box.lineHeight, gap = box.gap ?? 2;
  const heights = notes.map((n) => n.split("\n").map((l) => rowsOf(l, box) * lh));
  const total = heights.reduce((s, hs) => s + hs.reduce((a, h) => a + h, 0), 0) + gap * Math.max(0, notes.length - 1);
  if (total <= box.height) return { fit: notes, overflow: [] };

  let left = box.height - lh - gap; // เหลือที่ไว้บอกว่ามีต่อ
  const fit: string[] = [], overflow: string[] = [];
  notes.forEach((note, i) => {
    const lines = note.split("\n");
    if (overflow.length) { overflow.push(note); return; }
    let used = fit.length ? gap : 0, take = 0;
    while (take < lines.length && used + heights[i][take] <= left) used += heights[i][take++];
    // หัวข้อ ("ขอบเขตงาน:") ไม่ทิ้งไว้ท้ายกล่องโดยไม่มีเนื้อหา
    if (take > 0 && take < lines.length && lines[take - 1].trimEnd().endsWith(":")) take--;
    if (take === lines.length) { fit.push(note); left -= used; return; }
    if (take > 0) fit.push(lines.slice(0, take).join("\n"));
    const head = take > 0 && lines[0].trimEnd().endsWith(":") ? `${lines[0].trimEnd().slice(0, -1)} (ต่อ):\n` : "";
    overflow.push(head + lines.slice(take).join("\n"));
  });
  return { fit: [...fit, NOTES_MORE], overflow };
}
