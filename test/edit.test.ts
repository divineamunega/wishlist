// The owner changes or removes gifts, and changes the list's details (ticket 7).
// Rules 6 (the date of a list that has passed), 7 (edits are safe) and 2 (the surprise is kept).
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  attributeOf,
  claimCount,
  claimGift,
  countElements,
  createList,
  errorLines,
  formFields,
  get,
  giftCount,
  giftIds,
  listCount,
  listItems,
  listWithGifts,
  openConfirmation,
  ownerGifts,
  post,
  postRaw,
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

const warning = "Someone may already have bought this";
const giftGone = "This gift is no longer on the list.";
const listGone = "This list no longer exists.";
const privateHeaders = { "referrer-policy": "same-origin", "x-robots-tag": "noindex", "cache-control": "no-store" };

const page = async (path: string) => (await get(path)).text();
const expectPrivateHeaders = (response: Response, label = "") => {
  for (const [name, value] of Object.entries(privateHeaders)) expect(response.headers.get(name), `${label} ${name}`).toBe(value);
};
const detailsPath = (list: { privatePath: string }) => `${list.privatePath}/details`;

// What is stored, read straight from the database: nothing a page shows proves that nothing was saved.
type GiftRow = { id: number; name: string; price: number | null; shop_link: string | null; note: string | null };
const giftRows = async () => (await env.DB.prepare("SELECT id, name, price, shop_link, note FROM gifts ORDER BY id").all<GiftRow>()).results;
const listRows = async () => (await env.DB.prepare("SELECT * FROM lists ORDER BY id").all()).results;

// A list with these gifts, and where each gift's Edit and Remove links go.
async function ownerList(names: string[], fields: Parameters<typeof createList>[0] = {}) {
  const list = await listWithGifts(names, fields);
  return { ...list, gifts: await ownerGifts(list.privatePath) };
}

describe("every gift has Edit and Remove beside the warning (rule 7)", () => {
  it("shows the warning, an Edit link and a Remove link in every gift's part of the page, claimed or not", async () => {
    const list = await ownerList(["Blender", "Kettle", "Toaster"]);
    await claimGift(list.claimPaths[1]);
    const html = await page(list.privatePath);
    const items = listItems(html);
    expect(items).toHaveLength(3);
    for (const [index, item] of items.entries()) {
      const text = visibleText(item);
      expect(text, `gift ${index}`).toContain(warning);
      expect(text, `gift ${index}`).toContain(`Edit ${list.gifts[index].name}`);
      expect(text, `gift ${index}`).toContain(`Remove ${list.gifts[index].name}`);
      expect(item, `gift ${index}`).toContain(`href="${list.gifts[index].edit}"`);
      expect(item, `gift ${index}`).toContain(`href="${list.gifts[index].remove}"`);
    }
    expect(html.split(warning)).toHaveLength(4);
  });

  it("is part of the page's own words, not a pop-up", async () => {
    const list = await ownerList(["Blender"]);
    const html = await page(list.privatePath);
    expect(visibleText(html)).toContain(warning);
    expect(html).not.toMatch(/confirm\(|alert\(|prompt\(|onclick|<dialog/i);
  });

  it("says it the same way for a gift nobody has claimed", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    expect((await page(list.privatePath)).split(warning)).toHaveLength(3);
  });

  it("points Edit and Remove at the gift's own pages under the private code, with the gift's number", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const ids = await giftIds();
    expect(list.gifts.map((gift) => gift.id)).toEqual(ids);
    for (const gift of list.gifts) {
      expect(gift.edit).toBe(`${list.privatePath}/gift/${gift.id}`);
      expect(gift.remove).toBe(`${list.privatePath}/gift/${gift.id}/remove`);
    }
  });

  it("names the gift in each link, so a screen reader can tell them apart", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const links = (await textLinks(await page(list.privatePath))).map((link) => link.text);
    expect(links).toEqual(expect.arrayContaining(["Edit Blender", "Remove Blender", "Edit Kettle", "Remove Kettle"]));
  });

  it("has no button on the manage page that removes anything: the only form there adds a gift", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const { forms } = await readCancelPage(await page(list.privatePath));
    expect(forms).toEqual([{ method: "post", action: list.privatePath, onsubmit: null }]);
  });

  it("is not on the friends' page: friends get no way to edit or remove, and no warning", async () => {
    const list = await ownerList(["Blender"]);
    const html = await page(list.sharePath);
    expect(html).not.toContain(warning);
    expect(html).not.toContain("/gift/");
    expect(html).not.toContain(list.privateCode);
    expect(visibleText(html)).not.toMatch(/\b(edit|remove)\b/i);
  });

  it("links to a page for changing the first name, event and date", async () => {
    const list = await ownerList(["Blender"]);
    const links = await textLinks(await page(list.privatePath));
    expect(links).toContainEqual({ href: detailsPath(list), text: "Change your name, event or date" });
  });
});

