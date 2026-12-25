import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// The tests send requests to the app exactly as `cf build` wrote it, running in
// Cloudflare's own runtime (workerd) with a fresh local database each run.
// So `npm test` builds first (see package.json).
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: "./.cloudflare/output/v1/workers/default/bundle/entry.mjs",
      miniflare: {
        compatibilityDate: "2026-12-01",
        compatibilityFlags: ["nodejs_compat"],
        d1Databases: ["DB"],
        bindings: { TEST_MIGRATIONS: await readD1Migrations("./migrations") },
      },
    })),
  ],
  test: { setupFiles: ["./test/apply-migrations.ts"] },
});
