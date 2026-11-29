// ชุดนำเข้าข้อมูล 2026-11 (แตะฐานข้อมูลจริง ผ่าน API ของ dev server :3000) — ไม่อยู่ใน npm test
// ใช้: IMPORT_STEP=<ขั้น> npx vitest run --config scripts/import-2026-11/vitest.config.mts import
import path from "node:path";
export default {
  root: "D:/NEXUS-ERP",
  resolve: { alias: { "@": path.resolve("D:/NEXUS-ERP/src") } },
  test: { globals: true, dir: "D:/NEXUS-ERP/scripts/import-2026-11", include: ["*.test.ts"], environment: "node", testTimeout: 120000, hookTimeout: 120000, fileParallelism: false },
};
