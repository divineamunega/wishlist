import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelClaim,
  countElements,
  claimCount,
  claimGift,
  createList,
  get,
  giftIds,
  listWithGifts,
  openConfirmation,
  post,
  readCancelPage,
  sendAs,
  sendClaim,
  setClock,
  TEST_NOW,
  visibleText,
} from "./helpers";

beforeEach(() => setClock(TEST_NOW));

const privateHeaders = { "referrer-policy": "same-origin", "x-robots-tag": "noindex", "cache-control": "no-store" };
const claimGone = "This claim no longer exists.";
const aGoodCode = "abcDEF123-_xyzABC45678"; // the right shape, but nobody holds it

// Never equal to the code it is given: every code has letters in it, and each one changes.
const swapCase = (code: string) => code.replace(/[a-zA-Z]/g, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));

const expectPrivateHeaders = (response: Response, label = "") => {
  for (const [name, value] of Object.entries(privateHeaders)) expect(response.headers.get(name), `${label} ${name}`).toBe(value);
};
const claimedCodes = async () => (await env.DB.prepare("SELECT cancel_code AS code FROM claims ORDER BY id").all<{ code: string }>()).results.map((row) => row.code);
const page = async (path: string) => (await get(path)).text();

// A list with these gifts, and a friend who has claimed the first one.
async function withClaim(names = ["Blender", "Kettle"]) {
  const list = await listWithGifts(names);
  const { code } = await claimGift(list.claimPaths[0]);
  return { ...list, code, cancelPath: `/claim/${code}` };
}

// Where a cancel sends the friend, and what that page says.
async function afterCancel(response: Response) {
  expect(response.status).toBe(303);
  const location = response.headers.get("location")!;
  const next = await get(location);
  const html = await next.text();
  return { location, next, html, text: visibleText(html) };
}

