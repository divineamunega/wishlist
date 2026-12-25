import { beforeEach, describe, expect, it } from "vitest";
import { createList, get, post, setClock, TEST_NOW, validList } from "./helpers";

beforeEach(() => setClock(TEST_NOW));

describe("the create page", () => {
  it("is the home page, with a form that posts to itself and asks for the three details", async () => {
    const html = await (await get("/")).text();
    expect(html).toContain("<h1>Wishlist</h1>");
    const form = /<form[^>]*>/.exec(html)![0];
    expect(form).toContain('method="post"');
    expect(form).toContain('action="/"');
    for (const field of ["first_name", "event", "event_date"]) {
      expect(html).toContain(`name="${field}"`);
    }
  });
});

describe("making a list", () => {
  it("sends the owner straight to the manage page", async () => {
    const response = await post("/", validList);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toMatch(/^\/manage\/[A-Za-z0-9_-]{22,}$/);
  });

  it("shows both links on the manage page, as full addresses", async () => {
    const { privateCode, shareCode, manageHtml } = await createList();
    expect(manageHtml).toContain(`https://example.com/manage/${privateCode}`);
    expect(manageHtml).toContain(`https://example.com/share/${shareCode}`);
  });

  it("tells the owner to save the private link and keep it secret, and warns about the share link", async () => {
    const { manageHtml } = await createList();
    expect(manageHtml).toContain("Send your private link to yourself on WhatsApp");
    expect(manageHtml).toContain("keep it secret");
    expect(manageHtml).toContain("Opening your share link will spoil the surprise.");
  });

  it("shows the owner's details on the manage page", async () => {
    const { manageHtml } = await createList();
    expect(manageHtml).toContain("Ada");
    expect(manageHtml).toContain("birthday");
    expect(manageHtml).toContain("1 June 2031");
  });

  it("opens the share link as a friend's view of the empty list", async () => {
    const { sharePath } = await createList();
    const response = await get(sharePath);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Ada's birthday wishlist");
    expect(html).toContain("1 June 2031");
    expect(html).toContain("No gifts have been added yet.");
  });

  it("keeps lists apart", async () => {
    const first = await createList();
    const second = await createList({ first_name: "Chidi", event: "wedding" });
    expect(await (await get(first.sharePath)).text()).toContain("Ada's birthday wishlist");
    expect(await (await get(second.sharePath)).text()).toContain("Chidi's wedding wishlist");
  });

  it("ignores spaces around the details", async () => {
    const { sharePath } = await createList({ first_name: "  Ada  ", event: "\tbirthday ", event_date: " 2031-06-01 " });
    expect(await (await get(sharePath)).text()).toContain("Ada's birthday wishlist");
  });
});