describe("opening the pages changes nothing", () => {
  it("leaves every gift, claim and list as it was, however many times and however the page is opened", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    await claimGift(list.claimPaths[0]);
    const before = { gifts: await giftRows(), lists: await listRows(), claims: await claimCount() };
    const paths = [list.gifts[0].edit, list.gifts[0].remove, list.gifts[1].remove, detailsPath(list)];
    for (let round = 0; round < 2; round++) {
      for (const path of paths) {
        for (const init of [undefined, { method: "HEAD" }, { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" } }]) {
          const response = await get(path, init);
          expect(response.status, path).toBe(200);
          await response.text();
        }
        expect((await get(`${path}?remove=1&name=Other&confirm=yes`)).status, path).toBe(200);
      }
    }
    expect({ gifts: await giftRows(), lists: await listRows(), claims: await claimCount() }).toEqual(before);
  });

  it("sends the privacy headers with every page, and says nothing about claims", async () => {
    const list = await ownerList(["Blender"]);
    await claimGift(list.claimPaths[0]);
    for (const path of [list.gifts[0].edit, list.gifts[0].remove, detailsPath(list)]) {
      const response = await get(path);
      expectPrivateHeaders(response, path);
      const html = await response.text();
      expect(html.toLowerCase(), path).not.toContain("claim");
      expect(html, path).not.toContain("Status:");
      expect(html, path).not.toContain("/share/");
    }
  });
});

describe("editing a gift", () => {
  it("shows a form with the gift's details in it, ready to change", async () => {
    const list = await ownerList(["Blender"]);
    await post(list.privatePath, { name: "Kettle", price: "25,000", shop_link: "https://shop.example/kettle", note: "The red one" });
    const gifts = await ownerGifts(list.privatePath);
    expect(await formFields(await page(gifts[0].edit))).toEqual({ name: "Blender", price: "", shop_link: "", note: "" });
    expect(await formFields(await page(gifts[1].edit))).toEqual({ name: "Kettle", price: "25000", shop_link: "https://shop.example/kettle", note: "The red one" });
  });

  it("works as a plain form: it posts to its own address, every box has a label, and there is a button", async () => {
    const list = await ownerList(["Blender"]);
    const html = await page(list.gifts[0].edit);
    const page_ = await readCancelPage(html);
    expect(page_.forms).toEqual([{ method: "post", action: list.gifts[0].edit, onsubmit: null }]);
    const labelled = page_.labels.map((label) => label.for);
    expect(labelled).toEqual(expect.arrayContaining(["name", "price", "shop_link", "note"]));
    expect(page_.buttons).toEqual([{ type: "submit", disabled: false, text: "Save changes" }]);
    expect(html).toContain("<h1>Edit Blender</h1>");
    expect(visibleText(html)).toContain(warning);
    expect(await countElements(html, ["script"])).toBe(0);
  });

  it("saves the new details and sends the owner back to the manage page with a 303 and the privacy headers", async () => {
    const list = await ownerList(["Blender"]);
    const response = await post(list.gifts[0].edit, { name: "Mixer", price: "30,000", shop_link: "https://shop.example/mixer", note: "Any colour" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${list.privatePath}?done=edited`);
    expectPrivateHeaders(response);
    for (const path of [list.privatePath, list.sharePath]) {
      const html = await page(path);
      expect(html, path).toContain("Mixer");
      expect(html, path).not.toContain("Blender");
      expect(html, path).toContain("₦30,000");
      expect(html, path).toContain("Any colour");
      expect(html, path).toContain('href="https://shop.example/mixer"');
    }
  });

  it("keeps the gift's number and its place in the order, and leaves the other gifts alone", async () => {
    const list = await ownerList(["First", "Second", "Third"]);
    const rowsBefore = await giftRows();
    await post(list.gifts[1].edit, { name: "Second, changed" });
    const rows = await giftRows();
    expect(rows.map((row) => row.id)).toEqual(rowsBefore.map((row) => row.id));
    expect(rows.map((row) => row.name)).toEqual(["First", "Second, changed", "Third"]);
    for (const path of [list.privatePath, list.sharePath]) {
      const html = await page(path);
      expect(html.indexOf("First")).toBeLessThan(html.indexOf("Second, changed"));
      expect(html.indexOf("Second, changed")).toBeLessThan(html.indexOf("Third"));
    }
  });

  it("can take away the price, the shop link and the note, which are then stored as nothing", async () => {
    const list = await ownerList([]);
    await post(list.privatePath, { name: "Kettle", price: "5000", shop_link: "https://shop.example/k", note: "Red" });
    const [gift] = await ownerGifts(list.privatePath);
    expect((await post(gift.edit, { name: "Kettle", price: " ", shop_link: "", note: "\u200b" })).status).toBe(303);
    expect(await giftRows()).toEqual([{ id: gift.id, name: "Kettle", price: null, shop_link: null, note: null }]);
    const html = await page(list.sharePath);
    expect(html).not.toContain("₦");
    expect(html).not.toContain("Note:");
    expect(html).not.toContain("shop.example");
  });

  it("ignores spaces around the details, like adding does", async () => {
    const list = await ownerList(["Blender"]);
    await post(list.gifts[0].edit, { name: "  Mixer \t", price: " 500 ", shop_link: "  https://shop.example/m  ", note: "  Soon  " });
    expect(await giftRows()).toEqual([{ id: list.gifts[0].id, name: "Mixer", price: 500, shop_link: "https://shop.example/m", note: "Soon" }]);
  });

  it("is a success to save a gift without changing anything, and changes nothing", async () => {
    const list = await ownerList(["Blender"]);
    const before = await giftRows();
    const response = await post(list.gifts[0].edit, { name: "Blender" });
    expect(response.status).toBe(303);
    expect(await giftRows()).toEqual(before);
  });

  it("still works when the list already holds 50 gifts", async () => {
    const list = await ownerList(["Gift 1"]);
    const listId = (await env.DB.prepare("SELECT id FROM lists").first<{ id: number }>())!.id;
    const insert = env.DB.prepare("INSERT INTO gifts (list_id, name) VALUES (?, ?)");
    await env.DB.batch(Array.from({ length: 49 }, (_, index) => insert.bind(listId, `Gift ${index + 2}`)));
    expect(await giftCount()).toBe(50);
    expect((await post(list.gifts[0].edit, { name: "Gift one, changed" })).status).toBe(303);
    expect(await giftCount()).toBe(50);
    expect((await giftRows())[0].name).toBe("Gift one, changed");
  });

  it("still works after the event date has passed, because the owner can always manage the list", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    setClock("2031-06-10T10:00:00Z");
    expect((await post(list.gifts[0].edit, { name: "Mixer" })).status).toBe(303);
    expect((await post(list.gifts[1].remove, {})).status).toBe(303);
    expect((await giftRows()).map((row) => row.name)).toEqual(["Mixer"]);
  });

  describe("keeps its claim (rule 7)", () => {
    it("leaves the gift claimed, with the same claim, after every detail is changed", async () => {
      const list = await ownerList(["Blender", "Kettle"]);
      const { code } = await claimGift(list.claimPaths[0]);
      const claimBefore = await env.DB.prepare("SELECT id, gift_id, cancel_code FROM claims").all();
      expect(claimBefore.results).toHaveLength(1);
      await post(list.gifts[0].edit, { name: "Mixer", price: "9000", shop_link: "https://shop.example/m", note: "New note" });
      expect((await env.DB.prepare("SELECT id, gift_id, cancel_code FROM claims").all()).results).toEqual(claimBefore.results);
      const share = visibleText(await page(list.sharePath));
      expect(share).toContain("Mixer");
      expect(share).toMatch(/Mixer.*Status: claimed.*Kettle.*Status: available/);
      expect(await page(list.privatePath)).toContain("1 of 2 gifts claimed");
      // The friend's own page still works, and shows the new name.
      expect(visibleText(await page(`/claim/${code}`))).toContain("You're getting Mixer.");
    });

    it("still lets the friend cancel with the cancel link they were given", async () => {
      const list = await ownerList(["Blender"]);
      const { code } = await claimGift(list.claimPaths[0]);
      await post(list.gifts[0].edit, { name: "Mixer" });
      expect((await post(`/claim/${code}`, {})).status).toBe(303);
      expect(await claimCount()).toBe(0);
      expect(visibleText(await page(list.sharePath))).toContain("Status: available");
    });

    it("keeps the claim when the details are refused, too", async () => {
      const list = await ownerList(["Blender"]);
      await claimGift(list.claimPaths[0]);
      expect((await post(list.gifts[0].edit, { name: "" })).status).toBe(400);
      expect(await claimCount()).toBe(1);
      expect((await giftRows())[0].name).toBe("Blender");
    });

    it("does not claim or free any other gift", async () => {
      const list = await ownerList(["Blender", "Kettle", "Toaster"]);
      await claimGift(list.claimPaths[2]);
      await post(list.gifts[0].edit, { name: "Mixer" });
      await post(list.gifts[2].edit, { name: "Oven" });
      expect(visibleText(await page(list.sharePath))).toMatch(/Mixer.*Status: available.*Kettle.*Status: available.*Oven.*Status: claimed/);
      expect(await claimCount()).toBe(1);
    });

    it("keeps a claim that a friend makes at the very moment of the edit", async () => {
      const list = await ownerList(["Blender"]);
      const code = await openConfirmation(list.claimPaths[0]);
      const [edit, claim] = await Promise.all([post(list.gifts[0].edit, { name: "Mixer" }), sendClaim(list.claimPaths[0], code)]);
      expect(edit.status).toBe(303);
      expect(claim.status).toBe(303);
      expect(await claimCount()).toBe(1);
      expect(visibleText(await page(list.sharePath))).toMatch(/Mixer.*Status: claimed/);
    });
  });

  describe("when the details are refused", () => {
    const typed = { name: "Mixer", price: "abc", shop_link: "https://shop.example/mixer", note: "Line one\nLine two" };

    it("answers 400 with no redirect and the privacy headers, and changes nothing", async () => {
      const list = await ownerList(["Blender"]);
      const before = await giftRows();
      const response = await post(list.gifts[0].edit, typed);
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expectPrivateHeaders(response);
      expect(await giftRows()).toEqual(before);
    });

    it("keeps everything the owner typed in the form, and says what is wrong and where", async () => {
      const list = await ownerList(["Blender"]);
      const html = await (await post(list.gifts[0].edit, typed)).text();
      expect(await formFields(html)).toEqual(typed);
      expect(errorLines(html)).toEqual({
        price: "Write the price as a whole number of naira, such as 25000 or 25,000. Decimals, signs and letters are not allowed.",
      });
      expect(html).toContain('<p role="alert">Some details need fixing. Nothing has been changed.</p>');
      expect(await attributeOf(html, "#price", "aria-invalid")).toBe("true");
      expect(await attributeOf(html, "#price", "aria-describedby")).toBe("price-error");
      expect(await attributeOf(html, "#name", "aria-invalid")).toBeNull();
    });

    it("lists every problem at once", async () => {
      const list = await ownerList(["Blender"]);
      const html = await (await post(list.gifts[0].edit, { name: " ", price: "0", shop_link: "javascript:alert(1)", note: "n".repeat(301) })).text();
      expect(Object.keys(errorLines(html)).sort()).toEqual(["name", "note", "price", "shop_link"]);
      expect(errorLines(html).name).toBe("Enter a name for the gift.");
    });

    it("shows typed HTML as text, never as markup, and does not cut long text short", async () => {
      const list = await ownerList(["Blender"]);
      const html = await (await post(list.gifts[0].edit, { name: '"><img src=x onerror=alert(1)>', price: "x", note: `<script>alert(1)</script>${"n".repeat(400)}` })).text();
      expect(await countElements(html, ["img", "script"])).toBe(0);
      expect((await formFields(html)).name).toBe('"><img src=x onerror=alert(1)>');
      expect((await formFields(html)).note).toBe(`<script>alert(1)</script>${"n".repeat(400)}`);
    });

    it("gives the same messages as adding a gift does, for the same mistakes", async () => {
      const list = await ownerList(["Blender"]);
      const mistakes: Record<string, string>[] = [
        {},
        { name: " " },
        { name: "a".repeat(101) },
        { name: "👋🏽".repeat(101) },
        { name: "Ok", price: "2,5000" },
        { name: "Ok", price: "0" },
        { name: "Ok", price: "100,000,001" },
        { name: "Ok", price: "12.50" },
        { name: "Ok", shop_link: "javascript:alert(1)" },
        { name: "Ok", shop_link: "shop.example" },
        { name: "Ok", shop_link: "https://shop.example/a b" },
        { name: "Ok", shop_link: `https://shop.example/${"x".repeat(500)}` },
        { name: "Ok", note: "n".repeat(301) },
        { name: "", price: "x", shop_link: "y", note: "n".repeat(301) },
      ];
      for (const mistake of mistakes) {
        const label = JSON.stringify(mistake).slice(0, 60);
        const adding = await post(list.privatePath, mistake);
        const editing = await post(list.gifts[0].edit, mistake);
        expect(adding.status, label).toBe(400);
        expect(editing.status, label).toBe(400);
        const messages = errorLines(await editing.text());
        expect(Object.keys(messages).length, label).toBeGreaterThan(0);
        expect(messages, label).toEqual(errorLines(await adding.text()));
      }
    });

    it("accepts the same good values as adding does, at the limits", async () => {
      const list = await ownerList(["Blender"]);
      const limits = { name: "a".repeat(100), price: "100,000,000", shop_link: `https://shop.example/${"x".repeat(478)}`, note: "n".repeat(300) };
      expect((await post(list.gifts[0].edit, limits)).status).toBe(303);
      expect((await giftRows())[0]).toMatchObject({ name: limits.name, price: 100_000_000, note: limits.note });
    });

    it("is a 400 and not a crash when what arrives is not a form", async () => {
      const list = await ownerList(["Blender"]);
      const response = await postRaw(list.gifts[0].edit, '{"name":"Mixer"}', "application/json");
      expect(response.status).toBe(400);
      expect(errorLines(await response.text()).name).toBe("Enter a name for the gift.");
      expect((await giftRows())[0].name).toBe("Blender");
    });
  });
});

