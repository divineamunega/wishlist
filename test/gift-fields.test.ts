import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { addGift, anchors, createList, get, giftCount, refusedGift, setClock, TEST_NOW, shopLinks } from "./helpers";

beforeEach(() => setClock(TEST_NOW));

const page = async (path: string) => (await get(path)).text();
const notAPrice = "Write the price as a whole number of naira, such as 25000 or 25,000. Decimals, signs and letters are not allowed.";
const tooLittle = "The price must be at least ₦1.";
const tooMuch = "The price must be at most ₦100,000,000.";

describe("the price (rule 10)", () => {
  describe("what is accepted, and how it is shown", () => {
    const accepted: [typed: string, shown: string][] = [
      ["25000", "₦25,000"],
      ["25,000", "₦25,000"],
      [" 25,000 ", "₦25,000"],
      ["₦25,000", "₦25,000"], // the way the price is shown, so people copy it
      ["₦25000", "₦25,000"],
      ["₦ 25,000", "₦25,000"],
      ["1", "₦1"],
      ["999", "₦999"],
      ["1000", "₦1,000"],
      ["1,000", "₦1,000"],
      ["1,234,567", "₦1,234,567"],
      ["99,999,999", "₦99,999,999"],
      ["100000000", "₦100,000,000"],
      ["100,000,000", "₦100,000,000"],
      ["007", "₦7"], // leading zeros are ignored, not read as another number system
      ["00,500", "₦500"],
    ];

    for (const [typed, shown] of accepted) {
      it(`takes ${JSON.stringify(typed)} and shows ${shown} on both pages`, async () => {
        const { privatePath, sharePath } = await createList();
        await addGift(privatePath, { name: "Blender", price: typed });
        for (const path of [privatePath, sharePath]) {
          expect(await page(path), path).toContain(`Price: ${shown}<`);
        }
      });
    }

    it("saves a whole number, not text", async () => {
      const { privatePath } = await createList();
      await addGift(privatePath, { name: "Blender", price: "₦1,250,000" });
      const saved = await env.DB.prepare("SELECT price, typeof(price) AS kind FROM gifts").first();
      expect(saved).toEqual({ price: 1250000, kind: "integer" });
    });

    it("is optional: nothing typed, or only spaces, means no price", async () => {
      const { privatePath, sharePath } = await createList();
      await addGift(privatePath, { name: "Blender" });
      await addGift(privatePath, { name: "Kettle", price: "" });
      await addGift(privatePath, { name: "Toaster", price: "   " });
      expect(await giftCount()).toBe(3);
      expect(await page(sharePath)).not.toContain("₦");
    });
  });

  describe("what is refused", () => {
    it("is refused when it is not a whole number of naira written with digits", async () => {
      const { privatePath } = await createList();
      const notNumbers = [
        "12.50", // decimals: there are no kobo
        "25000.00",
        "25000.",
        ".5",
        "25.000", // a dot in the middle of a price is a decimal point here
        "-5", // signs
        "+5",
        "-0",
        "1e5", // exponents
        "1E3",
        "0x10", // other number systems
        "0b11",
        "1_000", // other ways of separating digits
        "25 000",
        "25'000",
        "twenty",
        "5000 naira",
        "N5000",
        "NGN 5000",
        "25000₦", // the sign belongs in front
        "₦",
        "₦₦5",
        "₦-5",
        "Infinity",
        "NaN",
        "5,0 00",
        "١٢٣", // digits from other scripts
        "２５０００",
        "25000\u200b", // an invisible character after the digits
        "2\u200b5",
        "25000\n1",
      ];
      for (const price of notNumbers) {
        expect(await refusedGift(privatePath, { name: "Blender", price }), JSON.stringify(price)).toContain(notAPrice);
      }
      expect(await giftCount()).toBe(0);
    });

    it("is refused when the commas are not thousands separators", async () => {
      const { privatePath } = await createList();
      for (const price of ["2,5000", "25,00", "1,00,000", ",500", "500,", "1,,000", "1,000,", ",", "1,0000", "25,0", "1,000,00", "₦,500"]) {
        expect(await refusedGift(privatePath, { name: "Blender", price }), JSON.stringify(price)).toContain(notAPrice);
      }
      expect(await giftCount()).toBe(0);
    });

    it("is refused below ₦1, with a message about the lowest price", async () => {
      const { privatePath } = await createList();
      for (const price of ["0", "00", "000,000", "₦0"]) {
        expect(await refusedGift(privatePath, { name: "Blender", price }), price).toContain(tooLittle);
      }
      expect(await giftCount()).toBe(0);
    });

    it("is refused above ₦100,000,000, with a message about the highest price", async () => {
      const { privatePath } = await createList();
      const huge = "9".repeat(400);
      for (const price of ["100000001", "100,000,001", "200,000,000", "999999999", "1,000,000,000", huge, `0${"0".repeat(500)}1${"0".repeat(9)}`]) {
        expect(await refusedGift(privatePath, { name: "Blender", price }), price.slice(0, 20)).toContain(tooMuch);
      }
      expect(await giftCount()).toBe(0);
    });

    it("gives back what was typed, without the spaces around it, in the price box", async () => {
      const { privatePath } = await createList();
      expect(await refusedGift(privatePath, { name: "Blender", price: " 12.50 " })).toContain('value="12.50"');
      expect(await refusedGift(privatePath, { name: "Blender", price: "₦100,000,001" })).toContain('value="₦100,000,001"');
    });
  });
});