describe("the cancel page (a GET)", () => {
  it("names the gift, shows the full cancel link in a labelled read-only box, and sends the privacy headers", async () => {
    const { code, cancelPath } = await withClaim();
    const response = await get(cancelPath);
    expect(response.status).toBe(200);
    expectPrivateHeaders(response);
    const html = await response.text();
    expect(visibleText(html)).toContain("You're getting Blender.");
    expect(visibleText(html)).not.toContain("Kettle");

    const found = await readCancelPage(html);
    const box = found.boxes.find((b) => b.value === `https://example.com/claim/${code}`);
    expect(box, "a box holding the full cancel link").toBeDefined();
    expect(box!.readonly).toBe(true);
    expect(found.boxes.filter((b) => b.value?.includes(code))).toHaveLength(1);
    const label = found.labels.find((l) => l.for === box!.id);
    expect(box!.id).toBeTruthy();
    expect(label?.text).toMatch(/cancel link/i);
  });

  it("reminds the friend, in plain words, to save the link and to keep it to themselves", async () => {
    const { cancelPath } = await withClaim();
    const text = visibleText(await page(cancelPath));
    expect(text).toContain("Send your cancel link to yourself on WhatsApp");
    expect(text).toContain("It is the only way back to cancel your claim");
    expect(text).toContain("Keep it to yourself: anyone who has it can cancel your claim");
  });

  it("has one form that posts to its own address, with one button labelled as the cancel button, that works without JavaScript", async () => {
    const { code, cancelPath } = await withClaim();
    const html = await page(cancelPath);
    const found = await readCancelPage(html);
    expect(found.forms).toEqual([{ method: "post", action: `/claim/${code}`, onsubmit: null }]);
    expect(found.buttons).toHaveLength(1);
    expect(found.buttons[0].type).toBe("submit");
    expect(found.buttons[0].disabled).toBe(false);
    expect(found.buttons[0].text.trim()).toBe("Cancel my claim on Blender");
    // Any script only turns the button off while sending. Nothing is sent by script.
    expect(html).not.toMatch(/fetch\(|XMLHttpRequest|preventDefault|sendBeacon/);
  });

  it("includes the few lines of script that turn the button off while sending, so a double tap sends one press, and on again for the Back button", async () => {
    const { cancelPath } = await withClaim();
    const html = await page(cancelPath);
    // Text checks only: nothing here runs the script. They catch a renamed id or the wrong event.
    expect(html).toContain('form = document.getElementById("cancel-form")');
    expect(html).toContain('button = document.getElementById("cancel-button")');
    expect(html).toMatch(/<form[^>]*id="cancel-form"/);
    expect(html).toMatch(/<button[^>]*id="cancel-button"/);
    expect(html).toMatch(/form\.addEventListener\("submit", \(\) => \{\s*button\.disabled = true;/);
    expect(html).toMatch(/window\.addEventListener\("pageshow", \(\) => \{\s*button\.disabled = false;/);
  });

  it("offers a Copy link button that is hidden until the script runs, and puts the way back to the list before the cancel button", async () => {
    const { sharePath, cancelPath } = await withClaim();
    const html = await page(cancelPath);
    expect(html).toMatch(/<button[^>]*id="copy-link"[^>]*type="button"[^>]*hidden/);
    expect(html).toContain("copy.hidden = false");
    const back = html.indexOf(`href="${sharePath}"`);
    expect(back).toBeGreaterThan(-1);
    expect(back).toBeLessThan(html.indexOf('id="cancel-button"'));
  });

  it("has a way back to the list, and a title and head that name neither the gift nor the owner", async () => {
    const { sharePath, cancelPath } = await withClaim();
    const html = await page(cancelPath);
    expect(html).toContain(`href="${sharePath}"`);
    const head = /<head>[\s\S]*<\/head>/.exec(html)![0];
    for (const name of ["Blender", "Ada", "birthday"]) expect(head, name).not.toContain(name);
    expect(head).not.toMatch(/<meta[^>]+(description|og:)/);
  });

  it("changes nothing when it is opened, however a chat app or a browser opens it (rule 4)", async () => {
    const { sharePath, code, cancelPath } = await withClaim();
    const openings: [string, RequestInit][] = [
      [cancelPath, {}],
      [cancelPath, { method: "HEAD" }],
      [`${cancelPath}?cancel=1&confirm=yes&_method=POST`, {}],
      [cancelPath, { headers: { "user-agent": "WhatsApp/2.23.20.0 A" } }],
      [cancelPath, { headers: { "user-agent": "facebookexternalhit/1.1", purpose: "prefetch", "sec-purpose": "prefetch" } }],
      [cancelPath, { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" } }],
    ];
    for (const [path, init] of openings) {
      const response = await get(path, init);
      expect(response.status, `${path} ${JSON.stringify(init)}`).toBe(200);
      expectPrivateHeaders(response, path);
    }
    expect(await claimedCodes()).toEqual([code]);
    expect(visibleText(await page(sharePath))).toContain("Status: claimed");
  });
});

describe("pressing the cancel button (a POST)", () => {
  it("deletes that claim, then sends the friend with a 303 to a different page that holds no cancel code, with the privacy headers", async () => {
    const { code, cancelPath } = await withClaim();
    const response = await cancelClaim(code);
    expect(response.status).toBe(303);
    expectPrivateHeaders(response, "303");
    const location = response.headers.get("location")!;
    expect(location).toMatch(/^\/share\/[A-Za-z0-9_-]+\/claim\/\d+\/cancelled$/);
    expect(location).not.toContain(code);
    expect(await response.text()).toBe("");
    expect(await claimCount()).toBe(0);

    const next = await get(location);
    expect(next.status).toBe(200);
    expectPrivateHeaders(next, "result");
    const html = await next.text();
    expect(html).not.toContain(code);
    expect(html).not.toContain(cancelPath);
    const found = await readCancelPage(html);
    expect(found.forms, "nothing on the result page can claim or cancel").toEqual([]);
    expect(found.boxes).toEqual([]);
    expect(found.buttons).toEqual([]);
  });

  it("tells the friend the gift is available, with a way back to the list, and never says 'cancelled' (a claim may not exist)", async () => {
    const { sharePath, code } = await withClaim();
    const { text, html } = await afterCancel(await cancelClaim(code));
    expect(text).toContain("Blender is available.");
    expect(text).toContain("Nobody has this gift right now, so anyone with the list can claim it.");
    expect(text).toContain("If you just pressed Cancel, that worked.");
    expect(text).not.toMatch(/cancelled/i);
    expect(html).toContain(`href="${sharePath}"`);
  });

  it("makes the gift available to anyone and lowers the owner's count", async () => {
    const { sharePath, privatePath, claimPaths, code } = await withClaim(["Blender", "Kettle"]);
    expect(visibleText(await page(privatePath))).toContain("1 of 2 gifts claimed");
    await cancelClaim(code);
    expect(visibleText(await page(privatePath))).toContain("0 of 2 gifts claimed");
    const share = await page(sharePath);
    expect(visibleText(share).match(/Status: (available|claimed)/g)).toEqual(["Status: available", "Status: available"]);
    expect(share).toContain(`href="${claimPaths[0]}"`);

    // Anyone can now claim it, and it counts again.
    const other = await claimGift(claimPaths[0]);
    expect(other.response.status).toBe(303);
    expect(other.code).not.toBe(code);
    expect(visibleText(await page(privatePath))).toContain("1 of 2 gifts claimed");
  });

  it("leaves every other claim alone, on this list and on another", async () => {
    const mine = await listWithGifts(["Blender", "Kettle", "Toaster"]);
    const claims = [];
    for (const path of mine.claimPaths) claims.push(await claimGift(path));
    const elsewhere = await listWithGifts(["Lamp"]);
    const far = await claimGift(elsewhere.claimPaths[0]);
    expect(await claimCount()).toBe(4);

    expect((await cancelClaim(claims[1].code)).status).toBe(303);

    expect(await claimedCodes()).toEqual([claims[0].code, claims[2].code, far.code]);
    for (const survivor of [claims[0], claims[2], far]) expect((await get(`/claim/${survivor.code}`)).status).toBe(200);
    expect(visibleText(await page(mine.sharePath)).match(/Status: (available|claimed)/g)).toEqual(["Status: claimed", "Status: available", "Status: claimed"]);
    expect(visibleText(await page(elsewhere.sharePath))).toContain("Status: claimed");
  });

  it("uses only the code in the address, not anything in the form", async () => {
    const list = await listWithGifts(["Blender", "Kettle"]);
    const a = await claimGift(list.claimPaths[0]);
    const b = await claimGift(list.claimPaths[1]);
    const response = await post(`/claim/${a.code}`, { code: b.code, cancel_code: b.code, gift: "2" });
    expect(response.status).toBe(303);
    expect(await claimedCodes()).toEqual([b.code]);
  });

  describe("a link that is used up, unknown or malformed", () => {
    it("says 'This claim no longer exists.' with a 404 and the privacy headers, on GET and on POST, and changes nothing", async () => {
      const { code } = await withClaim();
      const nobody = [aGoodCode, "x", "a".repeat(200), "%20", "a%2Fb", "%00", swapCase(code), `${code}x`, code.slice(1)];
      for (const wrong of nobody) {
        for (const response of [await get(`/claim/${wrong}`), await cancelClaim(wrong)]) {
          expect(response.status, wrong).toBe(404);
          expectPrivateHeaders(response, wrong);
          expect(visibleText(await response.text()), wrong).toContain(claimGone);
        }
      }
      expect(await claimedCodes()).toEqual([code]);
    });

    it("is what the link says after it has been used, and the old link then does nothing", async () => {
      const { sharePath, code } = await withClaim();
      expect((await cancelClaim(code)).status).toBe(303);
      for (const response of [await get(`/claim/${code}`), await cancelClaim(code), await get(`/claim/${code}`, { method: "HEAD" })]) {
        expect(response.status).toBe(404);
        expectPrivateHeaders(response);
      }
      expect(visibleText(await page(`/claim/${code}`))).toContain(claimGone);
      expect(visibleText(await page(sharePath))).toContain("Status: available");
    });

    it("is also what the link says when the owner or a deleted gift took the claim away", async () => {
      const { code, cancelPath } = await withClaim();
      await env.DB.prepare("DELETE FROM claims").run();
      for (const response of [await get(cancelPath), await cancelClaim(code)]) {
        expect(response.status).toBe(404);
        expect(visibleText(await response.text())).toContain(claimGone);
      }
    });

    it("is not opened or used by a share code, a private code or a gift number", async () => {
      const { privateCode, shareCode, code } = await withClaim();
      const [giftId] = await giftIds();
      for (const wrong of [privateCode, shareCode, String(giftId), "1", "2"]) {
        expect((await get(`/claim/${wrong}`)).status, wrong).toBe(404);
        expect((await cancelClaim(wrong)).status, wrong).toBe(404);
      }
      expect(await claimedCodes()).toEqual([code]);
    });

    it("reads calmly after a double tap", async () => {
      const { code } = await withClaim();
      expect((await cancelClaim(code)).status).toBe(303);
      const second = await cancelClaim(code);
      expect(second.status).toBe(404);
      const text = visibleText(await second.text());
      expect(text).toContain(claimGone);
      expect(text).toContain("If you just cancelled, that worked, even if you pressed the button twice.");
    });
  });

  describe("at the same moment", () => {
    it("two presses of one claim's button: one cancels, the other gets the calm 404, and the claim is gone once", async () => {
      const { code, sharePath } = await withClaim();
      const responses = await Promise.all([cancelClaim(code), cancelClaim(code)]);
      expect(responses.map((r) => r.status).sort()).toEqual([303, 404]);
      expect(await claimCount()).toBe(0);
      expect(visibleText(await page(sharePath))).toContain("Status: available");
    });

    it("five presses at once: exactly one cancels", async () => {
      const { code } = await withClaim();
      const responses = await Promise.all(Array.from({ length: 5 }, () => cancelClaim(code)));
      expect(responses.map((r) => r.status).sort()).toEqual([303, 404, 404, 404, 404]);
      expect(await claimCount()).toBe(0);
    });

    it("cancelling different claims at once cancels each one", async () => {
      const list = await listWithGifts(["A", "B", "C", "D", "E"]);
      const claims = [];
      for (const path of list.claimPaths) claims.push(await claimGift(path));
      const keep = await claimGift((await listWithGifts(["Other"])).claimPaths[0]);
      const responses = await Promise.all(claims.map((c) => cancelClaim(c.code)));
      expect(responses.map((r) => r.status)).toEqual([303, 303, 303, 303, 303]);
      expect(await claimedCodes()).toEqual([keep.code]);
    });

    it("a cancel and a friend's claim of the same gift never leave a mixed result, however close together they are", async () => {
      // One of the two is sent first and the other a little later, from no time at all up to long enough
      // for the first to be finished, in both directions, so the two meet at different places. Which one wins is up to timing,
      // so the test accepts both. The tests before and after this one check each order for certain.
      const rounds = [0, 1, 2, 4, 20].flatMap((wait) => [{ wait, first: "claim" as const }, { wait, first: "cancel" as const }]);
      for (const { wait, first: starter } of rounds) {
        await env.DB.prepare("DELETE FROM claims").run(); // each round starts with no claims, so the checks below see only its own
        const { sharePath, claimPaths } = await listWithGifts(["Blender"]);
        const waiting = await openConfirmation(claimPaths[0]); // the second friend opened the page while the gift was free
        const first = await claimGift(claimPaths[0]);
        expect(first.response.status).toBe(303);

        const send = { claim: () => sendClaim(claimPaths[0], waiting), cancel: () => cancelClaim(first.code) };
        const later = starter === "claim" ? "cancel" : "claim";
        const early = send[starter]();
        await new Promise((resolve) => setTimeout(resolve, wait));
        const late = send[later]();
        const [cancelled, claimed] = starter === "claim" ? [await late, await early] : [await early, await late];

        // The first friend always gets out. The second one either wins the gift or is told it was taken.
        expect(cancelled.status).toBe(303);
        expect([303, 409]).toContain(claimed.status);
        const won = claimed.status === 303;
        expect(await claimedCodes(), `${starter} first, wait ${wait}`).toEqual(won ? [waiting] : []);
        expect(visibleText(await page(sharePath))).toContain(won ? "Status: claimed" : "Status: available");
        // The page the first friend lands on tells the truth about right now.
        const { text } = await afterCancel(cancelled);
        expect(text).toContain(won ? "Blender is claimed." : "Blender is available.");
        // And the first friend's old link cannot touch the second friend's claim.
        expect((await cancelClaim(first.code)).status).toBe(404);
        expect(await claimedCodes()).toEqual(won ? [waiting] : []);
      }
    });

    it("twenty cancels, each meeting a friend's claim of the same gift: nobody is told something went wrong", async () => {
      const { claimPaths } = await listWithGifts(Array.from({ length: 20 }, (_, i) => `Gift ${i}`));
      const waiting = await Promise.all(claimPaths.map((path) => openConfirmation(path)));
      const first = await Promise.all(claimPaths.map((path) => claimGift(path)));
      const answers = await Promise.all(
        claimPaths.flatMap((path, i) => [sendClaim(path, waiting[i]), cancelClaim(first[i].code)]),
      );
      const claims = answers.filter((_, i) => i % 2 === 0).map((r) => r.status);
      const cancels = answers.filter((_, i) => i % 2 === 1).map((r) => r.status);
      expect(new Set(cancels)).toEqual(new Set([303]));
      expect(claims.filter((status) => status !== 303 && status !== 409)).toEqual([]);
      expect(await claimCount()).toBe(claims.filter((status) => status === 303).length);
    });

    it("a claim that arrives before the cancel is told the gift is taken, and the gift is then available", async () => {
      const { sharePath, claimPaths, code } = await withClaim(["Blender"]);
      const waiting = await openConfirmation(claimPaths[0]).catch(() => null);
      expect(waiting, "the confirmation page is not offered for a claimed gift").toBeNull();
      const late = await sendClaim(claimPaths[0], aGoodCode);
      expect(late.status).toBe(409);
      expect((await cancelClaim(code)).status).toBe(303);
      expect(await claimedCodes()).toEqual([]);
      expect(visibleText(await page(sharePath))).toContain("Status: available");
    });
  });

  describe("after a cancel", () => {
    it("lets a different friend claim the gift, and the first friend's old link cannot cancel that claim", async () => {
      const { sharePath, claimPaths, code: oldCode } = await withClaim(["Blender"]);
      const { location, text: resultText } = await afterCancel(await cancelClaim(oldCode));
      expect(resultText).toContain("Blender is available.");

      const friendB = await claimGift(claimPaths[0]);
      expect(friendB.response.status).toBe(303);
      expect(await claimedCodes()).toEqual([friendB.code]);

      const old = await cancelClaim(oldCode);
      expect(old.status).toBe(404);
      expect(await claimedCodes()).toEqual([friendB.code]);
      expect((await get(`/claim/${friendB.code}`)).status).toBe(200);
      expect(visibleText(await page(sharePath))).toContain("Status: claimed");

      // The page the first friend was sent to now shows the truth, and does not claim it was cancelled by them.
      const again = visibleText(await page(location));
      expect(again).toContain("Blender is claimed.");
      expect(again).not.toContain("is available");
      expect(again).not.toMatch(/cancelled/i);
    });

    it("lets an old confirmation form claim the gift again when it is free, because pressing its button is deliberate", async () => {
      const { claimPaths, code } = await withClaim(["Blender"]);
      expect((await cancelClaim(code)).status).toBe(303);
      expect(await claimedCodes(), "the claim is really gone first").toEqual([]);
      const again = await sendClaim(claimPaths[0], code);
      expect(again.status).toBe(303);
      expect(again.headers.get("location")).toBe(`/claim/${code}`);
      expect(await claimedCodes()).toEqual([code]);
      expect((await get(`/claim/${code}`)).status).toBe(200);
    });

    it("refuses an old confirmation form when someone else got the gift first", async () => {
      const { claimPaths, code } = await withClaim(["Blender"]);
      await cancelClaim(code);
      const friendB = await claimGift(claimPaths[0]);
      const old = await sendClaim(claimPaths[0], code);
      expect(old.status).toBe(409);
      expect(await claimedCodes()).toEqual([friendB.code]);
    });
  });

  describe("who may send the button press", () => {
    it("refuses a form sent from another website, and cancels nothing", async () => {
      const { code } = await withClaim();
      const form = { "content-type": "application/x-www-form-urlencoded" };
      const foreign: [string, RequestInit][] = [
        ["cross-site form", { body: "", headers: { ...form, origin: "https://evil.example", "sec-fetch-site": "cross-site" } }],
        ["same-site form", { body: "", headers: { ...form, origin: "https://evil.example", "sec-fetch-site": "same-site" } }],
        ["null origin", { body: "", headers: { ...form, origin: "null", "sec-fetch-site": "cross-site" } }],
        ["older phone, other origin", { body: "", headers: { ...form, origin: "https://evil.example" } }],
        ["no body, no content type", { headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } }],
        ["text/plain", { body: "x", headers: { "content-type": "text/plain", origin: "https://evil.example", "sec-fetch-site": "cross-site" } }],
        ["multipart", { body: new FormData(), headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } }],
      ];
      for (const [label, init] of foreign) {
        const response = await sendAs(`/claim/${code}`, { method: "POST", ...init });
        expect(response.status, label).toBe(403);
        expect(response.headers.get("location"), label).toBeNull();
      }
      expect(await claimedCodes()).toEqual([code]);
    });

    it("accepts a genuine form from a browser that sends no Sec-Fetch-Site, as older phones do", async () => {
      const { code, sharePath } = await withClaim();
      const response = await sendAs(`/claim/${code}`, {
        method: "POST",
        body: new URLSearchParams(),
        headers: { origin: "https://example.com", referer: `https://example.com/claim/${code}` },
      });
      expect(response.status).toBe(303);
      expect(await claimCount()).toBe(0);
      expect(visibleText(await page(sharePath))).toContain("Status: available");
    });

    it("answers other methods with a 405 that says what is allowed, with the privacy headers, and cancels nothing", async () => {
      const { code } = await withClaim();
      for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS"]) {
        const response = await sendAs(`/claim/${code}`, { method, headers: { origin: "https://example.com", "sec-fetch-site": "same-origin" } });
        expect(response.status, method).toBe(405);
        expect(response.headers.get("allow"), method).toBe("GET, HEAD, POST");
        expectPrivateHeaders(response, method);
      }
      expect(await claimedCodes()).toEqual([code]);
    });
  });
});

describe("the page after cancelling", () => {
  const resultPath = (sharePath: string, gift: number) => `${sharePath}/claim/${gift}/cancelled`;

  it("says the truth about the gift right now, and changes nothing whoever opens it (rule 4)", async () => {
    const { sharePath, code } = await withClaim(["Blender", "Kettle"]);
    const [blender, kettle] = await giftIds();
    // Kettle was never claimed. Blender is claimed. Opening these pages cancels and claims nothing.
    for (const method of ["GET", "HEAD"]) {
      const free = await get(resultPath(sharePath, kettle), { method });
      const held = await get(resultPath(sharePath, blender), { method });
      expect(free.status).toBe(200);
      expect(held.status).toBe(200);
      expectPrivateHeaders(free);
      expectPrivateHeaders(held);
      if (method === "GET") {
        const heldText = visibleText(await held.text());
        expect(heldText).toContain("Blender is claimed.");
        expect(heldText).toContain("Opening this page does not cancel anything.");
        expect(heldText).not.toContain("is available");
        expect(visibleText(await free.text())).toContain("Kettle is available.");
      }
    }
    expect(await claimedCodes()).toEqual([code]);
  });

  it("never says 'cancelled' on any answer, and has a way back to the list on the ones about a gift", async () => {
    const { sharePath, code } = await withClaim(["Blender", "Kettle"]);
    const [blender, kettle] = await giftIds();
    for (const gift of [blender, kettle]) {
      const html = await page(resultPath(sharePath, gift));
      expect(visibleText(html)).not.toMatch(/cancelled/i);
      expect(html).toContain(`href="${sharePath}"`);
      expect(html).not.toContain(code);
    }
  });

  it("has a title and head that name neither the gift nor the owner, whether the gift is claimed or available", async () => {
    const { sharePath } = await withClaim(["Blender", "Kettle"]);
    const [blender, kettle] = await giftIds(); // Blender is claimed, Kettle is available
    for (const [gift, name] of [[blender, "Blender"], [kettle, "Kettle"]] as const) {
      const response = await get(resultPath(sharePath, gift));
      expect(response.status, "a real result page, not a 404").toBe(200);
      const html = await response.text();
      expect(visibleText(html), "the gift is named in the page itself").toContain(name);
      const head = /<head>[\s\S]*<\/head>/.exec(html)![0];
      for (const word of ["Blender", "Kettle", "Ada", "birthday"]) expect(head, `${name}: ${word}`).not.toContain(word);
      expect(head).not.toMatch(/<meta[^>]+(description|og:)/);
    }
  });

  it("says 404 for a gift that is gone, a gift on another list, an unknown list and a gift number that is not one", async () => {
    const list = await withClaim(["Blender"]);
    const other = await listWithGifts(["Lamp"]);
    const [blender, lamp] = await giftIds();
    const cases: [string, string][] = [
      [resultPath(list.sharePath, lamp), "This gift is no longer on the list."],
      [resultPath(list.sharePath, 9999), "This gift is no longer on the list."],
      [`${list.sharePath}/claim/abc/cancelled`, "This gift is no longer on the list."],
      [`${list.sharePath}/claim/-1/cancelled`, "This gift is no longer on the list."],
      [resultPath(`/share/${"A".repeat(22)}`, blender), "This list no longer exists."],
      [resultPath(list.privatePath.replace("/manage/", "/share/"), blender), "This list no longer exists."],
    ];
    for (const [path, message] of cases) {
      const response = await get(path);
      expect(response.status, path).toBe(404);
      expectPrivateHeaders(response, path);
      expect(visibleText(await response.text()), path).toContain(message);
    }
    expect(other.sharePath).toBeTruthy();
  });

  it("refuses a posted form with a 405 and changes nothing", async () => {
    const { sharePath, code } = await withClaim(["Blender"]);
    const [blender] = await giftIds();
    const response = await post(resultPath(sharePath, blender), { code });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
    expectPrivateHeaders(response);
    expect(await claimedCodes()).toEqual([code]);
  });
});

describe("cancel codes stay secret", () => {
  it("are on no page but the friend's own cancel page: not the share page, the manage page or the pages after cancelling", async () => {
    const list = await listWithGifts(["Blender", "Kettle"]);
    const a = await claimGift(list.claimPaths[0]);
    const b = await claimGift(list.claimPaths[1]);
    const [blender, kettle] = await giftIds();
    const paths = [list.sharePath, list.privatePath, ...list.claimPaths, `${list.sharePath}/claim/${blender}/cancelled`, `${list.sharePath}/claim/${kettle}/cancelled`];
    const check = async (label: string) => {
      for (const path of paths) {
        const response = await get(path);
        const body = await response.text();
        for (const code of [a.code, b.code]) {
          expect(body, `${label} ${path}`).not.toContain(code);
          expect([...response.headers].join("\n"), `${label} ${path}`).not.toContain(code);
        }
        expect(body, `${label} ${path}`).not.toContain("/claim/" + a.code.slice(0, 6));
        expect(response.headers.get("set-cookie")).toBeNull();
      }
    };
    await check("claimed");
    const cancel = await cancelClaim(a.code);
    expect(cancel.headers.get("location")).not.toContain(a.code);
    await check("after a cancel");
  });

  it("are never written to the logs, even when the database breaks", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    const { code } = await withClaim();
    await get(`/claim/${code}`);
    await cancelClaim(code);
    await cancelClaim(code);
    await env.DB.prepare("DROP TABLE claims").run();
    for (const response of [await get(`/claim/${code}`), await cancelClaim(code)]) {
      expect(response.status).toBe(500);
      expect(await response.text()).not.toContain(code);
      expectPrivateHeaders(response);
    }
    expect(logs.flatMap((spy) => spy.mock.calls.flat().map(String)).join("\n")).not.toContain(code);
  });
});

describe("a gift name with code in it", () => {
  it("is shown as text on the cancel page and the page after", async () => {
    const list = await listWithGifts(['<b>Mug</b><img src=x onerror=alert(1)>']);
    const { code } = await claimGift(list.claimPaths[0]);
    const before = await page(`/claim/${code}`);
    const after = await page((await cancelClaim(code)).headers.get("location")!);
    for (const html of [before, after]) {
      expect(await countElements(html, ["b", "img"])).toBe(0);
      expect(html).toContain("&lt;b&gt;Mug");
    }
  });
});
