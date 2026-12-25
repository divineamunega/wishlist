// A friend claiming a gift (rule 1), and what the owner may learn about it (rule 2).

import { GIFT_GONE } from "./gifts";
import { findByShareCode } from "./lists";

// The sentences a friend sees. The first two are fixed by the spec (rule 1).
export const MESSAGES = {
  taken: "Someone just claimed this. Pick another gift.",
  gone: GIFT_GONE,
  alreadyClaimed: "This gift is already claimed.",
  badForm: "Something went wrong with that claim. Go back to the list and try again.",
  claimGone: "This claim no longer exists.",
};

// The gift number in an address is read the same way for the owner and for friends, so it lives in gifts.ts.
export { readGiftId } from "./gifts";

// Reads the secret code from the claim form. The confirmation page makes it with newCode() in
// lists.ts: 16 random bytes written as 22 letters, digits, "-" and "_". Anything else is refused.
// The server trusts the friend's browser to have made a random code, so it checks only the shape;
// a browser that sends a weak code can only weaken its own claim.
const codeShape = /^[A-Za-z0-9_-]{22}$/;
export function readClaimCode(form: FormData | null): string | null {
  const value = form?.get("code");
  return typeof value === "string" && codeShape.test(value) ? value : null;
}

// What happened when someone pressed the final button.
// - "claimed": this friend has the gift. It is also the answer when the very same form arrives twice.
// - "taken": the gift is claimed, and not with this code.
// - "gone": no such gift on this list.
// - "listGone": no such list any more, for example because the owner deleted it a moment ago.
// - "tryAgain": nothing was saved, yet the gift is free. Either this code already belongs to another
//   claim, or the gift was claimed and then freed again in the same instant.
export type ClaimResult = "claimed" | "taken" | "gone" | "listGone" | "tryAgain";

// Claims a gift for the list with this share code. The database decides who wins.
//
// It is one INSERT statement. A gift can only be claimed once, because claims.gift_id is UNIQUE, and
// "ON CONFLICT DO NOTHING" turns a second try into "nothing saved" instead of an error. Looking first
// ("is it free?") and inserting afterwards would let two friends who press the button at the same
// moment both see "free" and both be told they won. The statement also checks that the gift belongs
// to the list with this share code, so a gift number from another list claims nothing.
//
// Only when nothing was saved does the code look again, and only to find out which message to show.
//
// If the gift was claimed when we tried and free when we looked, someone cancelled in between. The
// gift is there for the taking, so it tries once more.
export async function claimGift(db: D1Database, shareCode: string, giftId: number, code: string): Promise<ClaimResult> {
  const result = await tryToClaim(db, shareCode, giftId, code);
  return result === "tryAgain" ? tryToClaim(db, shareCode, giftId, code) : result;
}

async function tryToClaim(db: D1Database, shareCode: string, giftId: number, code: string): Promise<ClaimResult> {
  const result = await db
    .prepare(
      `INSERT INTO claims (gift_id, cancel_code)
       SELECT gifts.id, ? FROM gifts
       WHERE gifts.id = ? AND gifts.list_id = (SELECT id FROM lists WHERE share_code = ?)
       ON CONFLICT DO NOTHING`,
    )
    .bind(code, giftId, shareCode)
    .run();
  if (result.meta.changes > 0) return "claimed";

  // The comparison is done by the database, so the code that was saved is never read into the app.
  const gift = await db
    .prepare(
      `SELECT claims.id IS NOT NULL AS claimed, claims.cancel_code = ? AS yours
       FROM gifts LEFT JOIN claims ON claims.gift_id = gifts.id
       WHERE gifts.id = ? AND gifts.list_id = (SELECT id FROM lists WHERE share_code = ?)`,
    )
    .bind(code, giftId, shareCode)
    .first<{ claimed: number; yours: number | null }>();
  // Nothing found: the gift is not on the list, or there is no list. Only now is it worth asking which, so the friend is
  // told what is true. A list deleted at this very moment takes its gifts with it, and the gift was not the thing that went.
  if (!gift) return (await findByShareCode(db, shareCode)) ? "gone" : "listGone";
  if (!gift.claimed) return "tryAgain";
  // The same form again (a double tap or a reload) is the success it already was.
  return gift.yours ? "claimed" : "taken";
}

