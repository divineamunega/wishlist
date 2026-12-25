import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimCount,
  claimGift,
  claimLinks,
  countElements,
  get,
  giftIds,
  hiddenCode,
  listWithGifts,
  openConfirmation,
  post,
  postRaw,
  sendClaim,
  setClock,
  TEST_NOW,
} from "./helpers";

beforeEach(() => setClock(TEST_NOW));

const privateHeaders = { "referrer-policy": "same-origin", "x-robots-tag": "noindex", "cache-control": "no-store" };
const taken = "Someone just claimed this. Pick another gift.";
const gone = "This gift is no longer on the list.";
const claimGone = "This claim no longer exists.";
const listGone = "This list no longer exists.";
const badForm = "Something went wrong with that claim. Go back to the list and try again.";
const codePattern = /^[A-Za-z0-9_-]{22}$/; // what newCode() makes: 16 random bytes, written in 22 characters
// A code of the right shape, written by hand. It has "-" and "_" in it, which are allowed.
const aGoodCode = "abcDEF123-_xyzABC45678";

const page = async (path: string) => (await get(path)).text();
const everyHeader = (response: Response) => [...response.headers].map(([name, value]) => `${name}: ${value}`).join("\n");
const expectPrivateHeaders = (response: Response) => {
  for (const [name, value] of Object.entries(privateHeaders)) expect(response.headers.get(name), name).toBe(value);
};
// The part of a share page that belongs to one gift: from its <li> to the next.
const giftBlock = (html: string, name: string) => html.split("<li>").find((block) => block.includes(name)) ?? "";
// Deletes a gift the way "removing a gift" (a later ticket) will, so the tests can try claiming it.
const removeGift = (id: number) => env.DB.prepare("DELETE FROM gifts WHERE id = ?").bind(id).run();
const claimedCodes = async () => (await env.DB.prepare("SELECT cancel_code AS code FROM claims").all<{ code: string }>()).results.map((row) => row.code);

describe("the share page marks every gift (rule 1)", () => {
  it("says 'available' for a gift nobody has claimed, with a way to claim it that names the gift", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["Blender", "Kettle"]);
    const html = await page(sharePath);
    expect(giftBlock(html, "Blender")).toContain("Status: available");
    expect(giftBlock(html, "Blender")).toContain(`href="${claimPaths[0]}"`);
    expect(giftBlock(html, "Blender")).toMatch(/>Claim Blender</);
    expect(giftBlock(html, "Kettle")).toContain("Status: available");
    expect(claimPaths).toHaveLength(2);
  });

  it("says 'claimed' in words for a claimed gift and leaves no way to claim it, while the other stays available", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["Blender", "Kettle"]);
    expect((await claimGift(claimPaths[0])).response.status).toBe(303);
    const html = await page(sharePath);
    expect(giftBlock(html, "Blender")).toContain("Status: claimed");
    expect(giftBlock(html, "Blender")).not.toContain("available");
    expect(giftBlock(html, "Blender")).not.toContain("/claim/");
    expect(giftBlock(html, "Kettle")).toContain("Status: available");
    expect(claimLinks(html)).toEqual([claimPaths[1]]);
  });

  it("keeps the gifts in the order they were added after one is claimed", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["First", "Second", "Third"]);
    await claimGift(claimPaths[1]);
    const html = await page(sharePath);
    expect(html.indexOf("First")).toBeLessThan(html.indexOf("Second"));
    expect(html.indexOf("Second")).toBeLessThan(html.indexOf("Third"));
  });

  it("only marks the gifts of the list it belongs to", async () => {
    const ada = await listWithGifts(["Ada's blender"]);
    const chidi = await listWithGifts(["Chidi's kettle"], { first_name: "Chidi" });
    await claimGift(ada.claimPaths[0]);
    expect(await page(ada.sharePath)).toContain("Status: claimed");
    expect(await page(chidi.sharePath)).toContain("Status: available");
  });

  it("asks for no name", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const html = await page(claimPaths[0]);
    // The only field is the hidden code. No text box, so nothing to type.
    expect(await countElements(html, ["input", "textarea", "select"])).toBe(1);
    expect(await hiddenCode(html)).toMatch(codePattern);
  });
});

