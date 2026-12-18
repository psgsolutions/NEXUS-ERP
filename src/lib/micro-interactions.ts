/**
 * ตรรกะกลางของลูกเล่นตอบสนองการใช้งาน (ไม่ผูกกับ React เพื่อทดสอบได้)
 * หน้าตาอยู่ที่คอมโพเนนต์ใน src/components/ui · หน้าจอเรียกผ่าน hook ใน src/hooks/useMicroInteractions.ts
 */

/** ระยะเวลามาตรฐาน (มิลลิวินาที) */
export const MOTION = { press: 120, bump: 320, done: 1600, hold: 1200, undo: 6000, refreshCooldown: 30_000 } as const;

// ---------- ความแข็งแรงรหัสผ่าน ----------
/** ขั้นต่ำเดียวกับที่ server ตรวจ (src/lib/user-admin.server.ts) */
export const PASSWORD_MIN = 8;
export interface PasswordStrength { score: 0 | 1 | 2 | 3 | 4; label: string; hint: string; acceptable: boolean }
const STRENGTH_LABEL = ["", "อ่อนมาก", "อ่อน", "ปานกลาง", "แข็งแรง"];
const COMMON = /pass(word)?|qwerty|admin|abc|1234|0000|1111|iloveyou|welcome/i;

/** เป็นคำแนะนำเท่านั้น: acceptable คือเงื่อนไขจริงของระบบ (ยาวพอ) ไม่บล็อกรหัสที่คะแนนต่ำ */
export function passwordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: "", hint: "", acceptable: false };
  const acceptable = password.length >= PASSWORD_MIN;
  if (!acceptable) return { score: 1, label: STRENGTH_LABEL[1], hint: `ต้องมีอย่างน้อย ${PASSWORD_MIN} ตัวอักษร`, acceptable };
  const kinds = [/[a-zก-๙]/, /[A-Z]/, /\d/, /[^A-Za-zก-๙\d]/].filter((r) => r.test(password)).length;
  const varied = new Set(password).size >= 6;
  let score = 1 + (kinds >= 2 ? 1 : 0) + (kinds >= 3 || password.length >= 14 ? 1 : 0) + (password.length >= 12 ? 1 : 0);
  if (!varied) score = 1;
  else if (COMMON.test(password)) score = Math.min(score, 2);
  const hint = score >= 4 ? "" : !varied ? "ตัวอักษรซ้ำกันมากไป" : COMMON.test(password) ? "มีคำที่เดาง่าย" : kinds < 3 ? "เพิ่มตัวใหญ่ ตัวเลข หรือสัญลักษณ์" : "ยาว 12 ตัวขึ้นไปจะแข็งแรงกว่า";
  return { score: score as PasswordStrength["score"], label: STRENGTH_LABEL[score], hint, acceptable };
}

// ---------- ปัดแถว / ดึงเพื่อโหลดใหม่ ----------
/** ปัดแนวนอนต้องชัดกว่าแนวตั้งเสมอ ไม่อย่างนั้นถือว่าผู้ใช้กำลังเลื่อนหน้า */
export const isHorizontalDrag = (dx: number, dy: number) => Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5;
export const SWIPE_OPEN = 72;
/** ปล่อยนิ้วแล้วเปิดปุ่มฝั่งไหนค้างไว้ (ปัดแค่เปิดปุ่ม ไม่สั่งงานเอง กันลบโดยไม่ตั้งใจ) */
export const swipeSettle = (dx: number, sides: { left: boolean; right: boolean }): "left" | "right" | null =>
  dx >= SWIPE_OPEN / 2 && sides.left ? "left" : dx <= -SWIPE_OPEN / 2 && sides.right ? "right" : null;
export const swipeOffset = (dx: number, sides: { left: boolean; right: boolean }) =>
  Math.max(sides.right ? -SWIPE_OPEN : 0, Math.min(sides.left ? SWIPE_OPEN : 0, dx));

export const PULL_TRIGGER = 64;
/** ระยะที่แสดงจริง: ยิ่งดึงยิ่งหนืด ไม่เกิน 1.5 เท่าของจุดทำงาน */
export const pullDistance = (dy: number) => (dy <= 0 ? 0 : Math.min(PULL_TRIGGER * 1.5, dy * 0.5));

// ---------- ทำแล้วเลิกทำได้ ----------
export interface UndoItem { id: number; message: string; expiresAt: number }
interface Pending extends UndoItem { key: string; commit: () => void | Promise<void>; undo?: () => void; timer: ReturnType<typeof setTimeout> }

