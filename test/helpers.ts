import { env, exports } from "cloudflare:workers";
import { expect, vi } from "vitest";

const site = "https://example.com";

export const get = (path = "/", init?: RequestInit) => exports.default!.fetch(`${site}${path}`, init);

// Sends a form the way a browser does: from this same site, without following the redirect,
// so tests can see the redirect itself.
export const post = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
  exports.default!.fetch(`${site}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
    redirect: "manual",
    headers: { origin: site, "sec-fetch-site": "same-origin", ...headers },
  });

// Sends any body, for checking what happens when it is not a form.
export const postRaw = (path: string, body: string, contentType: string) =>
  exports.default!.fetch(`${site}${path}`, {
    method: "POST",
    body,
    redirect: "manual",
    headers: { origin: site, "sec-fetch-site": "same-origin", "content-type": contentType },
  });

// Moves the server's clock. Only Date is faked, so timers and the database keep working.
export function setClock(iso: string) {
  vi.useFakeTimers({ now: new Date(iso), toFake: ["Date"] });
}

// A list the owner could really type in. The tests' clock is set before the event date.
export const validList = { first_name: "Ada", event: "birthday", event_date: "2031-06-01" };
export const TEST_NOW = "2031-05-01T10:00:00Z";

// Makes a list through the create form and returns what the owner would see.
export async function createList(fields: Partial<typeof validList> = {}) {
  const response = await post("/", { ...validList, ...fields });
  if (response.status !== 303) throw new Error(`Expected a redirect, got ${response.status}`);
  const privatePath = response.headers.get("location")!;
  const privateCode = privatePath.replace("/manage/", "");
  const manage = await get(privatePath);
  const manageHtml = await manage.text();
  const shareCode = /\/share\/([A-Za-z0-9_-]+)/.exec(manageHtml)![1];
  return { privatePath, privateCode, shareCode, sharePath: `/share/${shareCode}`, manageHtml };
}

// Nothing a page can show proves that no list was saved, so tests for that read the database.
export const listCount = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM lists").first<{ n: number }>())!.n;

// How many elements with these tag names does the HTML really contain, the way a browser reads it?
// Text typed by the owner must never add any: it has to stay text.
export async function countElements(html: string, tags: string[]) {
  let count = 0;
  const rewriter = new HTMLRewriter().on(tags.join(","), { element: () => void count++ });
  await rewriter.transform(new Response(html)).text();
  return count;
}

// Nothing a page can show proves that no gift was saved, so tests for that read the database.
export const giftCount = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM gifts").first<{ n: number }>())!.n;

// The details of a gift that are always filled in. Tests change the one thing they care about.
export const validGift = { name: "Blender" };

// Adds a gift through the form on the manage page, and checks that it worked.
export async function addGift(privatePath: string, fields: Record<string, string> = validGift) {
  const response = await post(privatePath, fields);
  if (response.status !== 303) throw new Error(`Expected a redirect, got ${response.status}`);
}

// HTMLRewriter gives an attribute's text as it was written in the HTML, so "&amp;" must be turned
// back into "&" to get the address a browser would open.
export const readAttribute = (text: string | null) =>
  text?.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&") ?? null;

// Every link in the HTML, as a browser reads it: where it goes and what its rel says.
export async function anchors(html: string) {
  const found: { href: string | null; rel: string | null }[] = [];
  const rewriter = new HTMLRewriter().on("a", {
    element: (a) => void found.push({ href: readAttribute(a.getAttribute("href")), rel: readAttribute(a.getAttribute("rel")) }),
  });
  await rewriter.transform(new Response(html)).text();
  return found;
}

// Only the links to shops: a friend's page also has a "claim" link for each available gift, which is not one.
export async function shopLinks(html: string) {
  return (await anchors(html)).filter((link) => !link.href?.startsWith("/share/"));
}

// The positions of several pieces of text in the HTML, to check what comes first.
export const positions = (html: string, texts: string[]) => texts.map((text) => html.indexOf(text));

// A refused gift form comes back with status 400, the messages, and what the owner typed.
export async function refusedGift(privatePath: string, fields: Record<string, string>) {
  const response = await post(privatePath, fields);
  // The label names the form that was sent, so a failure says which one was wrongly accepted.
  // It is cut by whole characters: cutting through the middle of an emoji makes text that the
  // test runner cannot send, and it crashes while reporting the failure.
  expect(response.status, [...JSON.stringify(fields)].slice(0, 100).join("")).toBe(400);
  expect(response.headers.get("location")).toBeNull();
  return response.text();
}

// ---- Claims (ticket 5) ----

// Nothing a page can show proves how many claims are saved, so tests for that read the database.
export const claimCount = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM claims").first<{ n: number }>())!.n;

// The numbers of every gift, in the order they were added.
export async function giftIds(): Promise<number[]> {
  const { results } = await env.DB.prepare("SELECT id FROM gifts ORDER BY id").all<{ id: number }>();
  return results.map((row) => row.id);
}

// The "claim this gift" addresses on a share page, in the order of the gifts, read the way a friend's browser would.
export function claimLinks(html: string): string[] {
  return [...html.matchAll(/href="(\/share\/[^"]+\/claim\/[^"]+)"/g)].map((match) => match[1]);
}

// The code in the hidden field of a confirmation page: it becomes the claim's secret cancel code.
export async function hiddenCode(html: string): Promise<string | null> {
  let code: string | null = null;
  const rewriter = new HTMLRewriter().on('input[name="code"]', { element: (input) => void (code = input.getAttribute("value")) });
  await rewriter.transform(new Response(html)).text();
  return code;
}

// Opens a confirmation page the way a friend does, and returns the fresh code that is in its form.
export async function openConfirmation(claimPath: string) {
  const response = await get(claimPath);
  if (response.status !== 200) throw new Error(`Expected a confirmation page, got ${response.status}`);
  const code = await hiddenCode(await response.text());
  if (!code) throw new Error("The confirmation page has no code in its form");
  return code;
}

// A friend presses the final button: sends the form of a confirmation page.
export const sendClaim = (claimPath: string, code: string) => post(claimPath, { code });

// A friend opens the confirmation and presses the button. Returns the response and the code they used.
export async function claimGift(claimPath: string) {
  const code = await openConfirmation(claimPath);
  return { code, response: await sendClaim(claimPath, code) };
}

// A list with these gifts. Returns the claim address of each gift, in order.
export async function listWithGifts(names: string[], fields: Partial<typeof validList> = {}) {
  const list = await createList(fields);
  for (const name of names) await addGift(list.privatePath, { name });
  const claimPaths = claimLinks(await (await get(list.sharePath)).text());
  return { ...list, claimPaths };
}

// ---- Cancelling a claim (ticket 6) ----

// Sends a request exactly as given, for tests that need full control of the headers, such as
// leaving Sec-Fetch-Site out the way an older phone does, or sending no form at all.
export const sendAs = (path: string, init: RequestInit) => exports.default!.fetch(`${site}${path}`, { redirect: "manual", ...init });

// A friend presses the cancel button. The form on the cancel page has no fields, only the address.
export const cancelClaim = (code: string, headers: Record<string, string> = {}) => post(`/claim/${code}`, {}, headers);

// The words a person reads on a page: scripts and tags removed, "&#39;" turned back into "'".
export function visibleText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

// What the cancel page offers a friend, read the way a browser reads it: the boxes, their labels,
// the forms and the buttons.
export async function readCancelPage(html: string) {
  const found = {
    boxes: [] as { id: string | null; value: string | null; readonly: boolean; type: string | null }[],
    labels: [] as { for: string | null; text: string }[],
    forms: [] as { method: string | null; action: string | null; onsubmit: string | null }[],
    buttons: [] as { type: string | null; disabled: boolean; text: string }[],
  };
  const rewriter = new HTMLRewriter()
    .on("input", {
      element: (input) =>
        void found.boxes.push({
          id: input.getAttribute("id"),
          value: readAttribute(input.getAttribute("value")),
          readonly: input.hasAttribute("readonly"),
          type: input.getAttribute("type"),
        }),
    })
    .on("label", {
      element: (label) => void found.labels.push({ for: label.getAttribute("for"), text: "" }),
      text: (chunk) => void (found.labels[found.labels.length - 1].text += chunk.text),
    })
    .on("form", {
      element: (form) => void found.forms.push({ method: form.getAttribute("method"), action: form.getAttribute("action"), onsubmit: form.getAttribute("onsubmit") }),
    })
    .on("form button", {
      element: (button) => void found.buttons.push({ type: button.getAttribute("type"), disabled: button.hasAttribute("disabled"), text: "" }),
      text: (chunk) => void (found.buttons[found.buttons.length - 1].text += chunk.text),
    });
  await rewriter.transform(new Response(html)).text();
  return found;
}

// ---- Editing and removing (ticket 7) ----

// Every link in the HTML with the words a person reads on it.
export async function textLinks(html: string) {
  const found: { href: string; text: string }[] = [];
  const rewriter = new HTMLRewriter().on("a", {
    element: (a) => void found.push({ href: readAttribute(a.getAttribute("href")) ?? "", text: "" }),
    text: (chunk) => void (found[found.length - 1].text += chunk.text),
  });
  await rewriter.transform(new Response(html)).text();
  return found.map((link) => ({ href: link.href, text: readAttribute(link.text.replace(/\s+/g, " ").trim())! }));
}

// The gifts on the owner's manage page, in order, with the addresses of their "Edit" and "Remove" links
// as a person finds them: by the words on the link.
export async function ownerGifts(privatePath: string) {
  const links = await textLinks(await (await get(privatePath)).text());
  const gifts: { name: string; id: number; edit: string; remove: string }[] = [];
  for (const link of links) {
    const edit = /^Edit (.+)$/.exec(link.text);
    const id = /\/gift\/(\d+)$/.exec(link.href)?.[1];
    if (!edit || !id) continue;
    const remove = links.find((other) => other.text === `Remove ${edit[1]}` && other.href === `${link.href}/remove`);
    if (!remove) throw new Error(`The manage page has an Edit link for ${edit[1]} but no matching Remove link`);
    gifts.push({ name: edit[1], id: Number(id), edit: link.href, remove: remove.href });
  }
  return gifts;
}

// What the boxes of the (only) form on a page hold: what a browser would send if the button were pressed.
export async function formFields(html: string) {
  const fields: Record<string, string> = {};
  const areas: string[] = [];
  let area: string | null = null;
  const rewriter = new HTMLRewriter()
    .on("input[name]", { element: (input) => void (fields[input.getAttribute("name")!] = readAttribute(input.getAttribute("value")) ?? "") })
    .on("textarea[name]", {
      element: (textarea) => {
        area = textarea.getAttribute("name");
        fields[area!] = "";
        areas.push(area!);
      },
      text: (chunk) => void (fields[area!] += chunk.text),
    });
  await rewriter.transform(new Response(html)).text();
  // The boxes above are decoded as they are read; a textarea arrives in pieces, so it is decoded once at the end.
  for (const name of areas) fields[name] = readAttribute(fields[name])!;
  return fields;
}

// One attribute of the first element that matches, or null when there is none.
export async function attributeOf(html: string, selector: string, attribute: string) {
  let found: string | null = null;
  const rewriter = new HTMLRewriter().on(selector, { element: (element) => void (found ??= element.getAttribute(attribute)) });
  await rewriter.transform(new Response(html)).text();
  return found as string | null;
}

// The messages a refused form shows, by the field they are about.
export const errorLines = (html: string) =>
  Object.fromEntries([...html.matchAll(/<p id="([a-z_]+)-error">(.*?)<\/p>/g)].map((match) => [match[1], match[2]]));

// The part of a page that belongs to one gift: from its <li> to the end of it.
export const listItems = (html: string) => html.split("<li>").slice(1).map((block) => block.split("</li>")[0]);

// An answer written down so that two lists can be compared: the codes and gift numbers, which
// differ from list to list, are replaced by words. The date changes every second and the length
// follows the gift numbers' digits, so they are left out; the page itself is compared whole.
export async function snapshot(response: Response, list: { privateCode: string; shareCode: string }) {
  const swap = (text: string) => text.replaceAll(list.privateCode, "PRIVATE").replaceAll(list.shareCode, "SHARE").replace(/\/gift\/\d+/g, "/gift/ID");
  return {
    status: response.status,
    headers: [...response.headers].filter(([name]) => name !== "date" && name !== "content-length").map(([name, value]) => [name, swap(value)]),
    html: swap(await response.text()),
  };
}

// ---- Clearing claims and deleting the list (ticket 8) ----

// Every <button> on a page, also those outside a form: a button that is "off" is one with `disabled`.
export async function allButtons(html: string) {
  const found: { type: string | null; disabled: boolean; text: string }[] = [];
  const rewriter = new HTMLRewriter().on("button", {
    element: (button) => void found.push({ type: button.getAttribute("type"), disabled: button.hasAttribute("disabled"), text: "" }),
    text: (chunk) => void (found[found.length - 1].text += chunk.text),
  });
  await rewriter.transform(new Response(html)).text();
  return found.map((button) => ({ ...button, text: button.text.replace(/\s+/g, " ").trim() }));
}

// Makes the list vanish at one exact moment: the instant the app is about to run the next SQL statement that matches.
// The list (and with it its gifts and claims) is deleted first, then the statement runs, so the app finds nothing,
// exactly as if the owner had pressed "delete" in another tab between the app's first look and its statement.
// This works because the tests and the app share one runtime, and `vi.restoreAllMocks` in test/setup.ts puts it back.
export function listVanishesBefore(statement: RegExp) {
  const original = env.DB.prepare.bind(env.DB);
  let vanished = false;
  const vanish = async () => {
    if (vanished) return;
    vanished = true;
    await original("DELETE FROM lists").run();
  };
  const wrap = (real: D1PreparedStatement): D1PreparedStatement =>
    ({
      bind: (...values: unknown[]) => wrap(real.bind(...values)),
      run: async () => (await vanish(), real.run()),
      all: async () => (await vanish(), real.all()),
      first: async (column?: string) => (await vanish(), column === undefined ? real.first() : real.first(column)),
      raw: async () => (await vanish(), real.raw()),
    }) as unknown as D1PreparedStatement;
  vi.spyOn(env.DB, "prepare").mockImplementation((sql: string) => (statement.test(sql) ? wrap(original(sql)) : original(sql)));
  return { didVanish: () => vanished };
}

// Everything stored, read straight from the database: nothing a page shows proves that nothing was changed.
export async function everythingInTheDatabase() {
  const rows = async (table: "lists" | "gifts" | "claims") => (await env.DB.prepare(`SELECT * FROM ${table} ORDER BY id`).all()).results;
  return { lists: await rows("lists"), gifts: await rows("gifts"), claims: await rows("claims") };
}

// The answer to an action on a list that has just gone: a 404 that says so, and does not blame a gift, a full list or
// a save that did not happen. `owners` is true for the owner's pages, which carry the privacy headers.
export async function expectListGone(response: Response, label: string, owners = true) {
  expect(response.status, label).toBe(404);
  expect(response.headers.get("location"), label).toBeNull();
  if (owners) {
    const headers = { "referrer-policy": "same-origin", "x-robots-tag": "noindex", "cache-control": "no-store" };
    for (const [name, value] of Object.entries(headers)) expect(response.headers.get(name), `${label} ${name}`).toBe(value);
  }
  const words = visibleText(await response.text());
  expect(words, label).toContain("This list no longer exists.");
  for (const wrong of ["This gift is no longer on the list.", "already has 50 gifts", "Nothing was saved", "If you just removed it", "Add this as a new gift"]) {
    expect(words, `${label}: ${wrong}`).not.toContain(wrong);
  }
}