describe("opening the confirmation page (a GET)", () => {
  it("names the gift, offers one button that sends a form to the same address, and sends the privacy headers", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const response = await get(claimPaths[0]);
    expect(response.status).toBe(200);
    expectPrivateHeaders(response);
    const html = await response.text();
    expect(html).toContain("Blender");
    expect(html).toMatch(/<form[^>]*method="post"[^>]*>/i);
    expect(html).toContain(`action="${claimPaths[0]}"`);
    expect(await countElements(html, ["button"])).toBe(1);
    expect(html).toContain(">Yes, claim Blender<");
  });

  it("has a way back to the list", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["Blender"]);
    expect(await page(claimPaths[0])).toContain(`href="${sharePath}"`);
  });

  it("gets a new random code every time it is opened", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const codes = new Set<string>();
    for (let i = 0; i < 10; i++) codes.add(await openConfirmation(claimPaths[0]));
    expect(codes.size).toBe(10);
    for (const code of codes) expect(code).toMatch(codePattern);
  });

  it("does not use Math.random for the code", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const first = await openConfirmation(claimPaths[0]);
    const second = await openConfirmation(claimPaths[0]);
    expect(first).not.toBe(second);
  });

  it("includes the few lines of script that turn the button off while sending, and turn it on again for the Back button", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const html = await page(claimPaths[0]);
    expect(html).toContain("<script");
    expect(html).toContain("disabled = true");
    expect(html).toContain("pageshow");
    expect(html).toContain("disabled = false");
  });

  it("changes nothing, however many times it is opened (rule 4)", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["Blender", "Kettle"]);
    for (let i = 0; i < 3; i++) {
      await get(claimPaths[0]);
      const head = await get(claimPaths[1], { method: "HEAD" });
      expect(head.status).toBe(200);
      expectPrivateHeaders(head);
      await get(sharePath);
    }
    expect(await claimCount()).toBe(0);
    expect(await page(sharePath)).not.toContain("Status: claimed");
  });

  it("changes nothing when the link is opened with extra text on it, as a chat preview might", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    await get(`${claimPaths[0]}?code=${aGoodCode}`);
    await get(claimPaths[0], { headers: { "user-agent": "WhatsApp/2.23 A", range: "bytes=0-100" } });
    expect(await claimCount()).toBe(0);
  });

  it("says the gift is already claimed, in words that also fit the friend who just claimed it and pressed Back", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["Blender"]);
    await claimGift(claimPaths[0]);
    const response = await get(claimPaths[0]);
    expect(response.status).toBe(409);
    const html = await response.text();
    expect(html).toContain("This gift is already claimed.");
    expect(html).toContain("If you just claimed it, you're all set. If not, pick another gift.");
    expect(html).not.toContain("Someone just claimed this");
    expect(html).toContain(`href="${sharePath}"`);
    expect(await countElements(html, ["form", "button"])).toBe(0);
  });

  it("tells the friend when the gift was removed, with a 404 and a way back", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["Blender"]);
    await removeGift((await giftIds())[0]);
    const response = await get(claimPaths[0]);
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(html).toContain(gone);
    expect(html).toContain(`href="${sharePath}"`);
    expect(await countElements(html, ["form", "button"])).toBe(0);
  });

  it("says the gift is not on the list when it belongs to another list", async () => {
    const ada = await listWithGifts(["Ada's blender"]);
    const chidi = await listWithGifts(["Chidi's kettle"], { first_name: "Chidi" });
    const [adaGift, chidiGift] = await giftIds();
    const response = await get(`${ada.sharePath}/claim/${chidiGift}`);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain(gone);
    // Ada's own gift is fine on Ada's list.
    expect((await get(`${ada.sharePath}/claim/${adaGift}`)).status).toBe(200);
    expect(chidi.claimPaths[0]).toBe(`${chidi.sharePath}/claim/${chidiGift}`);
  });

  it("says the list no longer exists for an unknown share code, with a 404", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const id = claimPaths[0].split("/").pop();
    for (const code of ["unknown", "A".repeat(22), "..%2Fx"]) {
      const response = await get(`/share/${code}/claim/${id}`);
      expect(response.status, code).toBe(404);
      expect(await response.text(), code).toContain(listGone);
    }
  });

  it("says the gift is not on the list for ids that are not gift numbers", async () => {
    const { sharePath } = await listWithGifts(["Blender"]);
    for (const id of ["abc", "-1", "0", "1.5", "01", "1e3", "%201", "99999999999999999999999", "9007199254740993", "NaN", "1%00", "%F0%9F%8E%81"]) {
      const response = await get(`${sharePath}/claim/${id}`);
      expect(response.status, id).toBe(404);
      expect(await response.text(), id).toContain(gone);
    }
  });

  it("is still a 404 when the gift number is left out", async () => {
    const { sharePath } = await listWithGifts(["Blender"]);
    expect((await get(`${sharePath}/claim/`)).status).toBe(404);
    expect((await get(`${sharePath}/claim`)).status).toBe(404);
  });
});

