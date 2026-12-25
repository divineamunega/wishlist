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
const readAttribute = (text: string | null) =>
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
