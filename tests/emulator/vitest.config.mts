import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * เทสต์ที่ต้องมี Firestore emulator (ไม่แตะฐานจริง):
 *   npx firebase emulators:exec --only firestore --project demo-nexus "npx vitest run --config tests/emulator/vitest.config.mts"
 */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../../src") } },
  test: { root: path.resolve(import.meta.dirname, "../.."), include: ["tests/emulator/**/*.test.ts"], environment: "node", testTimeout: 30000, hookTimeout: 60000 },
});
