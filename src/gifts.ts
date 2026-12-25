import { countCharacters, hasHiddenOrSpace, readText } from "./lists";

export const GIFT_LIMITS = { name: 100, shop_link: 500, note: 300, per_list: 50 };
export const PRICE_LIMITS = { min: 1, max: 100_000_000 };

// The sentences about a gift that the owner and friends both meet. The first is fixed by the spec (rule 1),
// the second is rule 7: it is shown beside every gift's edit and remove buttons, whether or not the gift is claimed.
export const GIFT_GONE = "This gift is no longer on the list.";
export const EDIT_WARNING = "Someone may already have bought this";

// Reads the gift number from an address. Only plain whole numbers from 1 are gift numbers, with
// no sign, no decimals and no leading zero. At most 15 digits keeps it a number JavaScript holds exactly.
export function readGiftId(text: string): number | null {
  return /^[1-9]\d{0,14}$/.test(text) ? Number(text) : null;
}

// What the owner typed in the "add a gift" form. Every field is text, even the price, so that a
// refused form can show exactly what was typed.
export type GiftValues = { name: string; price: string; shop_link: string; note: string };
export type GiftErrors = Partial<Record<keyof GiftValues | "full", string>>;

// A gift as a friend sees it. It has a number (the claim button needs it) and whether it is claimed.
// It never has the cancel code: that belongs to the friend who claimed, and other friends see this page.
export type SharedGift = { id: number; name: string; price: number | null; shopLink: string | null; note: string | null; claimed: boolean };
// A gift as the owner sees it. It has a number, because the edit and remove addresses are made from it.
// It is a separate type on purpose: it must never get a "claimed" field, because the owner must not be
// able to learn which gifts are claimed (rule 2).
export type OwnerGift = { id: number; name: string; price: number | null; shopLink: string | null; note: string | null };

export function readGiftValues(form: FormData | null): GiftValues {
  // Links copied from WhatsApp can have an invisible "text direction" mark at either end. The owner
  // cannot see it to delete it, so it is dropped along with the spaces.
  const shop_link = readText(form, "shop_link").replace(/^[\s\u200e\u200f]+|[\s\u200e\u200f]+$/g, "");
  return { name: readText(form, "name"), price: readText(form, "price"), shop_link, note: readText(form, "note") };
}

// 25000 becomes "₦25,000".
export function formatPrice(price: number): string {
  return `₦${String(price).replace(/\B(?=(\d{3})+$)/g, ",")}`;
}

// Reads what was typed in the price box.
// - Nothing typed means no price.
// - Digits only, with commas allowed as thousands separators: "25000" and "25,000" are the same,
//   but "2,5000" and "1,,000" are refused, because nobody can tell what was meant.
// - A ₦ in front is allowed, because that is how prices are shown. Decimals, signs ("-5", "+5"),
//   exponents ("1e5") and letters are refused: this is a whole number of naira.
// - Leading zeros are allowed and ignored, so "007" is ₦7. Zero itself is refused, like every price under ₦1.
// The digits are checked first, so that Number() is never given anything it reads in a surprising way.
export function readPrice(text: string): { price: number | null } | { error: string } {
  if (text === "") return { price: null };
  const digits = text.replace(/^₦\s*/, "");
  if (!/^(\d{1,3}(,\d{3})+|\d+)$/.test(digits)) {
    return { error: "Write the price as a whole number of naira, such as 25000 or 25,000. Decimals, signs and letters are not allowed." };
  }
  const price = Number(digits.replaceAll(",", ""));
  if (price < PRICE_LIMITS.min) return { error: `The price must be at least ${formatPrice(PRICE_LIMITS.min)}.` };
  if (price > PRICE_LIMITS.max) return { error: `The price must be at most ${formatPrice(PRICE_LIMITS.max)}.` };
  return { price };
}

