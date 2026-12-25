import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const built = "./.cloudflare/output/v1/workers/default";

// The tests send requests to the app exactly as `cf build` wrote it, running in
// Cloudflare's own runtime (workerd) with a local database.
// So `npm test` builds first (see package.json).
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: `${built}/bundle/entry.mjs`,
      // Use the same settings as the live app, from cloudflare.config.ts,
      // but never the live database.
      config: true,
      remoteBindings: false,
      miniflare: {
        assets: { directory: `${built}/assets`, binding: "ASSETS" },
        bindings: { TEST_MIGRATIONS: await readD1Migrations("./migrations") },
      },
    })),
  ],
  test: {
    setupFiles: ["./test/setup.ts"],
    // Starting Cloudflare's runtime takes seconds, so the test files share it instead of each
    // starting their own. test/setup.ts empties the database and puts back anything a test
    // replaced, so tests still can't affect each other.
    isolate: false,
  },
});