describe("pressing the button (a POST)", () => {
  it("claims the gift, then sends the friend with a 303 to a page addressed by the code in the form, with the privacy headers", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["Blender", "Kettle"]);
    const { code, response } = await claimGift(claimPaths[0]);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/claim/${code}`);
    expectPrivateHeaders(response);
    expect(await claimCount()).toBe(1);
    expect(await claimedCodes()).toEqual([code]);
    expect(await page(sharePath)).toContain("Status: claimed");
  });

  it("needs nothing in the form but the code", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const response = await post(claimPaths[0], { code: aGoodCode });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/claim/${aGoodCode}`);
  });

  it("lets one friend claim several gifts, each with its own cancel code", async () => {
    const { claimPaths } = await listWithGifts(["Blender", "Kettle", "Toaster"]);
    const first = await claimGift(claimPaths[0]);
    const second = await claimGift(claimPaths[1]);
    expect(first.response.status).toBe(303);
    expect(second.response.status).toBe(303);
    expect(first.code).not.toBe(second.code);
    expect(await claimCount()).toBe(2);
  });

  it("sends the friend to a page that says which gift they are getting", async () => {
    const { sharePath, claimPaths } = await listWithGifts(["Blender", "Kettle"]);
    const { response } = await claimGift(claimPaths[1]);
    const next = await get(response.headers.get("location")!);
    expect(next.status).toBe(200);
    expectPrivateHeaders(next);
    const html = await next.text();
    expect(html).toContain("Kettle");
    expect(html).not.toContain("Blender");
    expect(html).toContain(`href="${sharePath}"`);
  });

  it("is refused when another website sent the form, and claims nothing", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const code = await openConfirmation(claimPaths[0]);
    const foreign = [
      { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      { origin: "https://evil.example", "sec-fetch-site": "same-site" },
      { origin: "null", "sec-fetch-site": "cross-site" },
    ];
    for (const headers of foreign) {
      const response = await post(claimPaths[0], { code }, headers);
      expect(response.status, JSON.stringify(headers)).toBe(403);
    }
    expect(await claimCount()).toBe(0);
    expect((await sendClaim(claimPaths[0], code)).status).toBe(303);
  });

  it("answers an unknown share code with 'This list no longer exists.' and claims nothing", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const id = claimPaths[0].split("/").pop();
    const response = await sendClaim(`/share/${"A".repeat(22)}/claim/${id}`, aGoodCode);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain(listGone);
    expect(await claimCount()).toBe(0);
  });

  it("refuses PUT, DELETE and PATCH with a 405 and claims nothing", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    for (const method of ["PUT", "DELETE", "PATCH"]) {
      const response = await get(claimPaths[0], {
        method,
        headers: { origin: "https://example.com", "sec-fetch-site": "same-origin" },
        body: new URLSearchParams({ code: aGoodCode }),
      });
      expect(response.status, method).toBe(405);
    }
    expect(await claimCount()).toBe(0);
  });

  describe("two friends at the same moment (rule 1)", () => {
    it("gives the gift to exactly one of two, and the other gets the message with a 409", async () => {
      const { sharePath, claimPaths } = await listWithGifts(["Blender"]);
      const codes = [await openConfirmation(claimPaths[0]), await openConfirmation(claimPaths[0])];
      const responses = await Promise.all(codes.map((code) => sendClaim(claimPaths[0], code)));
      expect(responses.map((r) => r.status).sort()).toEqual([303, 409]);
      const loser = responses.find((r) => r.status === 409)!;
      expect(await loser.text()).toContain(taken);
      expect(await claimCount()).toBe(1);
      // The winner's code is the one kept, and only that code opens a claim page.
      const winnerIndex = responses.findIndex((r) => r.status === 303);
      expect(await claimedCodes()).toEqual([codes[winnerIndex]]);
      expect((await get(`/claim/${codes[winnerIndex]}`)).status).toBe(200);
      expect((await get(`/claim/${codes[1 - winnerIndex]}`)).status).toBe(404);
      expect(await page(sharePath)).toContain("Status: claimed");
    });

    it("gives the gift to exactly one of ten, and the other nine get the message", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      const codes = await Promise.all(Array.from({ length: 10 }, () => openConfirmation(claimPaths[0])));
      const responses = await Promise.all(codes.map((code) => sendClaim(claimPaths[0], code)));
      const statuses = responses.map((r) => r.status);
      expect(statuses.filter((s) => s === 303)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(9);
      for (const loser of responses.filter((r) => r.status === 409)) expect(await loser.text()).toContain(taken);
      expect(await claimCount()).toBe(1);
    });

    it("lets friends who claim different gifts at the same moment both succeed", async () => {
      const { claimPaths } = await listWithGifts(["Blender", "Kettle", "Toaster"]);
      const codes = await Promise.all(claimPaths.map((path) => openConfirmation(path)));
      const responses = await Promise.all(claimPaths.map((path, i) => sendClaim(path, codes[i])));
      expect(responses.map((r) => r.status)).toEqual([303, 303, 303]);
      expect(await claimCount()).toBe(3);
    });

    it("gives each of ten gifts to one of two friends who race for every gift", async () => {
      const { claimPaths } = await listWithGifts(Array.from({ length: 10 }, (_, i) => `Gift ${i + 1}`));
      const sent = claimPaths.flatMap((path) => [path, path]);
      const codes = await Promise.all(sent.map((path) => openConfirmation(path)));
      const responses = await Promise.all(sent.map((path, i) => sendClaim(path, codes[i])));
      expect(responses.filter((r) => r.status === 303)).toHaveLength(10);
      expect(responses.filter((r) => r.status === 409)).toHaveLength(10);
      expect(await claimCount()).toBe(10);
    });
  });

  describe("the same form arriving twice (a double tap or a reload)", () => {
    it("is a success both times, with the same address, and saves one claim", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      const code = await openConfirmation(claimPaths[0]);
      const first = await sendClaim(claimPaths[0], code);
      const second = await sendClaim(claimPaths[0], code);
      expect(first.status).toBe(303);
      expect(second.status).toBe(303);
      expect(second.headers.get("location")).toBe(first.headers.get("location"));
      expectPrivateHeaders(second);
      expect(await claimCount()).toBe(1);
    });

    it("is a success for both when the two arrive at the same moment", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      const code = await openConfirmation(claimPaths[0]);
      const responses = await Promise.all([sendClaim(claimPaths[0], code), sendClaim(claimPaths[0], code)]);
      expect(responses.map((r) => r.status)).toEqual([303, 303]);
      expect(await claimCount()).toBe(1);
    });

    it("is a success for all of five that arrive at the same moment", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      const code = await openConfirmation(claimPaths[0]);
      const responses = await Promise.all(Array.from({ length: 5 }, () => sendClaim(claimPaths[0], code)));
      expect(responses.map((r) => r.status)).toEqual([303, 303, 303, 303, 303]);
      expect(new Set(responses.map((r) => r.headers.get("location"))).size).toBe(1);
      expect(await claimCount()).toBe(1);
    });

    it("still leaves another friend, who came with a different code, with the message", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      const code = await openConfirmation(claimPaths[0]);
      const other = await openConfirmation(claimPaths[0]);
      await sendClaim(claimPaths[0], code);
      await sendClaim(claimPaths[0], code);
      const response = await sendClaim(claimPaths[0], other);
      expect(response.status).toBe(409);
      expect(await response.text()).toContain(taken);
    });
  });

  describe("a code that does not fit the gift", () => {
    it("is not a success when it already belongs to a claim on a different gift", async () => {
      const { sharePath, claimPaths } = await listWithGifts(["Blender", "Kettle"]);
      const { code } = await claimGift(claimPaths[0]);
      const response = await sendClaim(claimPaths[1], code);
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expect(await response.text()).toContain(badForm);
      expect(await claimCount()).toBe(1);
      expect(giftBlock(await page(sharePath), "Kettle")).toContain("Status: available");
    });

    it("is not a success when a different code is sent for a gift that is already claimed", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      const { code } = await claimGift(claimPaths[0]);
      const response = await sendClaim(claimPaths[0], aGoodCode);
      expect(response.status).toBe(409);
      expect(response.headers.get("location")).toBeNull();
      expect(await response.text()).toContain(taken);
      // The first friend's claim is untouched.
      expect(await claimedCodes()).toEqual([code]);
    });

    it("is not a success for a gift on another list, even if that list's gift has this code", async () => {
      const ada = await listWithGifts(["Ada's blender"]);
      const chidi = await listWithGifts(["Chidi's kettle"], { first_name: "Chidi" });
      const { code } = await claimGift(chidi.claimPaths[0]);
      const [, chidiGift] = await giftIds();
      // Ada's share address, Chidi's gift number, and the code that really claimed Chidi's gift.
      const response = await sendClaim(`${ada.sharePath}/claim/${chidiGift}`, code);
      expect(response.status).toBe(404);
      expect(response.headers.get("location")).toBeNull();
      expect(await response.text()).toContain(gone);
      expect(await claimCount()).toBe(1);
    });
  });

  describe("a bad code", () => {
    const refused = async (claimPath: string, fields: Record<string, string>) => {
      const response = await post(claimPath, fields);
      expect(response.status, JSON.stringify(fields)).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expect(await response.text()).toContain(badForm);
    };

    it("is refused when it is missing, empty or only spaces, and nothing is claimed", async () => {
      const { sharePath, claimPaths } = await listWithGifts(["Blender"]);
      await refused(claimPaths[0], {});
      await refused(claimPaths[0], { code: "" });
      await refused(claimPaths[0], { code: " ".repeat(22) });
      await refused(claimPaths[0], { other: aGoodCode });
      expect(await claimCount()).toBe(0);
      expect(await page(sharePath)).toContain("Status: available");
    });

    it("is refused when it is the wrong length", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      for (const code of ["a", aGoodCode.slice(0, 21), `${aGoodCode}x`, "a".repeat(43), "a".repeat(100_000)]) {
        await refused(claimPaths[0], { code });
      }
      expect(await claimCount()).toBe(0);
    });

    it("is refused when it has a character a link code never has", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      const bad = ["+", "/", "=", " ", "\n", "\u0000", "é", "🎁", "<", "'", "%", "."];
      for (const char of bad) await refused(claimPaths[0], { code: aGoodCode.slice(0, 21) + char });
      // Surrounding spaces are not trimmed away: the code must be exactly right.
      await refused(claimPaths[0], { code: ` ${aGoodCode.slice(0, 20)} ` });
      await refused(claimPaths[0], { code: `${aGoodCode.slice(0, 21)}\n` });
      expect(await claimCount()).toBe(0);
    });

    it("is refused when the form is not a form at all", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      for (const [body, type] of [["", "text/plain"], ['{"code":"abc"}', "application/json"], ["code", "application/x-www-form-urlencoded"]] as const) {
        const response = await postRaw(claimPaths[0], body, type);
        expect(response.status, type).toBe(400);
      }
      expect(await claimCount()).toBe(0);
    });

    it("is accepted when it is made only of letters, digits, hyphens and underscores, 22 in all", async () => {
      const { claimPaths } = await listWithGifts(["Blender", "Kettle", "Toaster"]);
      // Codes made of only "-", only "_", and only letters and digits.
      for (const [i, code] of ["-".repeat(22), "_".repeat(22), "0123456789abcdefghijkl"].entries()) {
        const response = await sendClaim(claimPaths[i], code);
        expect(response.status, code).toBe(303);
        expect(response.headers.get("location")).toBe(`/claim/${code}`);
      }
      expect(await claimCount()).toBe(3);
    });
  });

  describe("a gift number that is not on this list", () => {
    it("is refused for numbers that are text, negative, zero, fractions or huge, and claims nothing", async () => {
      const { sharePath } = await listWithGifts(["Blender"]);
      for (const id of ["abc", "-1", "0", "1.5", "01", "1e3", "99999999999999999999999", "9007199254740993"]) {
        const response = await sendClaim(`${sharePath}/claim/${id}`, aGoodCode);
        expect(response.status, id).toBe(404);
        expect(await response.text(), id).toContain(gone);
      }
      expect(await claimCount()).toBe(0);
    });

    it("is refused for a number nobody has been given yet", async () => {
      const { sharePath } = await listWithGifts(["Blender"]);
      const [id] = await giftIds();
      const response = await sendClaim(`${sharePath}/claim/${id + 1}`, aGoodCode);
      expect(response.status).toBe(404);
      expect(await claimCount()).toBe(0);
    });

    it("is refused when the gift belongs to another list", async () => {
      const ada = await listWithGifts(["Ada's blender"]);
      await listWithGifts(["Chidi's kettle"], { first_name: "Chidi" });
      const [, chidiGift] = await giftIds();
      const response = await sendClaim(`${ada.sharePath}/claim/${chidiGift}`, aGoodCode);
      expect(response.status).toBe(404);
      expect(await response.text()).toContain(gone);
      expect(await claimCount()).toBe(0);
    });
  });

  describe("a gift that was removed", () => {
    it("gets 'This gift is no longer on the list.' with a 404 when a friend presses the button after it went", async () => {
      const { sharePath, claimPaths } = await listWithGifts(["Blender"]);
      const code = await openConfirmation(claimPaths[0]);
      await removeGift((await giftIds())[0]);
      const response = await sendClaim(claimPaths[0], code);
      expect(response.status).toBe(404);
      expect(response.headers.get("location")).toBeNull();
      const html = await response.text();
      expect(html).toContain(gone);
      expect(html).toContain(`href="${sharePath}"`);
      expect(await claimCount()).toBe(0);
    });

    it("also gets that message when the same form is sent again after a claimed gift was removed", async () => {
      const { claimPaths } = await listWithGifts(["Blender"]);
      const { code } = await claimGift(claimPaths[0]);
      await removeGift((await giftIds())[0]);
      const response = await sendClaim(claimPaths[0], code);
      expect(response.status).toBe(404);
      expect(await response.text()).toContain(gone);
      expect(await claimCount()).toBe(0);
    });

    it("takes its claim with it, so the claim page says the claim no longer exists", async () => {
      const { claimPaths } = await listWithGifts(["Blender", "Kettle"]);
      const { code } = await claimGift(claimPaths[0]);
      await removeGift((await giftIds())[0]);
      const response = await get(`/claim/${code}`);
      expect(response.status).toBe(404);
      expect(await response.text()).toContain(claimGone);
    });

    it("leaves no claim and no gift behind when a friend claims it at the moment it is removed", async () => {
      const { sharePath, claimPaths } = await listWithGifts(["Blender", "Kettle"]);
      const [blender] = await giftIds();
      const code = await openConfirmation(claimPaths[0]);
      const [claimed, removed] = await Promise.all([sendClaim(claimPaths[0], code), removeGift(blender)]);
      expect(removed.meta.changes).toBe(1);
      // Either the claim went first and was swept away with the gift, or the gift went first and was gone.
      expect([303, 404]).toContain(claimed.status);
      if (claimed.status === 404) expect(await claimed.text()).toContain(gone);
      expect(await page(`/claim/${code}`)).toContain(claimGone);
      expect(await claimCount()).toBe(0);
      expect(await page(sharePath)).not.toContain("Blender");
    });
  });
});

