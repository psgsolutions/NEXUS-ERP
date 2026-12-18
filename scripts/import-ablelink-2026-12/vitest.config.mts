// ชุดนำเข้าสินค้า Able Link 2026-12 (แตะฐานข้อมูลจริง ผ่าน API ของ dev server :3000) — ไม่อยู่ใน npm test
// ใช้: ABL_STEP=<ขั้น> npx vitest run --config scripts/import-ablelink-2026-12/vitest.config.mts ablelink
import path from "node:path";
const R = path.resolve(import.meta.dirname, "../.."); // โฟลเดอร์ repo ที่สคริปต์นี้อยู่
export default {
  root: R,
  resolve: { alias: { "@": path.resolve(R, "src") } },
  test: { globals: true, dir: path.resolve(R, "scripts/import-ablelink-2026-12"), include: ["*.test.ts"], environment: "node", testTimeout: 0, hookTimeout: 120000, fileParallelism: false },
};
