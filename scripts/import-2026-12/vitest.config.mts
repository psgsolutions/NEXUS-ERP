// ชุดอัปเดตสินค้า InterLink 2026-12 (แตะฐานข้อมูลจริง ผ่าน API ของ dev server :3000) — ไม่อยู่ใน npm test
// ใช้: UPD_STEP=<ขั้น> npx vitest run --config scripts/import-2026-12/vitest.config.mts interlink
import path from "node:path";
const R = (process.env.NEXUS_ROOT || "D:/NEXUS-ERP").replace(/\\/g, "/");
export default {
  root: R,
  resolve: { alias: { "@": path.resolve(R, "src") } },
  test: { globals: true, dir: path.resolve(R, "scripts/import-2026-12"), include: ["*.test.ts"], environment: "node", testTimeout: 0, hookTimeout: 120000, fileParallelism: false },
};