// Returns a message when a shop link is not acceptable, and null when it is fine (or empty).
// It must be a complete http:// or https:// address, so "javascript:", "data:", "shop.example"
// and "https://" with nothing after it are all refused.
function shopLinkError(link: string): string | null {
  if (link === "") return null;

  const length = countCharacters(link, GIFT_LIMITS.shop_link);
  if (length > GIFT_LIMITS.shop_link) return `The shop link must be ${GIFT_LIMITS.shop_link} characters or fewer. Yours is ${length}.`;

  // Browsers quietly drop tabs and new lines from a link, so a link with one could look safe here
  // and be something else when it is opened. No spaces or hidden characters are allowed, except the
  // two that are part of emoji such as 🛍️, and those only after the host, where they cannot
  // disguise which website it is.
  const host = /^[^:]*:\/\/[^/?#]*/.exec(link)?.[0] ?? link;
  const afterHost = link.slice(host.length).replace(/[\ufe0f\u200d]/g, "");
  if (hasHiddenOrSpace.test(host + afterHost)) {
    return "The shop link cannot have spaces or hidden characters in it. Copy the whole address again from the shop page.";
  }

  const notComplete = "Write the shop link as a complete address that starts with http:// or https://, for example https://shop.example/gift.";
  // "https://" must be followed by something that starts a host. Browsers read "https:///gift"
  // as "https://gift/", so it is turned away here. Backslashes are read as slashes, so they go too.
  if (!/^https?:\/\/[^/?#]/i.test(link) || link.includes("\\")) return notComplete;

  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return notComplete;
  }
  // A name or password before the "@" is how "https://shop.example@evil.example" tricks people.
  // A host with no letter or digit in it, such as ".", is not a place.
  if (host.includes("@") || !/[a-z0-9]/i.test(url.hostname)) return notComplete;
  return null;
}

// Returns a message for each field that is not acceptable. No messages means the form is fine.
export function checkGiftValues(values: GiftValues): GiftErrors {
  const errors: GiftErrors = {};

  const nameLength = countCharacters(values.name, GIFT_LIMITS.name);
  if (!values.name) {
    errors.name = "Enter a name for the gift.";
  } else if (nameLength > GIFT_LIMITS.name) {
    errors.name = `The gift name must be ${GIFT_LIMITS.name} characters or fewer. Yours is ${nameLength}.`;
  }

  const price = readPrice(values.price);
  if ("error" in price) errors.price = price.error;

  const linkError = shopLinkError(values.shop_link);
  if (linkError) errors.shop_link = linkError;

  const noteLength = countCharacters(values.note, GIFT_LIMITS.note);
  if (noteLength > GIFT_LIMITS.note) {
    errors.note = `The note must be ${GIFT_LIMITS.note} characters or fewer. Yours is ${noteLength}.`;
  }

  return errors;
}

// Saves a gift on the list that has this private code, unless the list already holds 50.
// Returns false when nothing was saved.
//
// The limit is checked inside the one INSERT statement. Checking first ("how many are there?")
// and inserting afterwards would let two gifts that arrive at the same moment both see 49 and
// both be saved. A single statement runs start to finish before the next one begins, so one of
// the two sees 50 and is turned away.
// The statement also finds the list by its private code, so a gift can only be added with it.
export async function addGift(db: D1Database, privateCode: string, values: GiftValues): Promise<boolean> {
  const price = readPrice(values.price);
  if ("error" in price) throw new Error("addGift was given a price that was never checked");

  const result = await db
    .prepare(
      `INSERT INTO gifts (list_id, name, price, shop_link, note)
       SELECT lists.id, ?, ?, ?, ? FROM lists
       WHERE lists.private_code = ? AND (SELECT COUNT(*) FROM gifts WHERE gifts.list_id = lists.id) < ?`,
    )
    // Details left empty are stored as NULL.
    .bind(values.name, price.price, values.shop_link || null, values.note || null, privateCode, GIFT_LIMITS.per_list)
    .run();
  return result.meta.changes > 0;
}

// The gifts of a list in the order they were added, which is the order of their numbers.
// There are two functions, one per page, and each finds the list by its own code,
// like findByPrivateCode and findByShareCode in lists.ts.
const giftColumns = "gifts.id AS id, gifts.name AS name, gifts.price AS price, gifts.shop_link AS shopLink, gifts.note AS note";

export async function giftsForOwner(db: D1Database, privateCode: string): Promise<OwnerGift[]> {
  const { results } = await db
    .prepare(`SELECT ${giftColumns} FROM gifts JOIN lists ON lists.id = gifts.list_id WHERE lists.private_code = ? ORDER BY gifts.id`)
    .bind(privateCode)
    .all<OwnerGift>();
  return results;
}

// One gift of the owner's list, for the edit and remove pages. The list is found by its private code in the same
// query, so a gift number from another list finds nothing. Like giftsForOwner, it never touches claims.
export function giftForOwner(db: D1Database, privateCode: string, giftId: number): Promise<OwnerGift | null> {
  return db
    .prepare(`SELECT ${giftColumns} FROM gifts JOIN lists ON lists.id = gifts.list_id WHERE lists.private_code = ? AND gifts.id = ?`)
    .bind(privateCode, giftId)
    .first<OwnerGift>();
}

// What the edit form starts with: every box as text, empty where the gift has nothing.
export function giftToValues(gift: OwnerGift): GiftValues {
  return { name: gift.name, price: gift.price === null ? "" : String(gift.price), shop_link: gift.shopLink ?? "", note: gift.note ?? "" };
}

// Changes the details of a gift. Returns false when there was no such gift on the list with this private
// code (never there, on another list, or removed a moment ago), and then nothing was saved.
//
// It is one UPDATE statement that changes the gift's row where it stands. The row keeps its number, so its
// place in the order and its claim (which points at the gift by number) are untouched: this statement
// never looks at the claims table, which is also why it behaves the same for a claimed gift (rule 7).
// "RETURNING" gives back the number of the row it changed, and nothing if it changed none.
export async function updateGift(db: D1Database, privateCode: string, giftId: number, values: GiftValues): Promise<boolean> {
  const price = readPrice(values.price);
  if ("error" in price) throw new Error("updateGift was given a price that was never checked");

  const { results } = await db
    .prepare(
      `UPDATE gifts SET name = ?, price = ?, shop_link = ?, note = ?
       WHERE id = ? AND list_id = (SELECT id FROM lists WHERE private_code = ?)
       RETURNING id`,
    )
    .bind(values.name, price.price, values.shop_link || null, values.note || null, giftId, privateCode)
    .all<{ id: number }>();
  return results.length > 0;
}

// Removes a gift from the list with this private code. Returns false when there was no such gift there, which
// is also the answer to a second press of the button. The gift's claim, if it has one, goes with it (the
// database does that: see migration 0004), and the answer is the same whether it had one or not (rule 2).
export async function removeGift(db: D1Database, privateCode: string, giftId: number): Promise<boolean> {
  const { results } = await db
    .prepare("DELETE FROM gifts WHERE id = ? AND list_id = (SELECT id FROM lists WHERE private_code = ?) RETURNING id")
    .bind(giftId, privateCode)
    .all<{ id: number }>();
  return results.length > 0;
}

// A gift counts as claimed when it has a row in claims. Only that fact is read, never the cancel code.
export async function giftsForFriends(db: D1Database, shareCode: string): Promise<SharedGift[]> {
  const { results } = await db
    .prepare(
      `SELECT ${giftColumns}, claims.id IS NOT NULL AS claimed
       FROM gifts JOIN lists ON lists.id = gifts.list_id LEFT JOIN claims ON claims.gift_id = gifts.id
       WHERE lists.share_code = ? ORDER BY gifts.id`,
    )
    .bind(shareCode)
    .all<Omit<SharedGift, "claimed"> & { claimed: number }>();
  return results.map((gift) => ({ ...gift, claimed: Boolean(gift.claimed) }));
}