describe("removing a gift", () => {
  it("shows a page that asks first, names the gift, repeats the warning and has one button that sends a form", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const response = await get(list.gifts[0].remove);
    expect(response.status).toBe(200);
    expectPrivateHeaders(response);
    const html = await response.text();
    const found = await readCancelPage(html);
    expect(html).toContain("<h1>Remove Blender?</h1>");
    expect(visibleText(html)).toContain(warning);
    expect(found.forms).toEqual([{ method: "post", action: list.gifts[0].remove, onsubmit: null }]);
    expect(found.buttons).toEqual([{ type: "submit", disabled: false, text: "Yes, remove Blender" }]);
    expect(found.boxes).toEqual([]);
    expect(await textLinks(html)).toContainEqual({ href: list.privatePath, text: "No, keep it" });
    expect(await giftCount()).toBe(2);
  });

  it("has the few lines of script that turn the button off while sending, and on again for the Back button", async () => {
    const list = await ownerList(["Blender"]);
    const html = await page(list.gifts[0].remove);
    expect(html).toContain("<script");
    expect(html).toContain("disabled = true");
    expect(html).toContain("pageshow");
    expect(html).toContain("disabled = false");
  });

  it("removes the gift when the button is pressed, and sends the owner to the manage page with a 303 and the privacy headers", async () => {
    const list = await ownerList(["Blender", "Kettle", "Toaster"]);
    const response = await post(list.gifts[1].remove, {});
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${list.privatePath}?done=removed`);
    expectPrivateHeaders(response);
    for (const path of [list.privatePath, list.sharePath]) {
      const html = await page(path);
      expect(html, path).not.toContain("Kettle");
      expect(html.indexOf("Blender"), path).toBeLessThan(html.indexOf("Toaster"));
    }
    expect(await page(list.privatePath)).toContain("0 of 2 gifts claimed");
    expect((await giftRows()).map((row) => row.name)).toEqual(["Blender", "Toaster"]);
  });

  it("takes the gift's claim with it, and the friend's cancel link then says the claim no longer exists", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const { code } = await claimGift(list.claimPaths[0]);
    await claimGift(list.claimPaths[1]);
    expect((await post(list.gifts[0].remove, {})).status).toBe(303);
    expect(await claimCount()).toBe(1);
    const gone = await get(`/claim/${code}`);
    expect(gone.status).toBe(404);
    expect(await gone.text()).toContain("This claim no longer exists.");
    expect(await page(list.privatePath)).toContain("1 of 1 gift claimed");
  });

  it("makes a friend who is about to claim it see 'This gift is no longer on the list.'", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const code = await openConfirmation(list.claimPaths[0]);
    await post(list.gifts[0].remove, {});
    const response = await sendClaim(list.claimPaths[0], code);
    expect(response.status).toBe(404);
    expect(await response.text()).toContain(giftGone);
    expect(await claimCount()).toBe(0);
  });

  it("never gives a removed gift's number to another gift", async () => {
    const list = await ownerList(["Blender"]);
    const [removed] = list.gifts;
    await post(removed.remove, {});
    await post(list.privatePath, { name: "Kettle" });
    const [kettle] = await ownerGifts(list.privatePath);
    expect(kettle.id).toBeGreaterThan(removed.id);
    expect((await get(removed.edit)).status).toBe(404);
  });

  it("is a 404 with a calm explanation when the button is pressed twice, and removes nothing else", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    expect((await post(list.gifts[0].remove, {})).status).toBe(303);
    const again = await post(list.gifts[0].remove, {});
    expect(again.status).toBe(404);
    expectPrivateHeaders(again);
    const html = await again.text();
    expect(html).toContain(giftGone);
    expect(visibleText(html)).toContain("If you just removed it, that worked, even if you pressed the button twice.");
    expect(await textLinks(html)).toContainEqual({ href: list.privatePath, text: "Back to your list" });
    expect((await giftRows()).map((row) => row.name)).toEqual(["Kettle"]);
  });

  it("removes a gift once when five presses arrive at the same moment, and nothing else", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const answers = await Promise.all(Array.from({ length: 5 }, () => post(list.gifts[0].remove, {})));
    expect(answers.map((answer) => answer.status).sort()).toEqual([303, 404, 404, 404, 404]);
    expect((await giftRows()).map((row) => row.name)).toEqual(["Kettle"]);
  });

  it("leaves no gift and no claim behind when a friend claims at the moment the owner removes", async () => {
    for (let round = 0; round < 5; round++) {
      const list = await ownerList(["Blender"]);
      const code = await openConfirmation(list.claimPaths[0]);
      const [removed, claimed] = await Promise.all([post(list.gifts[0].remove, {}), sendClaim(list.claimPaths[0], code)]);
      // Whichever came first, the gift is gone, and a claim on a gift that is gone is gone too.
      expect(removed.status, `round ${round}`).toBe(303);
      expect([303, 404], `round ${round}`).toContain(claimed.status);
      expect(await giftCount(), `round ${round}`).toBe(0);
      expect(await claimCount(), `round ${round}`).toBe(0);
    }
  });

  it("is still fine to remove the last gift, which leaves an empty list", async () => {
    const list = await ownerList(["Blender"]);
    await post(list.gifts[0].remove, {});
    expect(await page(list.privatePath)).toContain("You have not added any gifts yet.");
    expect(await page(list.sharePath)).toContain("No gifts have been added yet.");
  });
});

describe("a gift that is gone, or never was (races and wrong addresses)", () => {
  async function removedInAnotherTab() {
    const list = await ownerList(["Blender", "Kettle"]);
    const gift = list.gifts[0];
    // The owner has this page open in two tabs, and removes the gift in the other one.
    expect((await post(gift.remove, {})).status).toBe(303);
    return { list, gift };
  }

  it("says so on the edit and remove pages, with a 404 and a way back", async () => {
    const { list, gift } = await removedInAnotherTab();
    for (const path of [gift.edit, gift.remove]) {
      const response = await get(path);
      expect(response.status, path).toBe(404);
      expectPrivateHeaders(response, path);
      const html = await response.text();
      expect(html, path).toContain(giftGone);
      // It is the gift that is gone, not the list: the owner is told which, and the list is still there to go back to.
      expect(html, path).not.toContain(listGone);
      expect(await textLinks(html), path).toContainEqual({ href: list.privatePath, text: "Back to your list" });
    }
  });

  it("does not bring the gift back when the edit form is sent, and keeps what was typed in a form that adds it as a new gift", async () => {
    const { list, gift } = await removedInAnotherTab();
    const typed = { name: "Mixer", price: "9000", shop_link: "https://shop.example/m", note: "Soon" };
    const response = await post(gift.edit, typed);
    expect(response.status).toBe(404);
    expect(response.headers.get("location")).toBeNull();
    expectPrivateHeaders(response);
    const html = await response.text();
    expect(html).toContain(giftGone);
    expect(visibleText(html)).toContain("Nothing was saved.");
    expect(await formFields(html)).toEqual(typed);
    const { forms } = await readCancelPage(html);
    expect(forms).toEqual([{ method: "post", action: list.privatePath, onsubmit: null }]);
    expect(await giftRows()).toHaveLength(1);
    // Sending that form adds the gift, through the same path as any new gift.
    expect((await post(forms[0].action!, await formFields(html))).status).toBe(303);
    expect((await giftRows()).map((row) => row.name)).toEqual(["Kettle", "Mixer"]);
  });

  it("answers a gift that is gone with the 404 even when the typed details are also wrong", async () => {
    const { gift } = await removedInAnotherTab();
    const response = await post(gift.edit, { name: "", price: "abc" });
    expect(response.status).toBe(404);
    expect(await giftCount()).toBe(1);
  });

  it("answers an edit that arrives at the moment of the removal with success or the 404, and the gift is gone either way", async () => {
    for (let round = 0; round < 5; round++) {
      const list = await ownerList(["Blender"]);
      const [edit, removed] = await Promise.all([post(list.gifts[0].edit, { name: "Mixer" }), post(list.gifts[0].remove, {})]);
      expect(removed.status, `round ${round}`).toBe(303);
      expect([303, 404], `round ${round}`).toContain(edit.status);
      expect(await giftCount(), `round ${round}`).toBe(0);
    }
  });

  it("treats numbers that are not gift numbers, and numbers nobody has been given, as a gift that is not there", async () => {
    const list = await ownerList(["Blender"]);
    for (const id of ["0", "-1", "1.5", "01", "abc", "1e3", "99999999999999999999", "%20", "1%20", String(list.gifts[0].id + 1000)]) {
      for (const suffix of ["", "/remove"]) {
        const get_ = await get(`${list.privatePath}/gift/${id}${suffix}`);
        expect(get_.status, `GET ${id}${suffix}`).toBe(404);
        expect(await get_.text(), id).toContain(giftGone);
        const posted = await post(`${list.privatePath}/gift/${id}${suffix}`, { name: "Mixer" });
        expect(posted.status, `POST ${id}${suffix}`).toBe(404);
      }
    }
    expect((await giftRows()).map((row) => row.name)).toEqual(["Blender"]);
  });

  it("will not touch a gift on another list, even with the right gift number and a private code of its own", async () => {
    const ada = await ownerList(["Ada's blender"]);
    const chidi = await ownerList(["Chidi's kettle"], { first_name: "Chidi" });
    const theirs = chidi.gifts[0];
    const through = (suffix: string) => `${ada.privatePath}/gift/${theirs.id}${suffix}`;
    for (const suffix of ["", "/remove"]) {
      const response = await get(through(suffix));
      expect(response.status).toBe(404);
      const html = await response.text();
      expect(html).toContain(giftGone);
      expect(html).not.toContain("Chidi");
    }
    expect((await post(through(""), { name: "Taken over" })).status).toBe(404);
    expect((await post(through("/remove"), {})).status).toBe(404);
    expect((await giftRows()).map((row) => row.name)).toEqual(["Ada's blender", "Chidi's kettle"]);
  });

  it("cannot be done with the share code, or a code that is not a list's, and says the list no longer exists", async () => {
    const list = await ownerList(["Blender"]);
    const id = list.gifts[0].id;
    const { code: cancelCode } = await claimGift(list.claimPaths[0]);
    for (const code of [list.shareCode, cancelCode, "x".repeat(22), "nope"]) {
      for (const suffix of [`/gift/${id}`, `/gift/${id}/remove`, "/details"]) {
        const path = `/manage/${code}${suffix}`;
        const response = await get(path);
        expect(response.status, path).toBe(404);
        expectPrivateHeaders(response, path);
        const html = await response.text();
        expect(html, path).toContain(listGone);
        expect(html, path).not.toContain("Blender");
        const posted = await post(path, { name: "Mixer", first_name: "Eve", event: "party", event_date: "2031-07-01" });
        expect(posted.status, `POST ${path}`).toBe(404);
        expectPrivateHeaders(posted, `POST ${path}`);
        expect(await posted.text(), `POST ${path}`).toContain(listGone);
      }
    }
    expect((await giftRows()).map((row) => row.name)).toEqual(["Blender"]);
    expect(await listRows()).toHaveLength(1);
    expect((await listRows())[0]).toMatchObject({ first_name: "Ada" });
  });

  it("says the list no longer exists, and saves nothing, when the list went while the page was open", async () => {
    const list = await ownerList(["Blender"]);
    await env.DB.prepare("DELETE FROM lists").run();
    for (const [path, fields] of [
      [list.gifts[0].edit, { name: "Mixer" }],
      [list.gifts[0].remove, {}],
      [detailsPath(list), { first_name: "Eve", event: "party", event_date: "2031-07-01" }],
    ] as const) {
      const response = await post(path, fields);
      expect(response.status, path).toBe(404);
      expect(await response.text(), path).toContain(listGone);
    }
    expect(await giftCount()).toBe(0);
    expect(await listCount()).toBe(0);
  });
});

describe("changing the first name, event and date", () => {
  it("shows a form with what is there now", async () => {
    const list = await ownerList([], { first_name: "Ada", event: "birthday", event_date: "2031-06-01" });
    const response = await get(detailsPath(list));
    expect(response.status).toBe(200);
    expectPrivateHeaders(response);
    const html = await response.text();
    expect(await formFields(html)).toEqual({ first_name: "Ada", event: "birthday", event_date: "2031-06-01" });
    const found = await readCancelPage(html);
    expect(found.forms).toEqual([{ method: "post", action: detailsPath(list), onsubmit: null }]);
    expect(found.labels.map((label) => label.for)).toEqual(["first_name", "event", "event_date"]);
    expect(found.buttons).toEqual([{ type: "submit", disabled: false, text: "Save changes" }]);
    expect(await attributeOf(html, "#event_date", "type")).toBe("date");
    expect(await textLinks(html)).toContainEqual({ href: list.privatePath, text: "Back to your list" });
  });

  it("saves them and sends the owner to the manage page with a 303 and the privacy headers", async () => {
    const list = await ownerList(["Blender"]);
    const response = await post(detailsPath(list), { first_name: "Adaeze", event: "wedding", event_date: "2032-02-29" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${list.privatePath}?done=details`);
    expectPrivateHeaders(response);
    const manage = await page(list.privatePath);
    expect(manage).toContain("Adaeze's wedding wishlist");
    expect(manage).toContain("29 February 2032");
    expect(manage).not.toContain("birthday");
    const share = await page(list.sharePath);
    expect(share).toContain("Adaeze's wedding wishlist");
    expect(share).toContain("29 February 2032");
    expect(share).toContain("Blender");
  });

  it("changes nothing else: the two links, the gifts and the claims stay", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    await claimGift(list.claimPaths[0]);
    const giftsBefore = await giftRows();
    const listBefore = (await listRows())[0] as Record<string, unknown>;
    await post(detailsPath(list), { first_name: "Adaeze", event: "wedding", event_date: "2032-02-29" });
    expect(await giftRows()).toEqual(giftsBefore);
    expect(await claimCount()).toBe(1);
    expect((await listRows())[0]).toEqual({ ...listBefore, first_name: "Adaeze", event: "wedding", event_date: "2032-02-29" });
    expect((await get(list.privatePath)).status).toBe(200);
    expect((await get(list.sharePath)).status).toBe(200);
    expect(await page(list.privatePath)).toContain("1 of 2 gifts claimed");
  });

  it("only changes its own list", async () => {
    const ada = await ownerList(["Blender"]);
    await ownerList(["Kettle"], { first_name: "Chidi", event: "wedding" });
    await post(detailsPath(ada), { first_name: "Adaeze", event: "party", event_date: "2031-07-01" });
    const rows = (await listRows()) as { first_name: string; event: string }[];
    expect(rows.map((row) => [row.first_name, row.event])).toEqual([
      ["Adaeze", "party"],
      ["Chidi", "wedding"],
    ]);
  });

  it("ignores spaces around the details", async () => {
    const list = await ownerList([]);
    await post(detailsPath(list), { first_name: "  Adaeze ", event: " party\t", event_date: " 2031-07-01 " });
    expect(await listRows()).toMatchObject([{ first_name: "Adaeze", event: "party", event_date: "2031-07-01" }]);
  });

  it("is a success to save the same details again", async () => {
    const list = await ownerList([]);
    const before = await listRows();
    expect((await post(detailsPath(list), { first_name: "Ada", event: "birthday", event_date: "2031-06-01" })).status).toBe(303);
    expect(await listRows()).toEqual(before);
  });

  describe("when the details are refused", () => {
    const typed = { first_name: "Adaeze", event: "Ada's big day", event_date: "2031-02-30" };

    it("answers 400 with no redirect and the privacy headers, changes nothing, and keeps what was typed", async () => {
      const list = await ownerList([]);
      const before = await listRows();
      const response = await post(detailsPath(list), typed);
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expectPrivateHeaders(response);
      const html = await response.text();
      expect(await formFields(html)).toEqual(typed);
      expect(errorLines(html)).toEqual({ event_date: "That is not a real date. Use the form year-month-day, for example 2031-06-01." });
      expect(html).toContain('<p role="alert">Some details need fixing. Nothing has been changed.</p>');
      expect(await attributeOf(html, "#event_date", "aria-invalid")).toBe("true");
      expect(await listRows()).toEqual(before);
    });

    it("gives the same messages as making a list does, for the same mistakes", async () => {
      const list = await ownerList([]);
      const mistakes: Record<string, string>[] = [
        {},
        { first_name: " ", event: "party", event_date: "2031-07-01" },
        { first_name: "a".repeat(51), event: "party", event_date: "2031-07-01" },
        { first_name: "Ada", event: "", event_date: "2031-07-01" },
        { first_name: "Ada", event: "e".repeat(81), event_date: "2031-07-01" },
        { first_name: "Ada", event: "party", event_date: "" },
        { first_name: "Ada", event: "party", event_date: "tomorrow" },
        { first_name: "Ada", event: "party", event_date: "2031-02-29" },
        { first_name: "Ada", event: "party", event_date: "2031-04-30" },
        { first_name: "Ada", event: "party", event_date: "2031-04-01" },
        { first_name: "\u200b", event: "\u2800", event_date: "01/06/2031" },
      ];
      for (const mistake of mistakes) {
        const label = JSON.stringify(mistake);
        const creating = await post("/", mistake);
        const changing = await post(detailsPath(list), mistake);
        expect(creating.status, label).toBe(400);
        expect(changing.status, label).toBe(400);
        const messages = errorLines(await changing.text());
        expect(Object.keys(messages).length, label).toBeGreaterThan(0);
        expect(messages, label).toEqual(errorLines(await creating.text()));
      }
      expect(await listRows()).toHaveLength(1);
    });

    it("shows typed HTML as text and is a 400, not a crash, when what arrives is not a form", async () => {
      const list = await ownerList([]);
      const html = await (await post(detailsPath(list), { first_name: '"><img src=x onerror=alert(1)>', event: "<script>1</script>", event_date: "x" })).text();
      expect(await countElements(html, ["img", "script"])).toBe(0);
      expect((await postRaw(detailsPath(list), '{"first_name":"Eve"}', "application/json")).status).toBe(400);
      expect(await listRows()).toMatchObject([{ first_name: "Ada" }]);
    });
  });

  describe("a date that has passed (rule 6)", () => {
    // The list was made for 1 June 2031, and it is now 10 June.
    async function listThatHasPassed() {
      const list = await ownerList(["Blender"]);
      setClock("2031-06-10T10:00:00Z");
      return list;
    }
    const passed = "The event date cannot be before today. Today is 10 June 2031 in Nigeria.";

    it("can stay as it is while the owner changes their name or event", async () => {
      const list = await listThatHasPassed();
      const response = await post(detailsPath(list), { first_name: "Adaeze", event: "birthday party", event_date: "2031-06-01" });
      expect(response.status).toBe(303);
      expect(await listRows()).toMatchObject([{ first_name: "Adaeze", event: "birthday party", event_date: "2031-06-01" }]);
      expect(await page(list.sharePath)).toContain("1 June 2031");
    });

    it("is shown in the form, and the form does not stop itself from being sent", async () => {
      const list = await listThatHasPassed();
      const html = await page(detailsPath(list));
      expect((await formFields(html)).event_date).toBe("2031-06-01");
      // A date box with a "min" of today would make a browser refuse the unchanged date before it is sent.
      expect(await attributeOf(html, "#event_date", "min")).toBeNull();
    });

    it("is also unchanged when the box was sent with spaces around it", async () => {
      const list = await listThatHasPassed();
      expect((await post(detailsPath(list), { first_name: "Ada", event: "birthday", event_date: "  2031-06-01 " })).status).toBe(303);
    });

    it("cannot be changed to another date that has passed, with the same message as a new list gets", async () => {
      const list = await listThatHasPassed();
      for (const date of ["2031-05-31", "2031-06-02", "2031-06-09", "2020-01-01"]) {
        const response = await post(detailsPath(list), { first_name: "Ada", event: "birthday", event_date: date });
        expect(response.status, date).toBe(400);
        const html = await response.text();
        expect(errorLines(html), date).toEqual({ event_date: passed });
        expect((await formFields(html)).event_date, date).toBe(date);
      }
      expect(await listRows()).toMatchObject([{ event_date: "2031-06-01" }]);
    });

    it("can be changed to today or later, which is the same as for a new list", async () => {
      const list = await listThatHasPassed();
      expect((await post(detailsPath(list), { first_name: "Ada", event: "birthday", event_date: "2031-06-10" })).status).toBe(303);
      expect(await listRows()).toMatchObject([{ event_date: "2031-06-10" }]);
      expect((await post(detailsPath(list), { first_name: "Ada", event: "birthday", event_date: "2031-12-25" })).status).toBe(303);
      expect(await listRows()).toMatchObject([{ event_date: "2031-12-25" }]);
      expect(await attributeOf(await page(detailsPath(list)), "#event_date", "min")).toBe("2031-06-10");
    });

    it("counts today as Nigeria does: the day changes one hour before it does in UTC", async () => {
      const list = await listThatHasPassed();
      // One hour into the next day in Nigeria, still the old day in UTC: the 10th is already yesterday.
      setClock("2031-06-10T23:00:00Z");
      const refused = await post(detailsPath(list), { first_name: "Ada", event: "birthday", event_date: "2031-06-10" });
      expect(refused.status).toBe(400);
      expect(errorLines(await refused.text()).event_date).toBe("The event date cannot be before today. Today is 11 June 2031 in Nigeria.");
      // One second earlier it is still the 10th.
      setClock("2031-06-10T22:59:59Z");
      expect((await post(detailsPath(list), { first_name: "Ada", event: "birthday", event_date: "2031-06-10" })).status).toBe(303);
    });

    it("is judged against the date saved on the server, not against anything the form says", async () => {
      const list = await listThatHasPassed();
      const response = await post(detailsPath(list), {
        first_name: "Ada",
        event: "birthday",
        event_date: "2031-05-15",
        original_date: "2031-05-15",
        unchanged: "1",
        event_date_unchanged: "true",
      });
      expect(response.status).toBe(400);
      expect(await listRows()).toMatchObject([{ event_date: "2031-06-01" }]);
    });

    it("is not an excuse for other mistakes: a name that is missing is still refused", async () => {
      const list = await listThatHasPassed();
      const response = await post(detailsPath(list), { first_name: "", event: "birthday", event_date: "2031-06-01" });
      expect(response.status).toBe(400);
      expect(errorLines(await response.text())).toEqual({ first_name: "Enter your first name." });
    });

    it("still lets a list made for today stay as it is the next day", async () => {
      setClock("2031-06-01T10:00:00Z");
      const list = await ownerList([]);
      setClock("2031-06-02T10:00:00Z");
      expect((await post(detailsPath(list), { first_name: "Ada", event: "party", event_date: "2031-06-01" })).status).toBe(303);
    });
  });
});

