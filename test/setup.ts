import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, vi } from "vitest";

// Every test starts with an empty database that has all the migrations applied,
// so tests never depend on each other or on the order they run in.
beforeEach(async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

// Put the real clock back after any test that moved it, and the real functions back after any
// test that replaced one.
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