describe("the shop link (rule 10)", () => {
  describe("what is accepted", () => {
    const accepted = [
      "https://shop.example/gift",
      "http://shop.example",
      "https://shop.example",
      "https://www.shop.example/p/blender-3000?colour=red&size=l#top",
      "https://shop.example:8080/gift",
      "https://shop.example/a%20b",
      "HTTPS://SHOP.EXAMPLE/GIFT",
      "Http://shop.example/gift",
      "https://bücher.example/gift",
      "https://sub.domain.shop.example/a/b/c.html",
      "https://192.168.0.1/gift",
      "https://[::1]/gift",
      "https://social.example/@vendor/video/123",
      "https://wa.me/2348012345678?text=Order%20🎁",
      "https://wa.me/2348012345678?text=Order%20🛍️❤️👨‍👩‍👧", // emoji made of several parts, some invisible
    ];

    for (const link of accepted) {
      it(`takes ${link} and shows it as a link that opens safely`, async () => {
        const { privatePath, sharePath } = await createList();
        await addGift(privatePath, { name: "Blender", shop_link: link });
        for (const path of [privatePath, sharePath]) {
          expect((await anchors(await page(path))).filter((a) => a.rel), path).toEqual([{ href: link, rel: "noopener noreferrer" }]);
        }
      });
    }

    it("drops the invisible marks WhatsApp can put around a copied link", async () => {
      const { privatePath, sharePath } = await createList();
      await addGift(privatePath, { name: "Blender", shop_link: " \u200ehttps://shop.example/b\u200f\u200e " });
      expect(await shopLinks(await page(sharePath))).toEqual([{ href: "https://shop.example/b", rel: "noopener noreferrer" }]);
    });

    it("is optional", async () => {
      const { privatePath, sharePath } = await createList();
      await addGift(privatePath, { name: "Blender", shop_link: "" });
      await addGift(privatePath, { name: "Kettle", shop_link: "   " });
      expect(await giftCount()).toBe(2);
      expect(await shopLinks(await page(sharePath))).toEqual([]);
    });

    it("is accepted at exactly 500 characters, and refused at 501 with its length", async () => {
      const { privatePath, sharePath } = await createList();
      const start = "https://shop.example/";
      const link = start + "a".repeat(500 - start.length);
      expect(link).toHaveLength(500);
      await addGift(privatePath, { name: "Blender", shop_link: link });
      expect((await anchors(await page(sharePath))).filter((a) => a.rel)).toEqual([{ href: link, rel: "noopener noreferrer" }]);
      expect(await refusedGift(privatePath, { name: "Kettle", shop_link: link + "a" })).toContain("The shop link must be 500 characters or fewer. Yours is 501.");
      expect(await giftCount()).toBe(1);
    });

    it("is accepted at 500 characters plus spaces around them", async () => {
      const { privatePath } = await createList();
      await addGift(privatePath, { name: "Blender", shop_link: `  https://shop.example/${"a".repeat(500 - 21)}  ` });
    });
  });

  describe("what is refused", () => {
    const notComplete = "Write the shop link as a complete address that starts with http:// or https://, for example https://shop.example/gift.";
    const hasSpaces = "The shop link cannot have spaces or hidden characters in it. Copy the whole address again from the shop page.";

    it("is refused when it is not a complete http:// or https:// address", async () => {
      const { privatePath } = await createList();
      const notAddresses = [
        "javascript:alert(1)", // the ways of running code from a link
        "JaVaScRiPt:alert(1)",
        "  javascript:alert(1)  ",
        "data:text/html,<script>alert(1)</script>",
        "vbscript:msgbox(1)",
        "file:///etc/passwd", // other kinds of address
        "ftp://shop.example/gift",
        "mailto:shop@shop.example",
        "tel:08012345678",
        "whatsapp://send?text=hi",
        "shop.example/gift", // missing the start
        "www.shop.example",
        "//shop.example/gift",
        "/gift",
        "gift",
        "https//shop.example", // a broken start
        "https:/shop.example",
        "https:shop.example",
        "http:\\\\shop.example",
        "ttps://shop.example",
        "https://", // no host
        "http://",
        "https:///gift",
        "https://?x=1",
        "https://#top",
        "https://:8080/gift",
        "https://.",
        "https://shop.example@", // an address with a name and password in front
        "https://@evil.example",
        "https://:@evil.example",
        "https://user:pass@shop.example/gift",
        "https://shop.example@evil.example/gift",
        "https://%",
        "https://[::1",
        "https://shop.example:abc/gift",
        "https://shop.example:99999/gift",
        "https://exa\\mple.com/gift", // backslashes
        "https://shop.example\\gift",
      ];
      for (const shop_link of notAddresses) {
        expect(await refusedGift(privatePath, { name: "Blender", shop_link }), JSON.stringify(shop_link)).toContain(notComplete);
      }
      expect(await giftCount()).toBe(0);
    });

    it("is refused when there is a space or a hidden character anywhere inside", async () => {
      const { privatePath } = await createList();
      const spaced = [
        "https://shop.example/a b",
        "https://shop exam.ple/gift",
        "https:// shop.example/gift",
        "https://shop.example/gift extra words",
        "https://shop.example/\tgift",
        "https://shop.example/\ngift", // browsers would quietly drop this line break
        "https://shop.example/gi\rft",
        "https://shop.example/gi\u00a0ft",
        "https://shop.example/\u200bgift",
        "https://shop.example/gift\u2800",
        "https://shop.exam\u202eple/gift",
        "https://shop.ex\ufe0fample/gift", // the emoji parts are not allowed in the host
        "https://shop.ex\u200dample/gift",
        "https://shop.example/gi\u200eft", // nor direction marks in the middle
        "https://shop.example/\u0000gift",
        "ht tps://shop.example/gift",
        "java\u0000script:alert(1)",
        "https://shop.example/\u3000x",
      ];
      for (const shop_link of spaced) {
        expect(await refusedGift(privatePath, { name: "Blender", shop_link }), JSON.stringify(shop_link)).toContain(hasSpaces);
      }
      expect(await giftCount()).toBe(0);
    });

    it("never shows a refused link on either page", async () => {
      const { privatePath, sharePath } = await createList();
      await refusedGift(privatePath, { name: "Blender", shop_link: "javascript:alert(1)" });
      for (const path of [privatePath, sharePath]) {
        expect(await page(path), path).not.toContain("javascript");
      }
    });

    it("gives back what was typed, without the spaces around it, in the link box", async () => {
      const { privatePath } = await createList();
      expect(await refusedGift(privatePath, { name: "Blender", shop_link: " shop.example/gift " })).toContain('value="shop.example/gift"');
    });

    it("is refused, with its length, when it is far too long", async () => {
      const { privatePath } = await createList();
      expect(await refusedGift(privatePath, { name: "Blender", shop_link: "https://shop.example/" + "a".repeat(20000) })).toContain(
        "The shop link must be 500 characters or fewer. Yours is 20021.",
      );
    });
  });
});