describe("the surprise is kept on the owner's pages (rule 2)", () => {
  // The same list, the same presses, in one of three states: nothing claimed, the gift being worked on
  // claimed, or another gift claimed. Every answer is written down, so the three can be compared whole.
  async function everyAnswer(claimed: "nothing" | "this gift" | "another gift") {
    const list = await ownerList(["Blender", "Kettle", "Toaster"]);
    const target = list.gifts[1];
    const claimsBefore = await claimCount();
    if (claimed === "this gift") await claimGift(list.claimPaths[1]);
    if (claimed === "another gift") await claimGift(list.claimPaths[0]);
    expect(await claimCount(), claimed).toBe(claimsBefore + (claimed === "nothing" ? 0 : 1));

    const answers: [string, Awaited<ReturnType<typeof snapshot>>][] = [];
    const record = async (label: string, response: Response) => void answers.push([label, await snapshot(response, list)]);
    await record("edit page", await get(target.edit));
    await record("edit page, HEAD", await get(target.edit, { method: "HEAD" }));
    await record("remove page", await get(target.remove));
    await record("remove page, HEAD", await get(target.remove, { method: "HEAD" }));
    await record("edit refused", await post(target.edit, { name: "", price: "abc", shop_link: "x", note: "typed" }));
    await record("edit saved", await post(target.edit, { name: "Kettle 2", price: "5000" }));
    await record("edit saved again with no change", await post(target.edit, { name: "Kettle 2", price: "5000" }));
    await record("edit page after saving", await get(target.edit));
    await record("sent as a different kind of request", await sendAs(target.remove, { method: "DELETE", headers: { origin: "https://example.com" } }));
    await record("remove sent", await post(target.remove, {}));
    await record("remove sent again", await post(target.remove, {}));
    await record("edit page after removal", await get(target.edit));
    await record("remove page after removal", await get(target.remove));
    await record("edit sent after removal", await post(target.edit, { name: "Kettle 3" }));
    return answers;
  }

  it("answers exactly the same, in status, headers, redirects and page, for a claimed gift and an unclaimed one", async () => {
    const nothing = await everyAnswer("nothing");
    const thisGift = await everyAnswer("this gift");
    const another = await everyAnswer("another gift");
    // The list of answers is the thing being compared, so make sure it has the answers that matter in it.
    expect(nothing.map(([label, answer]) => `${label}: ${answer.status}`)).toEqual([
      "edit page: 200",
      "edit page, HEAD: 200",
      "remove page: 200",
      "remove page, HEAD: 200",
      "edit refused: 400",
      "edit saved: 303",
      "edit saved again with no change: 303",
      "edit page after saving: 200",
      "sent as a different kind of request: 405",
      "remove sent: 303",
      "remove sent again: 404",
      "edit page after removal: 404",
      "remove page after removal: 404",
      "edit sent after removal: 404",
    ]);
    for (const [index, [label, answer]] of nothing.entries()) {
      expect(thisGift[index][1], `${label} (this gift is claimed)`).toEqual(answer);
      expect(another[index][1], `${label} (another gift is claimed)`).toEqual(answer);
    }
  });

  it("gives the manage page the same links, warnings and order whichever gift is claimed", async () => {
    const views: string[] = [];
    for (const which of [null, 0, 1, 2]) {
      const list = await ownerList(["Blender", "Kettle", "Toaster"]);
      if (which !== null) await claimGift(list.claimPaths[which]);
      const response = await get(list.privatePath);
      const answer = await snapshot(response, list);
      // Ticket 8 added the "Clear all claims" button, which is off when nothing is claimed and a link when something is.
      // That follows the number of claims, which the owner may know, so it is left out here. test/clear-and-delete.test.ts
      // checks that it is the only difference, and that it is the same whichever gift is claimed.
      answer.html = answer.html.replace(/<p id="clear-claims">[\s\S]*?<\/p>/, "CLEAR");
      views.push(JSON.stringify(answer).replace(/\d+ of \d+ gifts? claimed/, "N of M gifts claimed"));
    }
    // It is the page with the new links that is being compared, not an old page that has none.
    expect(views[0].split(warning)).toHaveLength(4);
    expect(views[0].match(/Edit (Blender|Kettle|Toaster)/g)).toHaveLength(3);
    for (const view of views) expect(view).toBe(views[0]);
  });

  it("keeps cancel codes and claim words off every owner page, even after editing and a refused edit", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const { code } = await claimGift(list.claimPaths[0]);
    const answers = [
      await get(list.privatePath),
      await get(list.gifts[0].edit),
      await get(list.gifts[0].remove),
      await post(list.gifts[0].edit, { name: "" }),
      await post(list.gifts[0].edit, { name: "Mixer" }),
      await get(detailsPath(list)),
    ];
    for (const answer of answers) {
      const everyHeader = [...answer.headers].map(([name, value]) => `${name}: ${value}`).join("\n");
      expect(everyHeader).not.toContain(code);
      expect(everyHeader.toLowerCase()).not.toContain("claim");
      expect(await answer.text()).not.toContain(code);
    }
  });
});

