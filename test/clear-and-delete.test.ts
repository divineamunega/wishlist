// The owner clears every claim, or deletes the list (ticket 8).
// Rule 5 (the owner clearing all claims undoes them), rule 8 (dead links explain themselves), rule 2 (the
// surprise is kept) and rule 4 (opening a link never changes anything).
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  allButtons,
  cancelClaim,
  claimCount,
  claimGift,
  createList,
  everythingInTheDatabase,
  expectListGone,
  get,
  giftCount,
  listCount,
  listItems,
  listWithGifts,
  openConfirmation,
  ownerGifts,
  post,
  readCancelPage,
  sendAs,
  sendClaim,
  setClock,
  snapshot,
  TEST_NOW,
  textLinks,
  visibleText,
} from "./helpers";

beforeEach(() => setClock(TEST_NOW));

const listGone = "This list no longer exists.";
const giftGone = "This gift is no longer on the list.";
const claimGone = "This claim no longer exists.";
const privateHeaders = { "referrer-policy": "same-origin", "x-robots-tag": "noindex", "cache-control": "no-store" };

const page = async (path: string) => (await get(path)).text();
const text = async (path: string) => visibleText(await page(path));
const expectPrivateHeaders = (response: Response, label = "") => {
  for (const [name, value] of Object.entries(privateHeaders)) expect(response.headers.get(name), `${label} ${name}`).toBe(value);
};
const clearPath = (list: { privatePath: string }) => `${list.privatePath}/clear`;
const deletePath = (list: { privatePath: string }) => `${list.privatePath}/delete`;
const detailsPath = (list: { privatePath: string }) => `${list.privatePath}/details`;
const detailsFields = { first_name: "Eve", event: "party", event_date: "2031-07-01" };

// What is stored, read straight from the database: nothing a page shows proves that nothing was changed.
const rows = async (table: "lists" | "gifts" | "claims") => (await env.DB.prepare(`SELECT * FROM ${table} ORDER BY id`).all()).results;
const everything = everythingInTheDatabase;

// A list with these gifts, and where each gift's Edit and Remove links go. The names are unusual on purpose,
// so a page that shows any of them is easy to catch.
async function ownerList(names: string[], fields: Parameters<typeof createList>[0] = {}) {
  const list = await listWithGifts(names, { first_name: "Zainab", event: "naming ceremony", ...fields });
  return { ...list, gifts: await ownerGifts(list.privatePath) };
}
type OwnerList = Awaited<ReturnType<typeof ownerList>>;

// The words of the status line the owner sees at the top of the manage page, or of the create page.
const statusText = async (html: string) => {
  let found = "";
  await new HTMLRewriter().on('[role="status"]', { text: (chunk) => void (found += chunk.text) }).transform(new Response(html)).text();
  return found;
};

const clearedMessage = "All claims are cleared. Every gift can be claimed again.";
const nothingToClearMessage = "No gift was claimed, so there was nothing to clear. If you just cleared the claims, that worked, even if you pressed the button twice.";

describe("the manage page offers to clear the claims and to delete the list", () => {
  it("links to the warning page when something is claimed, and to the confirmation page to delete", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    await claimGift(list.claimPaths[1]);
    const html = await page(list.privatePath);
    const links = await textLinks(html);
    expect(links).toContainEqual({ href: clearPath(list), text: "Clear all claims" });
    expect(links).toContainEqual({ href: deletePath(list), text: "Delete this list" });
    // Nothing on the manage page clears or deletes by itself: its only form still adds a gift.
    expect((await readCancelPage(html)).forms).toEqual([{ method: "post", action: list.privatePath, onsubmit: null }]);
    expect(await allButtons(html)).not.toContainEqual(expect.objectContaining({ disabled: true, text: "Clear all claims" }));
  });

  it("turns the clear button off when nothing is claimed, and then has no way to the warning page", async () => {
    for (const names of [["Blender", "Kettle"], []]) {
      const list = await ownerList(names);
      const html = await page(list.privatePath);
      expect(await allButtons(html), names.join()).toContainEqual({ type: "button", disabled: true, text: "Clear all claims" });
      expect(await textLinks(html), names.join()).not.toContainEqual(expect.objectContaining({ href: clearPath(list) }));
      expect(html, names.join()).not.toContain("/clear");
      expect(visibleText(html), names.join()).toContain("Nothing is claimed yet, so there is nothing to clear.");
      // Deleting is always possible.
      expect(await textLinks(html), names.join()).toContainEqual({ href: deletePath(list), text: "Delete this list" });
    }
  });

  it("turns the button on when a gift is claimed, and off again when the last claim is cancelled or cleared", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const isOn = async () => (await textLinks(await page(list.privatePath))).some((link) => link.href === clearPath(list));
    expect(await isOn()).toBe(false);
    const first = await claimGift(list.claimPaths[0]);
    expect(await isOn()).toBe(true);
    await cancelClaim(first.code);
    expect(await isOn()).toBe(false);
    await claimGift(list.claimPaths[1]);
    expect(await isOn()).toBe(true);
    await post(clearPath(list), {});
    expect(await isOn()).toBe(false);
  });

  it("gives the manage page the same links, warnings and order whichever gift is claimed, and only the clear button differs from nothing claimed", async () => {
    const views: Awaited<ReturnType<typeof snapshot>>[] = [];
    for (const which of [null, 0, 1, 2]) {
      const list = await ownerList(["Blender", "Kettle", "Toaster"]);
      if (which !== null) await claimGift(list.claimPaths[which]);
      const answer = await snapshot(await get(list.privatePath), list);
      answer.html = answer.html.replace(/\d+ of \d+ gifts? claimed/, "N of M gifts claimed");
      views.push(answer);
    }
    // With one gift claimed, the page is the same whichever it is.
    expect(views[1]).toEqual(views[2]);
    expect(views[1]).toEqual(views[3]);
    // With nothing claimed it differs only by the clear button, which the number of claims already decides.
    const withoutControl = (html: string) => html.replace(/<p id="clear-claims">[\s\S]*?<\/p>/, "CLEAR");
    expect(views[0].html).not.toEqual(views[1].html);
    expect(withoutControl(views[0].html)).toEqual(withoutControl(views[1].html));
    expect(withoutControl(views[0].html)).toContain("CLEAR");
  });
});