// The gift a confirmation page is about, if it is on the list with this share code.
// It says whether the gift is claimed, and never by which code.
export function giftToClaim(db: D1Database, shareCode: string, giftId: number): Promise<{ name: string; claimed: number } | null> {
  return db
    .prepare(
      `SELECT gifts.name AS name, claims.id IS NOT NULL AS claimed
       FROM gifts LEFT JOIN claims ON claims.gift_id = gifts.id
       WHERE gifts.id = ? AND gifts.list_id = (SELECT id FROM lists WHERE share_code = ?)`,
    )
    .bind(giftId, shareCode)
    .first<{ name: string; claimed: number }>();
}

// The claim that a cancel code belongs to, with the gift it is for and the way back to the list.
export function findClaim(db: D1Database, cancelCode: string): Promise<{ giftName: string; shareCode: string } | null> {
  return db
    .prepare(
      `SELECT gifts.name AS giftName, lists.share_code AS shareCode
       FROM claims JOIN gifts ON gifts.id = claims.gift_id JOIN lists ON lists.id = gifts.list_id
       WHERE claims.cancel_code = ?`,
    )
    .bind(cancelCode)
    .first<{ giftName: string; shareCode: string }>();
}

// Cancels the claim that this cancel code belongs to (rules 4 and 5), and says which gift it was on.
// It returns null when there is no such claim: a code nobody holds, or a claim that was already cancelled.
//
// It is one DELETE statement, and the database decides who cancelled. Looking first ("does this claim
// exist?") and deleting afterwards would let two presses of the button at the same moment both see
// "yes" and both be told they cancelled it. "RETURNING" gives back the gift number of the row this
// statement deleted, and nothing if it deleted no row.
//
// Only the one row with this exact code goes. A claim on another gift, or on another list, is never
// touched, and neither is a claim that a different friend makes on this gift afterwards, because that
// one has a different code.
export async function cancelClaim(db: D1Database, cancelCode: string): Promise<{ giftId: number } | null> {
  const { results } = await db.prepare("DELETE FROM claims WHERE cancel_code = ? RETURNING gift_id").bind(cancelCode).all<{ gift_id: number }>();
  return results.length > 0 ? { giftId: results[0].gift_id } : null;
}

// The share code of the list a gift is on, for the address of the page after cancelling.
// Null if the gift was removed a moment after the claim was cancelled.
export async function shareCodeOfGift(db: D1Database, giftId: number): Promise<string | null> {
  const row = await db
    .prepare("SELECT lists.share_code AS shareCode FROM gifts JOIN lists ON lists.id = gifts.list_id WHERE gifts.id = ?")
    .bind(giftId)
    .first<{ shareCode: string }>();
  return row?.shareCode ?? null;
}

// Clears every claim on the list with this private code, and says how many there were (0 for a list that is
// not there, and for a list with nothing claimed).
//
// It is one DELETE statement, scoped by the private code: the claims it can reach are those of gifts that are on that
// list, so other lists are never touched. The database decides what is deleted, so two presses at the same moment
// cannot both be told they cleared the same claims, and a claim that arrives a moment later is simply a new claim.
// "RETURNING" gives back one row for each claim this statement deleted, and nothing for a claim it did not.
// No claim is read into the app: only how many were deleted. The owner may learn that number, never which gifts (rule 2).
export async function clearClaims(db: D1Database, privateCode: string): Promise<number> {
  const { results } = await db
    .prepare(
      `DELETE FROM claims
       WHERE gift_id IN (SELECT gifts.id FROM gifts JOIN lists ON lists.id = gifts.list_id WHERE lists.private_code = ?)
       RETURNING id`,
    )
    .bind(privateCode)
    .all<{ id: number }>();
  return results.length;
}

// How many gifts on the owner's list are claimed. Only a number comes back: this is all the owner
// may learn (rule 2). It is a query of its own, so the owner's list of gifts never touches claims.
export async function claimedCount(db: D1Database, privateCode: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM claims
       JOIN gifts ON gifts.id = claims.gift_id JOIN lists ON lists.id = gifts.list_id
       WHERE lists.private_code = ?`,
    )
    .bind(privateCode)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
