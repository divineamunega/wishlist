import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countElements, createList, get, listCount, post, setClock, TEST_NOW, validList } from "./helpers";

beforeEach(() => setClock(TEST_NOW));
afterEach(() => vi.restoreAllMocks());

const everyHeader = (response: Response) => [...response.headers].map(([name, value]) => `${name}: ${value}`).join("\n");
const codePattern = /^[A-Za-z0-9_-]{22,}$/; // 22 characters of base64url hold 132 bits, so at least 128

describe("link codes (rule 3)", () => {
  it("are long enough for 128 bits, in a form that is safe inside a link", async () => {
    const { privateCode, shareCode } = await createList();
    expect(privateCode).toMatch(codePattern);
    expect(shareCode).toMatch(codePattern);
  });

  it("are all different, and the two on a list are unrelated", async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const { privateCode, shareCode } = await createList();
      expect(privateCode).not.toContain(shareCode);
      expect(shareCode).not.toContain(privateCode);
      seen.add(privateCode).add(shareCode);
    }
    expect(seen.size).toBe(50);
  });

  it("do not come from Math.random, which is not secure", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const first = await createList();
    const second = await createList();
    expect(new Set([first.privateCode, first.shareCode, second.privateCode, second.shareCode]).size).toBe(4);
  });
});

describe("the share page never reveals the private link (rule 3)", () => {
  it("has no sign of the private code in its HTML, headers or cookies", async () => {
    const { privateCode, sharePath } = await createList();
    const response = await get(sharePath);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain(privateCode);
    expect(everyHeader(response)).not.toContain(privateCode);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("referrer-policy") ?? "").not.toContain(privateCode);
  });

  it("does not even point to the manage page", async () => {
    const { sharePath } = await createList();
    expect(await (await get(sharePath)).text()).not.toContain("/manage/");
  });

  it("is not changed by a visitor who asks for it with the private code in odd places", async () => {
    const { privateCode, sharePath } = await createList();
    const response = await get(`${sharePath}?code=${privateCode}`, { headers: { referer: `https://example.com/manage/${privateCode}`, cookie: `code=${privateCode}` } });
    expect(await response.text()).not.toContain(privateCode);
    expect(everyHeader(response)).not.toContain(privateCode);
  });
});

describe("the two links open different things (rule 3)", () => {
  it("does not open the manage page with the share code", async () => {
    const { shareCode } = await createList();
    const response = await get(`/manage/${shareCode}`);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("This list no longer exists.");
  });

  it("does not open the share page with the private code", async () => {
    const { privateCode } = await createList();
    const response = await get(`/share/${privateCode}`);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("This list no longer exists.");
  });

  it("does not open a list from the start of its code", async () => {
    const { privateCode, shareCode } = await createList();
    expect((await get(`/manage/${privateCode.slice(0, 21)}`)).status).toBe(404);
    expect((await get(`/share/${shareCode.slice(0, 21)}`)).status).toBe(404);
    expect((await get(`/manage/${privateCode.toLowerCase() === privateCode ? privateCode.toUpperCase() : privateCode.toLowerCase()}`)).status).toBe(404);
  });
});

describe("a link that goes nowhere (rule 8)", () => {
  const unknown = "A".repeat(22);
  const odd = ["x", "1", "%00", "..%2F..", "' OR 1=1 --", "%E2%82%A6", "a".repeat(3000)];

  for (const kind of ["share", "manage"]) {
    it(`says "This list no longer exists." with status 404 on a ${kind} link`, async () => {
      for (const code of [unknown, ...odd]) {
        const response = await get(`/${kind}/${code}`);
        expect(response.status, code.slice(0, 20)).toBe(404);
        expect(await response.text()).toContain("This list no longer exists.");
      }
    });
  }

  it("gives the same answer for a code that never existed as for one that does not match", async () => {
    const { shareCode } = await createList();
    const wrong = await get(`/manage/${shareCode}`);
    const never = await get(`/manage/${unknown}`);
    expect(await wrong.text()).toBe(await never.text());
  });
});