describe("only a form sent from the owner's own browser changes anything", () => {
  const forms = (list: Awaited<ReturnType<typeof ownerList>>) =>
    [
      ["edit", list.gifts[0].edit, { name: "Mixer" }],
      ["remove", list.gifts[0].remove, {}],
      ["details", detailsPath(list), { first_name: "Eve", event: "party", event_date: "2031-07-01" }],
    ] as const;

  it("refuses forms sent from another website, and changes nothing", async () => {
    const list = await ownerList(["Blender"]);
    const before = { gifts: await giftRows(), lists: await listRows() };
    for (const [label, path, fields] of forms(list)) {
      for (const headers of [
        { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
        { origin: "https://evil.example", "sec-fetch-site": "same-site" },
        { origin: "null", "sec-fetch-site": "cross-site" },
        { origin: "https://evil.example", "sec-fetch-site": "" },
      ]) {
        const response = await post(path, fields, headers);
        expect(response.status, `${label} ${JSON.stringify(headers)}`).toBe(403);
        expect(response.headers.get("location")).toBeNull();
      }
    }
    expect({ gifts: await giftRows(), lists: await listRows() }).toEqual(before);
  });

  it("accepts a form from an older phone that sends no Sec-Fetch-Site", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    for (const [label, path, fields] of forms(list)) {
      const response = await sendAs(path, { method: "POST", body: new URLSearchParams(fields), headers: { origin: "https://example.com", referer: `https://example.com${path}` } });
      expect(response.status, label).toBe(303);
      expectPrivateHeaders(response, label);
    }
    expect((await giftRows()).map((row) => row.name)).toEqual(["Kettle"]);
  });

  it("answers any other kind of request with a 405 that says what is allowed, and changes nothing", async () => {
    const list = await ownerList(["Blender"]);
    const before = { gifts: await giftRows(), lists: await listRows() };
    for (const path of [list.privatePath, list.gifts[0].edit, list.gifts[0].remove, detailsPath(list), `/manage/${list.shareCode}/details`, "/manage/nope/gift/1/remove"]) {
      for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS"]) {
        const response = await sendAs(path, { method, headers: { origin: "https://example.com", "sec-fetch-site": "same-origin" } });
        expect(response.status, `${method} ${path}`).toBe(405);
        expect(response.headers.get("allow"), `${method} ${path}`).toBe("GET, HEAD, POST");
        expectPrivateHeaders(response, `${method} ${path}`);
      }
    }
    expect({ gifts: await giftRows(), lists: await listRows() }).toEqual(before);
  });
});

