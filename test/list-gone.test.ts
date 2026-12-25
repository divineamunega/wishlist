// A list that goes at the same moment as another action (tickets 4 and 7, left for ticket 8 by their reviews).
// Rule 8: when it is the list that is gone, the page says "This list no longer exists.", not that the gift is gone,
// that the list is full, or that nothing was saved. The tests make the list vanish at one exact moment, between the
// app's first look at the list and the one statement that does the work, so they do not depend on luck.
import { beforeEach, describe, expect, it } from "vitest";
import { everythingInTheDatabase, expectListGone, get, listVanishesBefore, listWithGifts, openConfirmation, ownerGifts, post, sendClaim, setClock, TEST_NOW, visibleText } from "./helpers";

beforeEach(() => setClock(TEST_NOW));

const giftGone = "This gift is no longer on the list.";

// A list with these gifts, and where each gift's Edit and Remove links go.
async function ownerList(names: string[]) {
  const list = await listWithGifts(names);
  return { ...list, gifts: await ownerGifts(list.privatePath) };
}
const everything = everythingInTheDatabase;

describe("a list that goes at the same moment as another action says the list is gone, not the gift (review of tickets 4 and 7)", () => {
  it("when a gift is added", async () => {
    const list = await ownerList(["Blender"]);
    const vanishing = listVanishesBefore(/^\s*INSERT INTO gifts/);
    await expectListGone(await post(list.privatePath, { name: "Kettle" }), "add a gift");
    expect(vanishing.didVanish()).toBe(true);
    expect(await everything()).toEqual({ lists: [], gifts: [], claims: [] });
  });

  it("when a gift is saved", async () => {
    const list = await ownerList(["Blender"]);
    const vanishing = listVanishesBefore(/^\s*UPDATE gifts/);
    await expectListGone(await post(list.gifts[0].edit, { name: "Mixer" }), "save a gift");
    expect(vanishing.didVanish()).toBe(true);
    expect(await everything()).toEqual({ lists: [], gifts: [], claims: [] });
  });

  it("when a gift is saved with details that are refused, and the gift is looked up for the page", async () => {
    const list = await ownerList(["Blender"]);
    const vanishing = listVanishesBefore(/WHERE lists\.private_code = \? AND gifts\.id = \?/);
    await expectListGone(await post(list.gifts[0].edit, { name: "" }), "refused save");
    expect(vanishing.didVanish()).toBe(true);
  });

  it("when the page to edit a gift is opened", async () => {
    const list = await ownerList(["Blender"]);
    const vanishing = listVanishesBefore(/WHERE lists\.private_code = \? AND gifts\.id = \?/);
    await expectListGone(await get(list.gifts[0].edit), "edit page");
    expect(vanishing.didVanish()).toBe(true);
  });

  it("when a gift is removed", async () => {
    const list = await ownerList(["Blender"]);
    const vanishing = listVanishesBefore(/^DELETE FROM gifts/);
    await expectListGone(await post(list.gifts[0].remove, {}), "remove a gift");
    expect(vanishing.didVanish()).toBe(true);
  });

  it("when the page that asks about removing a gift is opened", async () => {
    const list = await ownerList(["Blender"]);
    const vanishing = listVanishesBefore(/WHERE lists\.private_code = \? AND gifts\.id = \?/);
    await expectListGone(await get(list.gifts[0].remove), "remove page");
    expect(vanishing.didVanish()).toBe(true);
  });

  it("when a friend claims a gift", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const code = await openConfirmation(list.claimPaths[0]);
    const vanishing = listVanishesBefore(/^\s*INSERT INTO claims/);
    await expectListGone(await sendClaim(list.claimPaths[0], code), "claim", false);
    expect(vanishing.didVanish()).toBe(true);
    expect(await everything()).toEqual({ lists: [], gifts: [], claims: [] });
  });

  it("but still says the gift is gone when only the gift is, and that the list is full when it is", async () => {
    const list = await ownerList(["Blender", "Kettle"]);
    const code = await openConfirmation(list.claimPaths[0]);
    await post(list.gifts[0].remove, {});
    const claim = await sendClaim(list.claimPaths[0], code);
    expect(claim.status).toBe(404);
    expect(visibleText(await claim.text())).toContain(giftGone);
    const save = await post(list.gifts[0].edit, { name: "Mixer" });
    expect(save.status).toBe(404);
    expect(visibleText(await save.text())).toContain(giftGone);
    const remove = await post(list.gifts[0].remove, {});
    expect(remove.status).toBe(404);
    expect(visibleText(await remove.text())).toContain(giftGone);

    for (let index = 0; index < 49; index++) await post(list.privatePath, { name: `Gift ${index}` });
    const full = await post(list.privatePath, { name: "One too many" });
    expect(full.status).toBe(400);
    expect(visibleText(await full.text())).toContain("already has 50 gifts");
  });
});