describe("opening the pages changes nothing (rule 4)", () => {
  it("leaves every list, gift and claim as it was, for GET and HEAD, however many times and whatever the address says", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    await claimGift(list.claimPaths[0]);
    const before = await everything();
    for (const path of [clearPath(list), deletePath(list)]) {
      for (const query of ["", "?confirm=yes", "?done=cleared", "?clear=1&delete=1&confirm=1", "?_method=POST", "?method=delete"]) {
        for (const method of ["GET", "HEAD", "GET"]) {
          const response = await get(path + query, { method });
          expect(response.status, `${method} ${path}${query}`).toBe(200);
          expectPrivateHeaders(response, `${method} ${path}${query}`);
        }
      }
    }
    expect(await everything()).toEqual(before);
    expect(await text(list.privatePath)).toContain("1 of 2 gifts claimed");
  });

  it("answers any other kind of request with a 405 that says what is allowed, and changes nothing", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    const before = await everything();
    for (const path of [clearPath(list), deletePath(list), `/manage/${list.shareCode}/clear`, "/manage/nope/delete"]) {
      for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS"]) {
        const response = await sendAs(path, { method, headers: { origin: "https://example.com", "sec-fetch-site": "same-origin" } });
        expect(response.status, `${method} ${path}`).toBe(405);
        expect(response.headers.get("allow"), `${method} ${path}`).toBe("GET, HEAD, POST");
        expectPrivateHeaders(response, `${method} ${path}`);
      }
    }
    expect(await everything()).toEqual(before);
  });
});