/**
 * หน่วงคำสั่งไว้ให้กด "เลิกทำ" ได้ก่อนส่งจริง: ครบเวลา = commit, เลิกทำ = undo (คืนหน้าจอ) และไม่ส่งอะไรเลย
 * ปิดแท็บก่อนครบเวลา = ยังไม่ได้ทำ (ปลอดภัยกว่า) · commit ล้มเหลว = undo แล้วแจ้ง onError
 * ห้ามใช้กับเงิน ภาษี สต็อก หรือเอกสารที่ออกเลขแล้ว (ใช้กดค้างยืนยันแทน)
 * key (เช่น "portal:<id>") = รายการที่ต้องซ่อนจากรายการทันที: อยู่ใน hidden() จนกว่าจะเลิกทำหรือส่งไม่สำเร็จ
 * ซ่อนต่อแม้เปลี่ยนหน้าหรือโหลดรายการใหม่ระหว่างรอ · สั่งซ้ำด้วย key เดิมที่ซ่อนอยู่ = ไม่ทำอะไร (คืน -1)
 */
export function createUndoQueue(onError: (message: string) => void = () => {}) {
  let items: Pending[] = [];
  let view: UndoItem[] = [];
  let nextId = 1;
  let hidden: ReadonlySet<string> = new Set();
  const setHidden = (key: string, on: boolean) => {
    if (!key || hidden.has(key) === on) return;
    const next = new Set(hidden);
    if (on) next.add(key); else next.delete(key);
    hidden = next;
  };
  const listeners = new Set<() => void>();
  const publish = () => {
    view = items.map(({ id, message, expiresAt }) => ({ id, message, expiresAt }));
    listeners.forEach((l) => l());
  };
  const take = (id: number) => {
    const it = items.find((x) => x.id === id);
    if (!it) return null;
    clearTimeout(it.timer);
    items = items.filter((x) => x.id !== id);
    publish();
    return it;
  };
  const commit = async (id: number) => {
    const it = take(id);
    if (!it) return;
    try { await it.commit(); } catch (e: any) { setHidden(it.key, false); publish(); it.undo?.(); onError(e?.message || "ทำรายการไม่สำเร็จ"); }
  };
  return {
    push(message: string, action: { commit: () => void | Promise<void>; undo?: () => void; key?: string }, ms: number = MOTION.undo) {
      const key = action.key || "";
      if (key && hidden.has(key)) return -1;
      const id = nextId++;
      setHidden(key, true);
      items = [...items, { id, message, expiresAt: Date.now() + ms, ...action, key, timer: setTimeout(() => void commit(id), ms) }];
      publish();
      return id;
    },
    undo(id: number) {
      const it = take(id);
      if (!it) return;
      setHidden(it.key, false);
      publish();
      it.undo?.();
    },
    /** ปิดแถบแจ้ง = ยืนยันทันที */
    commit,
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
    snapshot: () => view,
    hidden: () => hidden,
    setErrorHandler(fn: (message: string) => void) { onError = fn; },
  };
}
export const undoQueue = createUndoQueue();

// ---------- แสดงผลทันที แล้วค่อยบันทึก ----------
/**
 * ใช้ค่าใหม่ทันที บันทึกทีละคำสั่งตามลำดับ ล้มเหลว = กลับเป็นค่าล่าสุดที่บันทึกสำเร็จ
 * กดรัว ๆ ส่งเฉพาะค่าสุดท้าย (ประหยัดการเขียน) · ห้ามใช้กับเงิน ภาษี สต็อก หรือเลขเอกสาร
 */
export function createOptimistic<T>(initial: T, save: (v: T) => Promise<void>, onChange: (s: { value: T; pending: boolean; error: string }) => void) {
  let saved = initial, value = initial, running = false;
  const run = async () => {
    running = true;
    let error = "";
    while (!Object.is(value, saved)) {
      const target = value;
      try { await save(target); saved = target; } catch (e: any) {
        if (!Object.is(value, target)) continue; // มีค่าใหม่กว่าแล้ว ลองส่งค่านั้นแทน
        value = saved;
        error = e?.message || "บันทึกไม่สำเร็จ";
      }
    }
    running = false;
    onChange({ value, pending: false, error });
  };
  return {
    set(v: T) {
      value = v;
      if (Object.is(v, saved) && !running) { onChange({ value, pending: false, error: "" }); return; }
      onChange({ value, pending: true, error: "" });
      if (!running) void run();
    },
    /** ค่าจาก server เปลี่ยนจากที่อื่น: รับเฉพาะตอนไม่มีค่าที่กำลังบันทึก */
    sync(v: T) {
      if (running || Object.is(v, saved)) return;
      saved = v; value = v;
      onChange({ value, pending: false, error: "" });
    },
  };
}