describe("the claim page (addressed by the cancel code)", () => {
  it("says 'This claim no longer exists.' with a 404 and the privacy headers for a code nobody holds", async () => {
    const response = await get(`/claim/${aGoodCode}`);
    expect(response.status).toBe(404);
    expectPrivateHeaders(response);
    expect(await response.text()).toContain(claimGone);
  });

  it("says the same for codes that are not even the right shape", async () => {
    for (const code of ["x", "a".repeat(200), "%20", "a%2Fb", "%00"]) {
      const response = await get(`/claim/${code}`);
      expect(response.status, code).toBe(404);
      expect(await response.text(), code).toContain(claimGone);
    }
  });

  it("is not opened by a share code, a private code or a gift number", async () => {
    const { privateCode, shareCode, claimPaths } = await listWithGifts(["Blender"]);
    await claimGift(claimPaths[0]);
    for (const code of [privateCode, shareCode, "1"]) {
      expect((await get(`/claim/${code}`)).status, code).toBe(404);
    }
  });

  it("shows the gift and nothing is changed by opening it, again and again", async () => {
    const { claimPaths } = await listWithGifts(["Blender"]);
    const { code } = await claimGift(claimPaths[0]);
    for (let i = 0; i < 3; i++) {
      const response = await get(`/claim/${code}`);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Blender");
    }
    const head = await get(`/claim/${code}`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expectPrivateHeaders(head);
    expect(await claimCount()).toBe(1);
  });
});

describe("the surprise is kept (rule 2)", () => {
  const countLine = /\d+ of \d+ gifts? claimed/;

  // The manage page, with the two codes, the gift numbers (in the Edit and Remove links, different in every list)
  // and the count taken out, so two versions can be compared.
  async function manageView(list: { privatePath: string; privateCode: string; shareCode: string }) {
    const response = await get(list.privatePath);
    const html = (await response.text())
      .replaceAll(list.privateCode, "PRIVATE")
      .replaceAll(list.shareCode, "SHARE")
      .replace(/\/gift\/\d+/g, "/gift/ID")
      .replace(countLine, "N of M gifts claimed");
    const headers = [...response.headers].filter(([name]) => name !== "date");
    return { html, headers, status: response.status };
  }

  it("shows only how many gifts are claimed, such as '1 of 3 gifts claimed'", async () => {
    const list = await listWithGifts(["Blender", "Kettle", "Toaster"]);
    expect(await page(list.privatePath)).toContain("0 of 3 gifts claimed");
    await claimGift(list.claimPaths[1]);
    expect(await page(list.privatePath)).toContain("1 of 3 gifts claimed");
    await claimGift(list.claimPaths[2]);
    expect(await page(list.privatePath)).toContain("2 of 3 gifts claimed");
  });

  it("looks exactly the same before and after a claim, apart from the number, whichever gift was claimed", async () => {
    for (const which of [0, 1, 2]) {
      const list = await listWithGifts(["Blender", "Kettle", "Toaster"]);
      const before = await manageView(list);
      await claimGift(list.claimPaths[which]);
      const after = await manageView(list);
      expect(after.status).toBe(before.status);
      // Ticket 8's "Clear all claims" is off before the claim and a link after it. It follows the number of claims, which the
      // owner may know; test/clear-and-delete.test.ts checks that it is the only difference. The rest must be identical.
      const withoutControl = (html: string) => html.replace(/<p id="clear-claims">[\s\S]*?<\/p>/, "CLEAR");
      expect(before.html).toContain('<p id="clear-claims"><button type="button" disabled>');
      expect(after.html).toContain('<p id="clear-claims"><a href="/manage/PRIVATE/clear">');
      expect(withoutControl(after.html), `gift ${which}`).toBe(withoutControl(before.html));
      expect(after.headers, `gift ${which}`).toEqual(before.headers);
    }
  });

  it("looks the same whichever gift was claimed", async () => {
    const views: string[] = [];
    for (const which of [0, 1, 2]) {
      const list = await listWithGifts(["Blender", "Kettle", "Toaster"]);
      await claimGift(list.claimPaths[which]);
      views.push((await manageView(list)).html);
    }
    expect(views[1]).toBe(views[0]);
    expect(views[2]).toBe(views[0]);
  });

  it("keeps the gifts in the order they were added", async () => {
    const list = await listWithGifts(["First", "Second", "Third"]);
    await claimGift(list.claimPaths[0]);
    await claimGift(list.claimPaths[2]);
    const html = await page(list.privatePath);
    expect(html.indexOf("First")).toBeLessThan(html.indexOf("Second"));
    expect(html.indexOf("Second")).toBeLessThan(html.indexOf("Third"));
  });

  it("has no sign of which gift is claimed: no claim words, no claim links, no cancel code", async () => {
    const list = await listWithGifts(["Blender", "Kettle"]);
    const { code } = await claimGift(list.claimPaths[0]);
    const response = await get(list.privatePath);
    const html = await response.text();
    expect(html).not.toContain("Status:");
    expect(html).not.toContain("available");
    expect(html).not.toContain("/claim/");
    expect(html).not.toContain(code);
    expect(everyHeader(response)).not.toContain(code);
    expect(everyHeader(response).toLowerCase()).not.toContain("claim");
    // The word is only in the count.
    expect(html.replace(countLine, "").toLowerCase()).not.toContain("claimed");
  });

  it("counts only the claims on its own list", async () => {
    const ada = await listWithGifts(["Ada's blender"]);
    const chidi = await listWithGifts(["Chidi's kettle", "Chidi's toaster"], { first_name: "Chidi" });
    await claimGift(chidi.claimPaths[0]);
    await claimGift(chidi.claimPaths[1]);
    expect(await page(ada.privatePath)).toContain("0 of 1 gift claimed");
    expect(await page(chidi.privatePath)).toContain("2 of 2 gifts claimed");
  });

  it("goes down when a claimed gift is removed", async () => {
    const list = await listWithGifts(["Blender", "Kettle"]);
    await claimGift(list.claimPaths[0]);
    await removeGift((await giftIds())[0]);
    expect(await page(list.privatePath)).toContain("0 of 1 gift claimed");
  });

  it("is not changed by a visitor who opens the manage page with the share code", async () => {
    const list = await listWithGifts(["Blender"]);
    await claimGift(list.claimPaths[0]);
    const response = await get(`/manage/${list.shareCode}`);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("1 of 1");
  });
});

describe("cancel codes stay secret", () => {
  it("never appear on the share page, the confirmation pages or in their headers, for anyone else", async () => {
    const list = await listWithGifts(["Blender", "Kettle"]);
    const { code } = await claimGift(list.claimPaths[0]);
    for (const path of [list.sharePath, list.claimPaths[0], list.claimPaths[1]]) {
      const response = await get(path);
      expect(await response.text(), path).not.toContain(code);
      expect(everyHeader(response), path).not.toContain(code);
      expect(response.headers.get("set-cookie"), path).toBeNull();
    }
  });

  it("are not on the share page's data, even for a gift that is claimed", async () => {
    const list = await listWithGifts(["Blender"]);
    const { code } = await claimGift(list.claimPaths[0]);
    const html = await page(list.sharePath);
    expect(html).not.toContain(code);
    expect(html).not.toContain("/claim/");
    expect(html).not.toMatch(/cancel/i);
  });
});