describe("the private headers are on every answer the new pages give", () => {
  it("covers success, refusal, redirect, gone and wrong-method answers alike", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const removed = (await ownerList(["Gone soon"], { first_name: "Eve" })).gifts[0];
    await post(removed.remove, {});
    const answers: [string, Response][] = [
      ["edit page", await get(list.gifts[0].edit)],
      ["edit page HEAD", await get(list.gifts[0].edit, { method: "HEAD" })],
      ["edit saved", await post(list.gifts[0].edit, { name: "Mixer" })],
      ["edit refused", await post(list.gifts[0].edit, { name: "" })],
      ["remove page", await get(list.gifts[1].remove)],
      ["remove sent", await post(list.gifts[1].remove, {})],
      ["remove sent again", await post(list.gifts[1].remove, {})],
      ["gift of another list", await get(`${list.privatePath}/gift/${removed.id}`)],
      ["details page", await get(detailsPath(list))],
      ["details saved", await post(detailsPath(list), { first_name: "Eve", event: "party", event_date: "2031-07-01" })],
      ["details refused", await post(detailsPath(list), {})],
      ["unknown list", await get("/manage/nope/gift/1")],
      ["manage page, wrong method", await sendAs(list.privatePath, { method: "PUT" })],
    ];
    for (const [label, answer] of answers) expectPrivateHeaders(answer, label);
  });
});

