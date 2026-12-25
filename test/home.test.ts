import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

const get = (path = "/", init?: RequestInit) => exports.default.fetch(`https://example.com${path}`, init);

afterEach(() => vi.useRealTimers());

describe("home page", () => {
  it("opens, with the database working behind it", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("<h1>Wishlist</h1>");
    // The page reads the database but must not show anything from it.
    expect(html).not.toContain("schema_version");
  });

  it("uses the clock the test sets", async () => {
    vi.useFakeTimers({ now: new Date("2031-06-01T12:00:00Z") });
    expect(await (await get()).text()).toContain("<footer>&copy; 2031</footer>");
  });

  it("does not let a visitor set the clock", async () => {
    vi.useFakeTimers({ now: new Date("2031-06-01T12:00:00Z") });
    const attempts = [
      get("/?now=2099-01-01T00:00:00Z&time=2099-01-01"),
      get("/", { headers: { "x-now": "2099-01-01", "x-test-now": "2099-01-01", date: "Thu, 01 Jan 2099 00:00:00 GMT" } }),
      get("/", { headers: { cookie: "now=2099-01-01; clock=2099-01-01" } }),
    ];
    for (const html of await Promise.all(attempts.map((r) => r.then((x) => x.text())))) {
      expect(html).toContain("<footer>&copy; 2031</footer>");
      expect(html).not.toContain("2099");
    }
  });
});