describe("private pages (builder notes)", () => {
  const privateHeaders = { "referrer-policy": "same-origin", "x-robots-tag": "noindex", "cache-control": "no-store" };

  it("send the privacy headers on the manage page", async () => {
    const { privatePath } = await createList();
    const response = await get(privatePath);
    for (const [name, value] of Object.entries(privateHeaders)) {
      expect(response.headers.get(name), name).toBe(value);
    }
  });

  it("send the privacy headers on the redirect that carries the private link", async () => {
    const response = await post("/", validList);
    expect(response.status).toBe(303);
    for (const [name, value] of Object.entries(privateHeaders)) {
      expect(response.headers.get(name), name).toBe(value);
    }
  });

  it("send the privacy headers on a manage link that goes nowhere", async () => {
    const response = await get(`/manage/${"A".repeat(22)}`);
    for (const [name, value] of Object.entries(privateHeaders)) {
      expect(response.headers.get(name), name).toBe(value);
    }
  });

  it("explain themselves when the database breaks, keep the privacy headers, and log no private code", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    const { privateCode, privatePath, sharePath } = await createList();
    await env.DB.prepare("DROP TABLE lists").run();
    for (const response of [await get(privatePath), await get(sharePath), await post("/", validList)]) {
      expect(response.status).toBe(500);
      const html = await response.text();
      expect(html).toContain("Something went wrong.");
      expect(html).not.toContain("SQLITE");
      expect(html).not.toContain(privateCode);
      for (const [name, value] of Object.entries(privateHeaders)) {
        expect(response.headers.get(name), name).toBe(value);
      }
    }
    expect(logs.flatMap((spy) => spy.mock.calls.flat().map(String)).join("\n")).not.toContain(privateCode);
  });

  it("set no cookies", async () => {
    const { privatePath } = await createList();
    expect((await get(privatePath)).headers.get("set-cookie")).toBeNull();
  });

  it("are never written to the logs", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level));
    const { privateCode, privatePath } = await createList();
    await get(privatePath);
    await get(`/manage/${"A".repeat(22)}`);
    const everything = logs.flatMap((spy) => spy.mock.calls.flat().map(String)).join("\n");
    expect(everything).not.toContain(privateCode);
  });
});

describe("what the owner types is shown as text and never run", () => {
  const tricky = {
    first_name: "<b>Ada</b>",
    event: '<script>alert("hi")</script> & <img src=x onerror=alert(1)>',
    event_date: "2031-06-01",
  };

  it("on the manage page, the share page and the page titles", async () => {
    const { manageHtml, sharePath } = await createList(tricky);
    const shareHtml = await (await get(sharePath)).text();
    for (const html of [manageHtml, shareHtml]) {
      // Read the way a browser reads it, the page has no <b>, <script> or <img> in it.
      expect(await countElements(html, ["b", "script", "img"])).toBe(0);
      expect(html).toContain("&lt;b&gt;Ada&lt;/b&gt;");
      expect(html).toContain("&lt;script&gt;alert(&quot;hi&quot;)&lt;/script&gt; &amp; &lt;img src=x onerror=alert(1)&gt;");
      expect(/<title>[^<]*<\/title>/.test(html)).toBe(true);
    }
  });
});

describe("forms from other websites (builder notes)", () => {
  it("refuses a form sent from another website, and saves nothing", async () => {
    const response = await post("/", validList, { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    expect(response.status).toBe(403);
    expect(await listCount()).toBe(0);
  });

  it("refuses it when only the Origin header says it came from elsewhere", async () => {
    const response = await post("/", validList, { origin: "https://evil.example", "sec-fetch-site": "" });
    expect(response.status).toBe(403);
    expect(await listCount()).toBe(0);
  });

  it("refuses it when only Sec-Fetch-Site says so", async () => {
    for (const site of ["cross-site", "same-site"]) {
      const response = await post("/", validList, { "sec-fetch-site": site });
      expect(response.status, site).toBe(403);
    }
    expect(await listCount()).toBe(0);
  });

  it("refuses a look-alike address", async () => {
    const response = await post("/", validList, { origin: "https://example.com.evil.example", "sec-fetch-site": "" });
    expect(response.status).toBe(403);
  });

  it("refuses a form from another website that hides where it came from (Origin: null)", async () => {
    for (const site of ["cross-site", ""]) {
      const response = await post("/", validList, { origin: "null", "sec-fetch-site": site });
      expect(response.status, site).toBe(403);
    }
    expect(await listCount()).toBe(0);
  });

  it("accepts the form from an older phone, which sends Origin but not Sec-Fetch-Site", async () => {
    const response = await post("/", validList, { "sec-fetch-site": "" });
    expect(response.status).toBe(303);
  });

  it("accepts the form from this site, even from a page that hides where it came from (Origin: null)", async () => {
    const response = await post("/", validList, { origin: "null", "sec-fetch-site": "same-origin" });
    expect(response.status).toBe(303);
    expect(await listCount()).toBe(1);
  });
});