describe("the owner is told what just happened", () => {
  const statusText = async (html: string) => {
    let text = "";
    await new HTMLRewriter().on('[role="status"]', { text: (chunk) => void (text += chunk.text) }).transform(new Response(html)).text();
    return text;
  };

  it("says so on the page each form leads to", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const after = async (path: string, fields: Record<string, string>) => statusText(await page((await post(path, fields)).headers.get("location")!));
    expect(await after(list.gifts[0].edit, { name: "Mixer" })).toBe("Your changes to the gift are saved.");
    expect(await after(list.gifts[0].remove, {})).toBe("The gift is off your list.");
    expect(await after(detailsPath(list), { first_name: "Ada", event: "party", event_date: "2031-07-01" })).toBe("Your changes are saved.");
  });

  it("says nothing on a plain visit, for a word it does not know, or for text put in the address", async () => {
    const { privatePath } = await ownerList(["Blender"]);
    for (const query of ["", "?done=", "?done=nope", "?done=constructor", "?done=%3Cb%3Ehello%3C/b%3E"]) {
      const html = await page(privatePath + query);
      expect(await statusText(html), query).toBe("");
      expect(html, query).not.toContain("hello");
    }
  });

  it("keeps the message out of the private link the owner copies", async () => {
    const { privatePath } = await ownerList(["Blender"]);
    expect(await attributeOf(await page(`${privatePath}?done=edited`), "#private-link", "value")).toMatch(new RegExp(`${privatePath}$`));
  });
});

