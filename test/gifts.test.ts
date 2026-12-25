import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addGift, anchors, countElements, createList, get, giftCount, post, positions, postRaw, refusedGift, setClock, TEST_NOW } from "./helpers";

beforeEach(() => setClock(TEST_NOW));
afterEach(() => vi.restoreAllMocks());

const privateHeaders = { "referrer-policy": "same-origin", "x-robots-tag": "noindex", "cache-control": "no-store" };
const noGiftsYet = "No gifts have been added yet.";
const fullMessage = "Your list already has 50 gifts, the most it can hold. This gift was not added.";

const page = async (path: string) => (await get(path)).text();
const fillList = async (privatePath: string, howMany: number) => {
  for (let i = 1; i <= howMany; i++) await addGift(privatePath, { name: `Gift ${i}` });
};

describe("adding a gift on the manage page", () => {
  it("sends the owner back to the manage page with a 303, and the privacy headers", async () => {
    const { privatePath } = await createList();
    const response = await post(privatePath, { name: "Blender" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(privatePath);
    for (const [name, value] of Object.entries(privateHeaders)) {
      expect(response.headers.get(name), name).toBe(value);
    }
  });

  it("shows the gift's name, price, shop link and note on both pages", async () => {
    const { privatePath, sharePath } = await createList();
    await addGift(privatePath, { name: "Blender", price: "25,000", shop_link: "https://shop.example/blender", note: "The red one, please" });
    for (const path of [privatePath, sharePath]) {
      const html = await page(path);
      expect(html, path).toContain("Blender");
      expect(html, path).toContain("₦25,000");
      expect(html, path).toContain("The red one, please");
      expect(await anchors(html), path).toContainEqual({ href: "https://shop.example/blender", rel: "noopener noreferrer" });
    }
  });

  it("is fine with only a name: no price, link or note appear", async () => {
    const { privatePath, sharePath } = await createList();
    await addGift(privatePath, { name: "Blender" });
    for (const path of [privatePath, sharePath]) {
      const html = await page(path);
      expect(html, path).toContain("Blender");
      expect(html, path).not.toContain("₦");
      expect(html, path).not.toContain("Price:");
      expect(html, path).not.toContain("Note:");
      expect(html, path).not.toContain("null");
      expect(html, path).not.toContain("undefined");
      expect(await countElements(html, ["li"]), path).toBe(1);
    }
    expect((await anchors(await page(sharePath))).filter((a) => a.rel)).toEqual([]);
  });

  it("leaves out optional details that are empty or only spaces", async () => {
    const { privatePath, sharePath } = await createList();
    await addGift(privatePath, { name: "Blender", price: "  ", shop_link: "", note: "\u200b \u2800" });
    const html = await page(sharePath);
    expect(html).not.toContain("₦");
    expect((await anchors(html)).filter((a) => a.rel)).toEqual([]);
    expect(html).not.toContain("Note:");
  });

  it("ignores spaces around the details", async () => {
    const { privatePath, sharePath } = await createList();
    await addGift(privatePath, { name: "  Blender \t", price: " 500 ", shop_link: "  https://shop.example/b  ", note: "  Soon  " });
    const html = await page(sharePath);
    expect(html).toContain(">Blender<");
    expect(html).toContain("₦500");
    expect(await anchors(html)).toContainEqual({ href: "https://shop.example/b", rel: "noopener noreferrer" });
  });

  it("keeps the gifts of different lists apart", async () => {
    const ada = await createList();
    const chidi = await createList({ first_name: "Chidi", event: "wedding" });
    await addGift(ada.privatePath, { name: "Ada's blender" });
    await addGift(chidi.privatePath, { name: "Chidi's kettle" });
    for (const path of [ada.privatePath, ada.sharePath]) {
      const html = await page(path);
      expect(html).toContain("blender");
      expect(html).not.toContain("kettle");
    }
    for (const path of [chidi.privatePath, chidi.sharePath]) {
      const html = await page(path);
      expect(html).toContain("kettle");
      expect(html).not.toContain("blender");
    }
  });

  it("adds the gift to the list in the address, whatever other fields are sent", async () => {
    const ada = await createList();
    const chidi = await createList({ first_name: "Chidi", event: "wedding" });
    const response = await post(ada.privatePath, {
      name: "Blender",
      list_id: "2",
      private_code: chidi.privateCode,
      share_code: chidi.shareCode,
      code: chidi.privateCode,
    });
    expect(response.status).toBe(303);
    expect(await page(ada.sharePath)).toContain("Blender");
    expect(await page(chidi.sharePath)).not.toContain("Blender");
    expect(await giftCount()).toBe(1);
  });

  it("is not done by opening a link, even one with the details in it", async () => {
    const { privatePath, sharePath } = await createList();
    await get(`${privatePath}?name=Blender&price=500`);
    await get(`${sharePath}?name=Blender&price=500`);
    expect(await giftCount()).toBe(0);
  });
});

describe("the order of gifts (rule 2 and the builder notes)", () => {
  // Written backwards, and with prices going down, so a list sorted by name or price would look wrong.
  const added = ["Zulu", "Yankee", "X-ray", "Whiskey", "Victor", "Uniform", "Tango", "Sierra", "Romeo", "Quebec", "Papa", "Oscar"];

  it("is the order they were added, on the manage page and the share page", async () => {
    const { privatePath, sharePath } = await createList();
    for (const [i, name] of added.entries()) await addGift(privatePath, { name, price: String(1000 - i) });
    for (const path of [privatePath, sharePath]) {
      const where = positions(await page(path), added.map((name) => `>${name}<`));
      expect(where, path).not.toContain(-1);
      expect(where, path).toEqual([...where].sort((a, b) => a - b));
    }
  });

  it("puts a gift added later last, even when its name sorts first", async () => {
    const { privatePath, sharePath } = await createList();
    await addGift(privatePath, { name: "Mango" });
    await addGift(privatePath, { name: "Banana" });
    await addGift(privatePath, { name: "Apple" });
    for (const path of [privatePath, sharePath]) {
      const [mango, banana, apple] = positions(await page(path), [">Mango<", ">Banana<", ">Apple<"]);
      expect(mango, path).toBeGreaterThan(-1);
      expect(mango, path).toBeLessThan(banana);
      expect(banana, path).toBeLessThan(apple);
    }
  });
});

describe("a list with no gifts", () => {
  it("tells the owner there are none yet, and still offers the form to add one", async () => {
    const { manageHtml } = await createList();
    expect(manageHtml).toContain("You have not added any gifts yet.");
    expect(manageHtml).toContain("0 of 50 gifts");
    const form = /<form[^>]*>/.exec(manageHtml)![0];
    expect(form).toContain('method="post"');
    for (const field of ["name", "price", "shop_link", "note"]) expect(manageHtml).toContain(`name="${field}"`);
  });

  it("tells a friend there are none yet, and offers no form", async () => {
    const { sharePath } = await createList();
    const response = await get(sharePath);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(noGiftsYet);
    expect(await countElements(html, ["form", "li"])).toBe(0);
  });

  it("stops saying so on both pages once a gift is added", async () => {
    const { privatePath, sharePath } = await createList();
    await addGift(privatePath);
    expect(await page(privatePath)).not.toContain("You have not added any gifts yet.");
    expect(await page(privatePath)).toContain("1 of 50 gifts");
    expect(await page(sharePath)).not.toContain(noGiftsYet);
  });
});

describe("the share page with gifts (rule 3)", () => {
  it("has no sign of the private code or the manage page, and no form", async () => {
    const { privatePath, privateCode, sharePath } = await createList();
    await addGift(privatePath, { name: "Blender", shop_link: "https://shop.example/blender" });
    const response = await get(sharePath);
    const html = await response.text();
    expect(html).toContain("Blender");
    expect(html).not.toContain(privateCode);
    expect(html).not.toContain("/manage/");
    expect([...response.headers].join("\n")).not.toContain(privateCode);
    expect(await countElements(html, ["form", "input", "textarea", "button"])).toBe(0);
  });
});

describe("only the private link can add a gift", () => {
  it("adds nothing when the form is sent to the share address, and the share page stays as it was", async () => {
    const { sharePath } = await createList();
    const before = await page(sharePath);
    const response = await post(sharePath, { name: "Blender" });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
    expect(await giftCount()).toBe(0);
    expect(await page(sharePath)).toBe(before);
  });

  it("adds nothing when the share code is used in the manage address", async () => {
    const { shareCode } = await createList();
    const response = await post(`/manage/${shareCode}`, { name: "Blender" });
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("This list no longer exists.");
    expect(await giftCount()).toBe(0);
  });

  it("adds nothing when the private code is used in the share address", async () => {
    const { privateCode } = await createList();
    const response = await post(`/share/${privateCode}`, { name: "Blender" });
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("This list no longer exists.");
    expect(await giftCount()).toBe(0);
  });

  for (const kind of ["manage", "share"]) {
    it(`says "This list no longer exists." with status 404 for an unknown code on a ${kind} address, and adds nothing`, async () => {
      await createList();
      for (const code of ["A".repeat(22), "x", "%00", "' OR 1=1 --", "a".repeat(3000)]) {
        const response = await post(`/${kind}/${code}`, { name: "Blender" });
        expect(response.status, code.slice(0, 20)).toBe(404);
        expect(await response.text(), code.slice(0, 20)).toContain("This list no longer exists.");
      }
      expect(await giftCount()).toBe(0);
    });
  }

  it("sends the privacy headers with the answer for an unknown manage code", async () => {
    const response = await post(`/manage/${"A".repeat(22)}`, { name: "Blender" });
    for (const [name, value] of Object.entries(privateHeaders)) {
      expect(response.headers.get(name), name).toBe(value);
    }
  });
});

describe("forms from other websites (builder notes)", () => {
  it("refuses a gift sent from another website, and saves nothing", async () => {
    const { privatePath } = await createList();
    const response = await post(privatePath, { name: "Blender" }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    expect(response.status).toBe(403);
    expect(await giftCount()).toBe(0);
  });

  it("refuses it when only the Origin header, or only Sec-Fetch-Site, says it came from elsewhere", async () => {
    const { privatePath } = await createList();
    expect((await post(privatePath, { name: "Blender" }, { origin: "https://evil.example", "sec-fetch-site": "" })).status).toBe(403);
    expect((await post(privatePath, { name: "Blender" }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post(privatePath, { name: "Blender" }, { "sec-fetch-site": "same-site" })).status).toBe(403);
    expect(await giftCount()).toBe(0);
  });

  it("accepts a form from an older phone, which sends Origin but not Sec-Fetch-Site", async () => {
    const { privatePath } = await createList();
    const response = await post(privatePath, { name: "Blender" }, { "sec-fetch-site": "" });
    expect(response.status).toBe(303);
    expect(await giftCount()).toBe(1);
  });
});

describe("text and the size of a list (rule 9)", () => {
  it("is refused with a message when the name is missing, or only spaces or invisible characters", async () => {
    const { privatePath } = await createList();
    for (const blank of ["", "   ", "\t\n ", "\u00a0", "\u200b", "\u2800", "\u3164 \u3164"]) {
      expect(await refusedGift(privatePath, { name: blank }), JSON.stringify(blank)).toContain("Enter a name for the gift.");
    }
    expect(await refusedGift(privatePath, { price: "500" })).toContain("Enter a name for the gift.");
    expect(await giftCount()).toBe(0);
  });

  const cases = [
    { field: "name", limit: 100, tooLong: "The gift name must be 100 characters or fewer. Yours is 101." },
    { field: "note", limit: 300, tooLong: "The note must be 300 characters or fewer. Yours is 301." },
  ];

  for (const { field, limit, tooLong } of cases) {
    describe(field, () => {
      it(`is accepted at exactly ${limit} characters, and shown in full`, async () => {
        const { privatePath, sharePath } = await createList();
        await addGift(privatePath, { name: "Blender", [field]: "a".repeat(limit) });
        expect(await page(sharePath)).toContain("a".repeat(limit));
      });

      it(`is accepted at ${limit} characters plus spaces around them`, async () => {
        const { privatePath } = await createList();
        await addGift(privatePath, { name: "Blender", [field]: `  ${"a".repeat(limit)}  ` });
      });

      it(`is refused at ${limit + 1} characters, says how long it was, saves nothing and gives the text back whole`, async () => {
        const { privatePath } = await createList();
        const html = await refusedGift(privatePath, { name: "Blender", [field]: "a".repeat(limit + 1) });
        expect(html).toContain(tooLong);
        expect(html).toContain("a".repeat(limit + 1));
        expect(await giftCount()).toBe(0);
      });

      it("counts what a person sees as one character, even when it is stored as several parts", async () => {
        const { privatePath, sharePath } = await createList();
        for (const one of ["🎁", "👋🏽", "🇳🇬", "👨‍👩‍👧‍👦", "e\u0323\u0301"]) {
          await addGift(privatePath, { name: "Blender", [field]: one.repeat(limit) });
          expect(await page(sharePath)).toContain(one.repeat(limit));
          expect(await refusedGift(privatePath, { name: "Blender", [field]: one.repeat(limit + 1) }), one).toContain(tooLong);
        }
      });

      it("is refused when a few characters hide a huge amount of text", async () => {
        const { privatePath } = await createList();
        const hidden = limit * 20 + 100; // far more parts than the limit could ever need
        expect(await refusedGift(privatePath, { name: "Blender", [field]: "e" + "\u0301".repeat(hidden) })).toContain(`characters or fewer. Yours is ${hidden + 1}.`);
      });
    });
  }

  it("makes the note optional, but still checks it when it is there", async () => {
    const { privatePath } = await createList();
    await addGift(privatePath, { name: "Blender" });
    await addGift(privatePath, { name: "Kettle", note: "" });
    expect(await giftCount()).toBe(2);
  });

  describe("at most 50 gifts a list", () => {
    it("accepts the 50th gift", async () => {
      const { privatePath, sharePath } = await createList();
      await fillList(privatePath, 49);
      await addGift(privatePath, { name: "Gift 50" });
      expect(await giftCount()).toBe(50);
      expect(await page(privatePath)).toContain("50 of 50 gifts");
      expect(await page(sharePath)).toContain(">Gift 50<");
    });

    it("refuses the 51st with a clear message, gives back what was typed, and saves nothing", async () => {
      const { privatePath, sharePath } = await createList();
      await fillList(privatePath, 50);
      const html = await refusedGift(privatePath, { name: "One too many", price: "1,500", shop_link: "https://shop.example/x", note: "Too late" });
      expect(html).toContain(fullMessage);
      expect(html).toContain('value="One too many"');
      expect(html).toContain('value="1,500"');
      expect(html).toContain('value="https://shop.example/x"');
      expect(html).toContain(">Too late</textarea>");
      expect(await giftCount()).toBe(50);
      expect(await page(sharePath)).not.toContain("One too many");
      expect(await page(privatePath)).not.toContain("One too many");
    });

    it("keeps refusing after it is full, with the privacy headers on the refusal", async () => {
      const { privatePath } = await createList();
      await fillList(privatePath, 50);
      for (let i = 0; i < 3; i++) {
        const response = await post(privatePath, { name: "One too many" });
        expect(response.status).toBe(400);
        for (const [name, value] of Object.entries(privateHeaders)) expect(response.headers.get(name), name).toBe(value);
      }
      expect(await giftCount()).toBe(50);
    });

    it("counts each list on its own: a full list does not stop another list", async () => {
      const full = await createList();
      const other = await createList({ first_name: "Chidi" });
      await fillList(full.privatePath, 50);
      await addGift(other.privatePath, { name: "Kettle" });
      expect(await giftCount()).toBe(51);
    });

    it("saves exactly one when two gifts arrive at the same moment and there is room for one", async () => {
      const { privatePath } = await createList();
      await fillList(privatePath, 49);
      const responses = await Promise.all([post(privatePath, { name: "First" }), post(privatePath, { name: "Second" })]);
      expect(responses.map((r) => r.status).sort()).toEqual([303, 400]);
      expect(await giftCount()).toBe(50);
    });

    it("saves exactly five when ten arrive at the same moment and there is room for five", async () => {
      const { privatePath } = await createList();
      await fillList(privatePath, 45);
      const responses = await Promise.all(Array.from({ length: 10 }, (_, i) => post(privatePath, { name: `Rush ${i}` })));
      const statuses = responses.map((r) => r.status);
      expect(statuses.filter((s) => s === 303)).toHaveLength(5);
      expect(statuses.filter((s) => s === 400)).toHaveLength(5);
      expect(await giftCount()).toBe(50);
    });
  });
});

describe("a refused gift form", () => {
  it("lists every problem at once, and gives back everything that was typed", async () => {
    const { privatePath } = await createList();
    const html = await refusedGift(privatePath, { name: " ", price: "12.50", shop_link: "javascript:alert(1)", note: "n".repeat(301) });
    expect(html).toContain("Enter a name for the gift.");
    expect(html).toContain("Write the price as a whole number of naira");
    expect(html).toContain("Write the shop link as a complete address");
    expect(html).toContain("The note must be 300 characters or fewer. Yours is 301.");
    expect(html).toContain('value="12.50"');
    expect(html).toContain('value="javascript:alert(1)"');
    expect(html).toContain("n".repeat(301));
    expect(await giftCount()).toBe(0);
  });

  it("names only the fields that are wrong", async () => {
    const { privatePath } = await createList();
    const html = await refusedGift(privatePath, { name: "Blender", price: "abc", shop_link: "https://shop.example/b", note: "Fine" });
    expect(html).toContain("Write the price as a whole number of naira");
    expect(html).not.toContain("Enter a name for the gift.");
    expect(html).not.toContain("Write the shop link as a complete address");
    expect(html).not.toContain("The note must be");
    expect(html).not.toContain(fullMessage);
    expect(html).toContain('value="Blender"');
  });

  it("keeps the privacy headers, the list's own details and the gifts already saved", async () => {
    const { privatePath } = await createList();
    await addGift(privatePath, { name: "Blender" });
    const response = await post(privatePath, { name: "" });
    expect(response.status).toBe(400);
    for (const [name, value] of Object.entries(privateHeaders)) expect(response.headers.get(name), name).toBe(value);
    const html = await response.text();
    expect(html).toContain("Ada's birthday wishlist");
    expect(html).toContain(">Blender<");
    expect(html).toContain("1 of 50 gifts");
  });

  it("does not make a gift, and the next good form still works", async () => {
    const { privatePath } = await createList();
    await refusedGift(privatePath, { name: "" });
    expect(await giftCount()).toBe(0);
    await addGift(privatePath);
    expect(await giftCount()).toBe(1);
  });

  it("is refused, not a crash, when what arrives is not a form", async () => {
    const { privatePath } = await createList();
    const response = await postRaw(privatePath, '{"name":"Blender"}', "application/json");
    expect(response.status).toBe(400);
    expect(await giftCount()).toBe(0);
  });
});

describe("what the owner types is shown as text and never run", () => {
  const tricky = {
    name: '<b>Blender</b> & <script>alert("hi")</script>',
    note: '</textarea><img src=x onerror=alert(1)> <i>"note"</i>',
  };
  const noMarkup = ["b", "script", "img", "i"];

  it("on the manage page and the share page, for the name and the note", async () => {
    const { privatePath, sharePath } = await createList();
    await addGift(privatePath, { ...tricky, price: "500", shop_link: "https://shop.example/x" });
    for (const path of [privatePath, sharePath]) {
      const html = await page(path);
      expect(await countElements(html, noMarkup), path).toBe(0);
      expect(html, path).toContain("&lt;b&gt;Blender&lt;/b&gt;");
      expect(html, path).toContain("&lt;img src=x onerror=alert(1)&gt;");
    }
  });

  it("in a link, which stays one link and cannot add markup", async () => {
    const { privatePath, sharePath } = await createList();
    await addGift(privatePath, { name: "Blender", shop_link: 'https://shop.example/"><b>x</b>' });
    for (const path of [privatePath, sharePath]) {
      const html = await page(path);
      expect(await countElements(html, ["b"]), path).toBe(0);
      expect((await anchors(html)).filter((a) => a.rel), path).toEqual([{ href: 'https://shop.example/"><b>x</b>', rel: "noopener noreferrer" }]);
    }
  });

  it("in every field of a refused form, where the form shows it again", async () => {
    const { privatePath } = await createList();
    const html = await refusedGift(privatePath, {
      name: '"><img src=x onerror=alert(1)>',
      price: '"><script>alert(1)</script>',
      shop_link: '"><b>x</b>',
      note: "</textarea><img src=x onerror=alert(2)>" + "n".repeat(300),
    });
    expect(await countElements(html, noMarkup)).toBe(0);
    expect(await countElements(html, ["textarea"])).toBe(1);
    expect(await countElements(html, ["form"])).toBe(1);
    expect(html).toContain("&lt;img src=x onerror=alert(2)&gt;");
  });
});