describe("the warning before clearing", () => {
  it("is a page that asks first: it warns that genuine claims are wiped too, says how many, and has one button that sends a form", async () => {
    const list = await ownerList(["Blender", "Kettle", "Toaster"]);
    await claimGift(list.claimPaths[0]);
    await claimGift(list.claimPaths[2]);
    const response = await get(clearPath(list));
    expect(response.status).toBe(200);
    expectPrivateHeaders(response);
    const html = await response.text();
    const words = visibleText(html);
    expect(html).toContain("<h1>Clear all claims?</h1>");
    expect(words).toContain("2 of 3 gifts claimed");
    expect(words).toContain("wipes genuine claims too");
    expect(words).toContain("cancel link");
    expect(words).toContain("This claim no longer exists.");
    expect(words).toContain("cannot be undone");
    const found = await readCancelPage(html);
    expect(found.forms).toEqual([{ method: "post", action: clearPath(list), onsubmit: null }]);
    expect(found.buttons).toEqual([{ type: "submit", disabled: false, text: "Yes, clear all claims" }]);
    expect(found.boxes).toEqual([]);
    expect(await textLinks(html)).toContainEqual({ href: list.privatePath, text: "No, keep the claims" });
    expect(await claimCount()).toBe(2);
  });

  it("has the few lines of script that turn the button off while sending, and on again for the Back button", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    const html = await page(clearPath(list));
    expect(html).toContain("<script");
    expect(html).toContain("disabled = true");
    expect(html).toContain("pageshow");
    expect(html).toContain("disabled = false");
  });

  it("never says which gifts are claimed: it shows no gift's name at all, and is the same page whichever gift is", async () => {
    const answers: Awaited<ReturnType<typeof snapshot>>[] = [];
    for (const which of [0, 1, 2]) {
      const list = await ownerList(["Blender", "Kettle", "Toaster"]);
      await claimGift(list.claimPaths[which]);
      const response = await get(clearPath(list));
      const html = await response.clone().text();
      // It must be the warning page, not just a page without names.
      expect(response.status, `gift ${which}`).toBe(200);
      expect(html, `gift ${which}`).toContain("<h1>Clear all claims?</h1>");
      for (const name of ["Blender", "Kettle", "Toaster"]) expect(html, `gift ${which}`).not.toContain(name);
      expect(html).not.toMatch(/\/gift\/|\/claim\//);
      answers.push(await snapshot(response, list));
    }
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it("says there is nothing to clear, with no button, when nothing is claimed", async () => {
    const list = await ownerList(["Blender"]);
    const response = await get(clearPath(list));
    expect(response.status).toBe(200);
    expectPrivateHeaders(response);
    const html = await response.text();
    expect(html).toContain("<h1>There is nothing to clear.</h1>");
    expect(await allButtons(html)).toEqual([]);
    expect((await readCancelPage(html)).forms).toEqual([]);
    expect(await textLinks(html)).toContainEqual({ href: list.privatePath, text: "Back to your list" });
  });
});

describe("clearing the claims (rule 5)", () => {
  it("clears every claim when the button is pressed, and sends the owner to the manage page with a 303 and the privacy headers", async () => {
    const list = await ownerList(["Blender", "Kettle", "Toaster"]);
    await claimGift(list.claimPaths[0]);
    await claimGift(list.claimPaths[2]);
    const response = await post(clearPath(list), {});
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${list.privatePath}?done=cleared`);
    expectPrivateHeaders(response);
    expect(await response.text()).toBe("");
    expect(await claimCount()).toBe(0);
    const manage = await page(response.headers.get("location")!);
    expect(visibleText(manage)).toContain("0 of 3 gifts claimed");
    expect(await statusText(manage)).toBe(clearedMessage);
  });

  it("makes every gift available again on the share page, with a way to claim each, and keeps the gifts as they were", async () => {
    const list = await ownerList(["Blender", "Kettle", "Toaster"]);
    const giftsBefore = await rows("gifts");
    for (const path of list.claimPaths) await claimGift(path);
    expect(visibleText(await page(list.sharePath)).match(/Status: claimed/g)).toHaveLength(3);
    await post(clearPath(list), {});
    const html = await page(list.sharePath);
    expect(visibleText(html).match(/Status: available/g)).toHaveLength(3);
    expect(html).not.toContain("Status: claimed");
    expect(html.match(/href="\/share\/[^"]+\/claim\/\d+"/g)).toHaveLength(3);
    expect(await rows("gifts")).toEqual(giftsBefore);
    // The order of the gifts is the order they were added.
    expect(listItems(html).map((item) => /Blender|Kettle|Toaster/.exec(item)![0])).toEqual(["Blender", "Kettle", "Toaster"]);
  });

  it("makes every old cancel link say 'This claim no longer exists.', whether it is opened or its button is pressed", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const codes = [(await claimGift(list.claimPaths[0])).code, (await claimGift(list.claimPaths[1])).code];
    await post(clearPath(list), {});
    for (const code of codes) {
      const opened = await get(`/claim/${code}`);
      expect(opened.status).toBe(404);
      expectPrivateHeaders(opened);
      expect(visibleText(await opened.text())).toContain(claimGone);
      const pressed = await cancelClaim(code);
      expect(pressed.status).toBe(404);
      expect(visibleText(await pressed.text())).toContain(claimGone);
    }
    expect(await giftCount()).toBe(2);
  });

  it("lets a friend claim a cleared gift again, with a new cancel link, and the old link cancels nothing", async () => {
    const list = await ownerList(["Blender"]);
    const old = await claimGift(list.claimPaths[0]);
    await post(clearPath(list), {});
    const fresh = await claimGift(list.claimPaths[0]);
    expect(fresh.response.status).toBe(303);
    expect(fresh.code).not.toBe(old.code);
    expect((await cancelClaim(old.code)).status).toBe(404);
    expect(await claimCount()).toBe(1);
    expect((await get(`/claim/${fresh.code}`)).status).toBe(200);
    expect((await cancelClaim(fresh.code)).status).toBe(303);
    expect(await claimCount()).toBe(0);
  });

  it("turns the clear button off afterwards and makes the page that asked say there is nothing to clear", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    await post(clearPath(list), {});
    expect(await allButtons(await page(list.privatePath))).toContainEqual({ type: "button", disabled: true, text: "Clear all claims" });
    expect(await page(clearPath(list))).toContain("There is nothing to clear.");
  });

  it("is a calm 303 when the button is pressed twice, with its own words, and still clears nothing else", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    await claimGift(list.claimPaths[0]);
    const other = await ownerList(["Mixer"], { first_name: "Eve" });
    await claimGift(other.claimPaths[0]);
    expect((await post(clearPath(list), {})).headers.get("location")).toBe(`${list.privatePath}?done=cleared`);
    const again = await post(clearPath(list), {});
    expect(again.status).toBe(303);
    expect(again.headers.get("location")).toBe(`${list.privatePath}?done=nothingtoclear`);
    expectPrivateHeaders(again);
    expect(await statusText(await page(again.headers.get("location")!))).toBe(nothingToClearMessage);
    expect(await claimCount()).toBe(1);
  });

  it("clears once and calmly when five presses arrive at the same moment, with no error", async () => {
    const list = await ownerList(["Blender", "Kettle", "Toaster"]);
    for (const path of list.claimPaths) await claimGift(path);
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => post(clearPath(list), {})));
    for (const answer of answers) expect(answer.status).toBe(303);
    expect(answers.filter((answer) => answer.headers.get("location")!.endsWith("?done=cleared"))).toHaveLength(1);
    expect(answers.filter((answer) => answer.headers.get("location")!.endsWith("?done=nothingtoclear"))).toHaveLength(4);
    expect(await claimCount()).toBe(0);
  });

  it("clears only the claims of this list", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const other = await ownerList(["Mixer", "Fan"], { first_name: "Eve" });
    await claimGift(list.claimPaths[0]);
    await claimGift(list.claimPaths[1]);
    const kept = [(await claimGift(other.claimPaths[0])).code, (await claimGift(other.claimPaths[1])).code];
    const keptRows = (await rows("claims")).filter((row) => kept.includes((row as { cancel_code: string }).cancel_code));
    expect(keptRows).toHaveLength(2);
    await post(clearPath(list), {});
    expect(await rows("claims")).toEqual(keptRows);
    expect(visibleText(await page(other.privatePath))).toContain("2 of 2 gifts claimed");
    for (const code of kept) expect((await get(`/claim/${code}`)).status).toBe(200);
    expect(visibleText(await page(other.sharePath)).match(/Status: claimed/g)).toHaveLength(2);
    expect(await giftCount()).toBe(4);
    expect(await listCount()).toBe(2);
  });

  it("cannot be done with the share link, a cancel link or an address that is not a list's: the answer is that the list does not exist", async () => {
    const list = await ownerList(["Blender"]);
    const { code: cancelCode } = await claimGift(list.claimPaths[0]);
    const before = await everything();
    for (const code of [list.shareCode, cancelCode, "x".repeat(22), "nope"]) {
      const path = `/manage/${code}/clear`;
      for (const response of [await get(path), await post(path, {})]) {
        expect(response.status, path).toBe(404);
        expectPrivateHeaders(response, path);
        const words = visibleText(await response.text());
        expect(words, path).toContain(listGone);
        expect(words, path).not.toContain("Blender");
      }
    }
    expect(await everything()).toEqual(before);
  });

  it("still works after the event date has passed, because the owner can always manage the list", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    setClock("2031-06-05T10:00:00Z");
    expect((await post(clearPath(list), {})).headers.get("location")).toBe(`${list.privatePath}?done=cleared`);
    expect(await claimCount()).toBe(0);
  });

  it("keeps a claim that a friend makes after the clearing, and one made at the very moment is either cleared or kept, never half", async () => {
    for (let round = 0; round < 5; round++) {
      const list = await ownerList(["Blender", "Kettle"]);
      await claimGift(list.claimPaths[1]);
      const code = await openConfirmation(list.claimPaths[0]);
      const [cleared, claimed] = await Promise.all([post(clearPath(list), {}), sendClaim(list.claimPaths[0], code)]);
      expect(cleared.status, `round ${round}`).toBe(303);
      expect(claimed.status, `round ${round}`).toBe(303);
      // The older claim is always gone. The new one is there if it came after the clearing. (Earlier rounds'
      // lists are still in the database, so only this list's claims are counted.)
      const left = (await env.DB.prepare("SELECT COUNT(*) AS n FROM claims WHERE gift_id IN (SELECT id FROM gifts WHERE list_id = (SELECT id FROM lists WHERE private_code = ?))")
        .bind(list.privateCode)
        .first<{ n: number }>())!.n;
      expect([0, 1], `round ${round}`).toContain(left);
      // Whatever the state, the friend's cancel link tells the truth about it.
      expect((await get(`/claim/${code}`)).status, `round ${round}`).toBe(left === 1 ? 200 : 404);
      expect(await giftCount(), `round ${round}`).toBe(2 * (round + 1));
    }
  });
});

describe("the owner is told what just happened", () => {
  it("says so on the manage page, and only for the fixed words", async () => {
    const { privatePath } = await ownerList(["Blender"]);
    expect(await statusText(await page(`${privatePath}?done=cleared`))).toBe(clearedMessage);
    expect(await statusText(await page(`${privatePath}?done=nothingtoclear`))).toBe(nothingToClearMessage);
    for (const query of ["?done=Clear", "?done=cleared%20", "?done=deleted", "?done=%3Cb%3Ehello%3C/b%3E", "?done=cleared&done=nope"]) {
      const html = await page(privatePath + query);
      expect(await statusText(html), query).toBe(query === "?done=cleared&done=nope" ? clearedMessage : "");
      expect(html, query).not.toContain("hello");
    }
  });

  it("does not show it after a form is sent to the manage page, only after the redirect", async () => {
    const { privatePath } = await ownerList(["Blender"]);
    const answer = await post(`${privatePath}?done=cleared`, { name: "" });
    expect(await statusText(await answer.text())).toBe("");
  });
});

describe("the warning before deleting the list", () => {
  it("is a page that asks first: it says it is for good, which links stop working, and has one button that sends a form", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const response = await get(deletePath(list));
    expect(response.status).toBe(200);
    expectPrivateHeaders(response);
    const html = await response.text();
    const words = visibleText(html);
    expect(html).toContain("<h1>Delete your list for good?</h1>");
    expect(words).toContain("cannot be undone");
    expect(words).toContain("private link");
    expect(words).toContain("share link");
    expect(words).toContain("every claim");
    expect(words).toContain("This list no longer exists.");
    const found = await readCancelPage(html);
    expect(found.forms).toEqual([{ method: "post", action: deletePath(list), onsubmit: null }]);
    expect(found.buttons).toEqual([{ type: "submit", disabled: false, text: "Yes, delete my list for good" }]);
    expect(found.boxes).toEqual([]);
    expect(await textLinks(html)).toContainEqual({ href: list.privatePath, text: "No, keep my list" });
    expect(await listCount()).toBe(1);
  });

  it("has the few lines of script that turn the button off while sending, and on again for the Back button", async () => {
    const list = await ownerList(["Blender"]);
    const html = await page(deletePath(list));
    expect(html).toContain("disabled = true");
    expect(html).toContain("pageshow");
    expect(html).toContain("disabled = false");
  });

  it("is the same page whether nothing, one gift or every gift is claimed, and shows no gift's name (rule 2)", async () => {
    const answers: Awaited<ReturnType<typeof snapshot>>[] = [];
    for (const claimed of [[], [0], [1], [0, 1, 2]]) {
      const list = await ownerList(["Blender", "Kettle", "Toaster"]);
      for (const index of claimed) await claimGift(list.claimPaths[index]);
      const response = await get(deletePath(list));
      const html = await response.clone().text();
      expect(response.status, claimed.join()).toBe(200);
      expect(html, claimed.join()).toContain("<h1>Delete your list for good?</h1>");
      for (const name of ["Blender", "Kettle", "Toaster"]) expect(html, claimed.join()).not.toContain(name);
      answers.push(await snapshot(response, list));
    }
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });
});

describe("deleting the list", () => {
  it("deletes the list, its gifts and every claim when the button is pressed, and goes to the create page with a fixed word and nothing of the list in the address", async () => {
    const list = await ownerList(["Blender", "Kettle"], { first_name: "Zainab", event: "naming ceremony" });
    await claimGift(list.claimPaths[0]);
    expect(await claimCount()).toBe(1);
    const response = await post(deletePath(list), {});
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/?done=deleted");
    expectPrivateHeaders(response);
    expect(await response.text()).toBe("");
    // Nothing that belongs to the deleted list is left in any header.
    const everyHeader = [...response.headers].map(([name, value]) => `${name}: ${value}`).join("\n");
    for (const secret of [list.privateCode, list.shareCode, "Zainab", "naming"]) expect(everyHeader).not.toContain(secret);
    expect(await everything()).toEqual({ lists: [], gifts: [], claims: [] });
  });

  it("shows 'List deleted' on the create page after the redirect, above the form that makes a new list", async () => {
    const list = await ownerList(["Blender"]);
    const response = await post(deletePath(list), {});
    const create = await get(response.headers.get("location")!);
    expect(create.status).toBe(200);
    const html = await create.text();
    expect(await statusText(html)).toBe("List deleted");
    expect(html.indexOf("List deleted")).toBeLessThan(html.indexOf("Make my list"));
    expect((await readCancelPage(html)).forms).toEqual([{ method: "post", action: "/", onsubmit: null }]);
  });

  it("shows nothing on the create page for any other address: only the fixed word counts, never text from the address", async () => {
    for (const query of ["", "?done=", "?done=Deleted", "?done=deleted%20", "?done=cleared", "?done=List%20deleted", "?done=constructor", "?done=%3Cb%3Ehello%3C/b%3E", "?message=List%20deleted"]) {
      const html = await page(`/${query}`);
      expect(await statusText(html), query).toBe("");
      expect(html, query).not.toContain("hello");
      expect(visibleText(html), query).not.toContain("List deleted");
    }
    const html = await page("/?done=deleted");
    expect(html.match(/List deleted/g)).toHaveLength(1);
  });

  it("does not show it after a form is sent to the create page", async () => {
    const response = await post("/?done=deleted", { first_name: "", event: "", event_date: "" });
    expect(response.status).toBe(400);
    expect(await statusText(await response.text())).toBe("");
  });

  it("lets the owner make a new list afterwards, with new links, while every old link stays dead", async () => {
    const list = await ownerList(["Blender"]);
    await post(deletePath(list), {});
    const fresh = await createList({ first_name: "Zainab" });
    expect(fresh.privateCode).not.toBe(list.privateCode);
    expect(fresh.shareCode).not.toBe(list.shareCode);
    expect((await get(list.privatePath)).status).toBe(404);
    expect((await get(list.sharePath)).status).toBe(404);
    expect((await get(fresh.privatePath)).status).toBe(200);
    expect(await listCount()).toBe(1);
  });

  it("is a calm 404 when the button is pressed twice, and says that the first press worked", async () => {
    const list = await ownerList(["Blender"]);
    expect((await post(deletePath(list), {})).status).toBe(303);
    const again = await post(deletePath(list), {});
    expect(again.status).toBe(404);
    expectPrivateHeaders(again);
    expect(again.headers.get("location")).toBeNull();
    const words = visibleText(await again.text());
    expect(words).toContain(listGone);
    expect(words).toContain("If you just deleted it, that worked, even if you pressed the button twice.");
  });

  it("deletes once when five presses arrive at the same moment, and no press is an error", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    await claimGift(list.claimPaths[0]);
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => post(deletePath(list), {})));
    expect(answers.map((answer) => answer.status).sort()).toEqual([303, 404, 404, 404, 404]);
    expect(await everything()).toEqual({ lists: [], gifts: [], claims: [] });
  });

  it("deletes only this list, with its own gifts and claims, and leaves every other list exactly as it was", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const other = await ownerList(["Mixer", "Fan"], { first_name: "Eve" });
    await claimGift(list.claimPaths[0]);
    await claimGift(other.claimPaths[1]);
    const { code } = await claimGift(other.claimPaths[0]);
    const otherBefore = {
      list: (await rows("lists")).filter((row) => (row as { private_code: string }).private_code === other.privateCode),
      gifts: (await rows("gifts")).filter((row) => ["Mixer", "Fan"].includes((row as { name: string }).name)),
      claims: (await rows("claims")).filter((row) => (row as { gift_id: number }).gift_id > 2),
    };
    expect(otherBefore.claims).toHaveLength(2);
    await post(deletePath(list), {});
    const after = await everything();
    expect(after.lists).toEqual(otherBefore.list);
    expect(after.gifts).toEqual(otherBefore.gifts);
    expect(after.claims).toEqual(otherBefore.claims);
    expect(visibleText(await page(other.privatePath))).toContain("2 of 2 gifts claimed");
    expect((await get(other.sharePath)).status).toBe(200);
    expect((await get(`/claim/${code}`)).status).toBe(200);
  });

  it("cannot be done with the share link, a cancel link or an address that is not a list's, and then says the list does not exist", async () => {
    const list = await ownerList(["Blender"]);
    const { code: cancelCode } = await claimGift(list.claimPaths[0]);
    const before = await everything();
    for (const code of [list.shareCode, cancelCode, "x".repeat(22), "nope", list.privateCode.slice(0, -1), `${list.privateCode}x`]) {
      const path = `/manage/${code}/delete`;
      for (const response of [await get(path), await post(path, {})]) {
        expect(response.status, path).toBe(404);
        expectPrivateHeaders(response, path);
        const words = visibleText(await response.text());
        expect(words, path).toContain(listGone);
        expect(words, path).not.toContain("Blender");
      }
    }
    expect(await everything()).toEqual(before);
  });

  it("is not done by opening the pages of the list's other links, or by posting the delete form to a friend's address", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    const before = await everything();
    expect((await post(`${list.sharePath}/delete`, {})).status).toBe(404);
    expect((await post(list.sharePath, {})).status).toBe(405);
    expect((await post(list.privatePath, {})).status).toBe(400);
    expect(await everything()).toEqual(before);
  });
});

describe("every old link explains itself after the list is deleted (rule 8)", () => {
  async function deadLinks() {
    const list = await ownerList(["Blender", "Kettle"], { first_name: "Zainab", event: "naming ceremony" });
    const { code } = await claimGift(list.claimPaths[0]);
    const unclaimed = list.claimPaths[1];
    const giftId = list.gifts[0].id;
    const fields = { name: "Mixer", ...detailsFields };
    await post(deletePath(list), {});
    return {
      list,
      // [label, address, what a POST to it carries, what it must say, whether it is the owner's (private headers)]
      pages: [
        ["private link", list.privatePath, fields, listGone, true],
        ["share link", list.sharePath, null, listGone, false],
        ["claim page of a gift that was claimed", list.claimPaths[0], { code }, listGone, true],
        ["claim page of a gift that was not claimed", unclaimed, { code: "x".repeat(22) }, listGone, true],
        ["cancel link", `/claim/${code}`, {}, claimGone, true],
        ["page after cancelling", `${list.sharePath}/claim/${giftId}/cancelled`, null, listGone, true],
        ["edit a gift", list.gifts[0].edit, fields, listGone, true],
        ["remove a gift", list.gifts[0].remove, {}, listGone, true],
        ["change name, event or date", detailsPath(list), fields, listGone, true],
        ["clear all claims", clearPath(list), {}, listGone, true],
        ["delete the list", deletePath(list), {}, listGone, true],
        ["private link with a message", `${list.privatePath}?done=cleared`, null, listGone, true],
      ] as const,
    };
  }

  it("answers every one with a 404 and the right message, when opened", async () => {
    const { pages } = await deadLinks();
    expect(pages).toHaveLength(12);
    for (const [label, path, , message, owners] of pages) {
      for (const method of ["GET", "HEAD"]) {
        const response = await get(path, { method });
        expect(response.status, `${method} ${label}`).toBe(404);
        if (owners) expectPrivateHeaders(response, `${method} ${label}`);
        if (method === "GET") {
          const words = visibleText(await response.text());
          expect(words, label).toContain(message);
          // Not the message of another kind of link: a deleted list is not a gone gift.
          expect(words, label).not.toContain(message === listGone ? claimGone : listGone);
          expect(words, label).not.toContain(giftGone);
        }
      }
    }
  });

  it("answers every one that has a button the same way when its form is sent", async () => {
    const { pages } = await deadLinks();
    for (const [label, path, fields, message, owners] of pages) {
      if (!fields) continue;
      const response = await post(path, fields);
      expect(response.status, label).toBe(404);
      expect(response.headers.get("location"), label).toBeNull();
      if (owners) expectPrivateHeaders(response, label);
      const words = visibleText(await response.text());
      expect(words, label).toContain(message);
      expect(words, label).not.toContain(giftGone);
    }
    expect(await everything()).toEqual({ lists: [], gifts: [], claims: [] });
  });

  it("shows nothing of the deleted list on any of them: not the name, the event or a gift", async () => {
    const { pages } = await deadLinks();
    for (const [label, path] of pages) {
      const html = await page(path);
      for (const secret of ["Zainab", "naming", "Blender", "Kettle"]) expect(html, `${label} ${secret}`).not.toContain(secret);
    }
  });

  it("offers a way to make a new list from the pages about the list, and a calm word on the cancel link", async () => {
    const { pages } = await deadLinks();
    for (const [label, path, , message] of pages) {
      const html = await page(path);
      if (message === listGone) expect(await textLinks(html), label).toContainEqual({ href: "/", text: "Make a new list" });
    }
    expect(visibleText(await page(pages[4][1]))).toContain("If you just cancelled, that worked");
  });
});

describe("a list deleted at the same moment as another action (review of tickets 4 and 7)", () => {
  it("whichever way the race goes, when the owner deletes at the same moment as a save, a removal, an added gift, details or a claim", async () => {
    for (let round = 0; round < 10; round++) {
      const list = await ownerList(["Blender"]);
      const code = await openConfirmation(list.claimPaths[0]);
      const actions: [string, () => Promise<Response>, boolean][] = [
        ["save", () => post(list.gifts[0].edit, { name: "Mixer" }), true],
        ["remove", () => post(list.gifts[0].remove, {}), true],
        ["add", () => post(list.privatePath, { name: "Kettle" }), true],
        ["details", () => post(detailsPath(list), detailsFields), true],
        ["claim", () => sendClaim(list.claimPaths[0], code), false],
      ];
      const [label, action, owners] = actions[round % actions.length];
      const [deleted, other] = await Promise.all([post(deletePath(list), {}), action()]);
      expect(deleted.status, `${label} round ${round}`).toBe(303);
      // The other press either came first and worked, or came second and the list was gone. It never fails, and
      // never blames the gift.
      if (other.status === 404) await expectListGone(other, `${label} round ${round}`, owners);
      else expect(other.status, `${label} round ${round}`).toBe(303);
      expect(await everything(), `${label} round ${round}`).toEqual({ lists: [], gifts: [], claims: [] });
    }
  });
});

describe("a claim that arrives during a clear or a delete (rules 1 and 5)", () => {
  it("leaves no claim behind when the list is deleted at the same moment, and nothing is an error", async () => {
    for (let round = 0; round < 6; round++) {
      const list = await ownerList(["Blender", "Kettle"]);
      const code = await openConfirmation(list.claimPaths[round % 2]);
      const [deleted, claimed] = await Promise.all([post(deletePath(list), {}), sendClaim(list.claimPaths[round % 2], code)]);
      expect(deleted.status, `round ${round}`).toBe(303);
      expect([303, 404], `round ${round}`).toContain(claimed.status);
      if (claimed.status === 404) expect(visibleText(await claimed.text()), `round ${round}`).toContain(listGone);
      expect(await claimCount(), `round ${round}`).toBe(0);
      expect(await giftCount(), `round ${round}`).toBe(0);
      expect(await listCount(), `round ${round}`).toBe(0);
      // A claim that was made a moment before the deletion has a cancel link that says so afterwards.
      expect((await get(`/claim/${code}`)).status, `round ${round}`).toBe(404);
    }
  });

  it("leaves no claim behind when a claim, a clear and a delete all arrive together", async () => {
    for (let round = 0; round < 4; round++) {
      const list = await ownerList(["Blender", "Kettle", "Toaster"]);
      await claimGift(list.claimPaths[0]);
      const codes = await Promise.all([1, 2].map((index) => openConfirmation(list.claimPaths[index])));
      const answers = await Promise.all([
        post(clearPath(list), {}),
        post(deletePath(list), {}),
        sendClaim(list.claimPaths[1], codes[0]),
        sendClaim(list.claimPaths[2], codes[1]),
        post(clearPath(list), {}),
      ]);
      for (const [index, answer] of answers.entries()) expect([303, 404], `round ${round} answer ${index}`).toContain(answer.status);
      expect(answers[1].status, `round ${round}`).toBe(303);
      expect(await everything(), `round ${round}`).toEqual({ lists: [], gifts: [], claims: [] });
    }
  });
});

describe("only a form sent from the owner's own browser changes anything", () => {
  const forms = (list: OwnerList) => [
    ["clear", clearPath(list)],
    ["delete", deletePath(list)],
  ];

  it("refuses forms sent from another website, and changes nothing", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    const before = await everything();
    for (const [label, path] of forms(list)) {
      for (const headers of [
        { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
        { origin: "https://evil.example", "sec-fetch-site": "same-site" },
        { origin: "null", "sec-fetch-site": "cross-site" },
        { origin: "https://evil.example", "sec-fetch-site": "" },
      ]) {
        const response = await post(path, {}, headers);
        expect(response.status, `${label} ${JSON.stringify(headers)}`).toBe(403);
        expect(response.headers.get("location")).toBeNull();
      }
    }
    expect(await everything()).toEqual(before);
  });

  it("accepts a form from an older phone that sends no Sec-Fetch-Site", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    const send = (path: string) =>
      sendAs(path, { method: "POST", body: new URLSearchParams({}), headers: { origin: "https://example.com", referer: `https://example.com${path}` } });
    const cleared = await send(clearPath(list));
    expect(cleared.status).toBe(303);
    expect(cleared.headers.get("location")).toBe(`${list.privatePath}?done=cleared`);
    expectPrivateHeaders(cleared);
    expect(await claimCount()).toBe(0);
    const deleted = await send(deletePath(list));
    expect(deleted.status).toBe(303);
    expect(deleted.headers.get("location")).toBe("/?done=deleted");
    expect(await listCount()).toBe(0);
  });

  it("does not read anything from the form: a form that names another list or says 'confirm' cannot change what is cleared or deleted", async () => {
    const list = await ownerList(["Blender"]);
    const other = await ownerList(["Mixer"], { first_name: "Eve" });
    await claimGift(list.claimPaths[0]);
    await claimGift(other.claimPaths[0]);
    await post(clearPath(list), { private_code: other.privateCode, list: other.privateCode, code: other.shareCode });
    expect(await claimCount()).toBe(1);
    await post(deletePath(list), { private_code: other.privateCode, list: other.privateCode });
    expect(await listCount()).toBe(1);
    expect(visibleText(await page(other.privatePath))).toContain("1 of 1 gift claimed");
  });
});

describe("the private headers are on every answer the new pages give", () => {
  it("covers success, nothing to clear, redirect, gone and wrong-method answers alike", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    const answers: [string, Response][] = [
      ["clear page", await get(clearPath(list))],
      ["clear page, HEAD", await get(clearPath(list), { method: "HEAD" })],
      ["clear sent", await post(clearPath(list), {})],
      ["clear sent again", await post(clearPath(list), {})],
      ["clear page with nothing to clear", await get(clearPath(list))],
      ["delete page", await get(deletePath(list))],
      ["delete page, HEAD", await get(deletePath(list), { method: "HEAD" })],
      ["wrong method", await sendAs(deletePath(list), { method: "DELETE" })],
      ["delete sent", await post(deletePath(list), {})],
      ["delete sent again", await post(deletePath(list), {})],
      ["clear page, list gone", await get(clearPath(list))],
      ["delete page, list gone", await get(deletePath(list))],
      ["unknown list", await get("/manage/nope/clear")],
    ];
    for (const [label, answer] of answers) expectPrivateHeaders(answer, label);
  });

  it("has nothing but the app's own words in what the clear and delete answers say about claims (rule 2)", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const { code } = await claimGift(list.claimPaths[0]);
    const answers = [await get(clearPath(list)), await get(deletePath(list)), await post(clearPath(list), {}), await post(deletePath(list), {})];
    for (const answer of answers) {
      const everyHeader = [...answer.headers].map(([name, value]) => `${name}: ${value}`).join("\n");
      expect(everyHeader).not.toContain(code);
      expect(everyHeader.toLowerCase()).not.toContain("claim");
      expect(await answer.text()).not.toContain(code);
    }
  });
});