describe("what the review of ticket 7 asked for", () => {
  it("explains on the details page that a date that has passed can stay, before and after a refusal", async () => {
    const list = await ownerList(["Blender"], { event_date: "2031-06-01" });
    const note = "The date you saved, 1 June 2031, has passed. You can leave it as it is, or choose today or a later date.";
    expect(visibleText(await page(detailsPath(list)))).not.toContain("has passed");
    setClock("2031-06-10T12:00:00Z");
    expect(visibleText(await page(detailsPath(list)))).toContain(note);
    const refused = await post(detailsPath(list), { first_name: "Ada", event: "birthday", event_date: "2031-06-02" });
    expect(refused.status).toBe(400);
    expect(visibleText(await refused.text())).toContain(note);
  });

  it("shows what is wrong when a refused edit is of a gift that has gone", async () => {
    const list = await ownerList(["Blender"]);
    await post(list.gifts[0].remove, {});
    const response = await post(list.gifts[0].edit, { name: "Mixer", price: "12.50" });
    expect(response.status).toBe(404);
    const html = await response.text();
    expect(html).toContain('role="alert"');
    expect(Object.keys(errorLines(html))).toEqual(["price"]);
    expect(await formFields(html)).toMatchObject({ name: "Mixer", price: "12.50" });
  });

  it("has a script on the Remove page that finds the form and button that are really there", async () => {
    const list = await ownerList(["Blender"]);
    const html = await page(list.gifts[0].remove);
    // Text checks only: nothing here runs the script.
    expect(html).toContain('form = document.getElementById("remove-form")');
    expect(html).toContain('button = document.getElementById("remove-button")');
    expect(html).toMatch(/<form[^>]*id="remove-form"/);
    expect(html).toMatch(/<button[^>]*id="remove-button"/);
  });

  it("shows a gift named with HTML as plain text on the edit and remove pages", async () => {
    const name = '<img src=x onerror="alert(1)">';
    const list = await ownerList(["Blender"]);
    await post(list.gifts[0].edit, { name, note: "</textarea><b id=bold>&amp;" });
    for (const path of [list.gifts[0].edit, list.gifts[0].remove]) {
      const html = await page(path);
      expect(await countElements(html, ["img", "#bold"]), path).toBe(0);
      expect(html, path).toContain("&lt;img");
    }
    expect(await formFields(await page(list.gifts[0].edit))).toMatchObject({ name, note: "</textarea><b id=bold>&amp;" });
  });

  it("puts the private headers on an address under a private link that is not a page", async () => {
    const list = await ownerList(["Blender"]);
    for (const path of [`${list.privatePath}/gift`, `${list.privatePath}/nope`, "/nope"]) {
      const response = await get(path);
      expect(response.status, path).toBe(404);
      expectPrivateHeaders(response, path);
      const html = await response.text();
      expect(visibleText(html), path).toContain("There is no page at this address.");
      expect(html, path).not.toContain(list.privatePath);
    }
  });
});
