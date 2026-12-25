export const LIMITS = { first_name: 50, event: 80 };

export type Values = { first_name: string; event: string; event_date: string };
export type Errors = Partial<Record<keyof Values, string>>;

// What a friend may see. It has no private code, so the share page cannot give it away.
export type SharedList = { firstName: string; event: string; eventDate: string; shareCode: string };
// What the owner sees.
export type List = SharedList & { privateCode: string };

// A secret code for a link: 16 random bytes (128 bits) from the secure random number
// generator, written with letters, digits, "-" and "_" so it is safe inside a link.
// Math.random() must never be used for this, because its numbers can be predicted.
export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// Characters a person cannot see: spaces, tabs and new lines, plus some that look like nothing at
// all, such as the "blank message" characters people paste into WhatsApp.
const hiddenOrSpace = String.raw`\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800`;
// True when a text has at least one character a person can see. Text made only of hidden ones is empty.
const visible = new RegExp(`[^${hiddenOrSpace}]`, "u");
// True when a text has any space or hidden character in it. Used for shop links, which have none.
export const hasHiddenOrSpace = new RegExp(`[${hiddenOrSpace}]`, "u");

// Counts characters the way a person does: 👋🏽 and 🇳🇬 are one each, though computers store them as
// several parts. Far too many parts for the limit are counted one by one, so nobody can hide a
// huge amount of text inside a few "characters".
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
export function countCharacters(text: string, limit: number): number {
  return text.length > limit * 20 ? text.length : [...segmenter.segment(text)].length;
}

// Reads one text field of a form. Spaces around it are dropped, so spaces alone count as nothing.
export function readText(form: FormData | null, name: string): string {
  const value = form?.get(name);
  return typeof value === "string" && visible.test(value) ? value.trim() : "";
}

// Reads the create form.
export function readValues(form: FormData | null): Values {
  return { first_name: readText(form, "first_name"), event: readText(form, "event"), event_date: readText(form, "event_date") };
}

// Returns a message for each field that is not acceptable. No messages means the form is fine.
//
// A date has to be today or later (rule 6), with one exception: the owner editing a list whose date has already
// passed can leave that date as it is. `savedDate` is the date the list has now, read by the server. A date that
// is different from it is a new date, and has to be today or later like any other.
export function checkValues(values: Values, today: string, savedDate?: string): Errors {
  const errors: Errors = {};

  const nameLength = countCharacters(values.first_name, LIMITS.first_name);
  const eventLength = countCharacters(values.event, LIMITS.event);

  if (!values.first_name) {
    errors.first_name = "Enter your first name.";
  } else if (nameLength > LIMITS.first_name) {
    errors.first_name = `Your first name must be ${LIMITS.first_name} characters or fewer. Yours is ${nameLength}.`;
  }

  if (!values.event) {
    errors.event = "Enter the event, for example birthday or wedding.";
  } else if (eventLength > LIMITS.event) {
    errors.event = `Your event must be ${LIMITS.event} characters or fewer. Yours is ${eventLength}.`;
  }

  if (!values.event_date) {
    errors.event_date = "Pick the date of the event.";
  } else if (!isRealDate(values.event_date)) {
    errors.event_date = "That is not a real date. Use the form year-month-day, for example 2031-06-01.";
  } else if (values.event_date < today && values.event_date !== savedDate) {
    // Year-month-day dates sort correctly as plain text, so < means "earlier".
    errors.event_date = `The event date cannot be before today. Today is ${formatDate(today)} in Nigeria.`;
  }

  return errors;
}

// True for a day that exists, such as 2032-02-29, and false for 2031-02-30.
// The date is read and written back; an impossible day comes back as a different one.
function isRealDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

// 2031-06-01 becomes "1 June 2031".
export function formatDate(text: string): string {
  return new Date(`${text}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

// Saves a new list and returns the private code, which the owner's link is made from.
export async function createList(db: D1Database, values: Values): Promise<string> {
  const privateCode = newCode();
  await db
    .prepare("INSERT INTO lists (share_code, private_code, first_name, event, event_date) VALUES (?, ?, ?, ?, ?)")
    .bind(newCode(), privateCode, values.first_name, values.event, values.event_date)
    .run();
  return privateCode;
}

// Changes the first name, event and date of the list with this private code. Returns false when there is no such
// list, and then nothing was saved. The two codes never change, so both links keep working.
export async function updateList(db: D1Database, privateCode: string, values: Values): Promise<boolean> {
  const { results } = await db
    .prepare("UPDATE lists SET first_name = ?, event = ?, event_date = ? WHERE private_code = ? RETURNING id")
    .bind(values.first_name, values.event, values.event_date, privateCode)
    .all<{ id: number }>();
  return results.length > 0;
}

// Deletes the list with this private code for good. Returns false when there was no such list, which is also the
// answer to a second press of the button.
//
// It is one DELETE statement, scoped by the private code. The database does the rest: the list's gifts go with it
// (migration 0003), and every gift's claim goes with the gift (migration 0004). So no gift or claim can be left behind
// without a list, and a friend who claims a gift at the same moment either claims it before (and the claim goes with
// the list) or finds nothing after.
export async function deleteList(db: D1Database, privateCode: string): Promise<boolean> {
  const { results } = await db.prepare("DELETE FROM lists WHERE private_code = ? RETURNING id").bind(privateCode).all<{ id: number }>();
  return results.length > 0;
}

const sharedColumns = "share_code AS shareCode, first_name AS firstName, event, event_date AS eventDate";

// Each link kind looks in its own column, so a share code never opens the manage page.
export function findByPrivateCode(db: D1Database, code: string): Promise<List | null> {
  return db.prepare(`SELECT ${sharedColumns}, private_code AS privateCode FROM lists WHERE private_code = ?`).bind(code).first<List>();
}

export function findByShareCode(db: D1Database, code: string): Promise<SharedList | null> {
  return db.prepare(`SELECT ${sharedColumns} FROM lists WHERE share_code = ?`).bind(code).first<SharedList>();
}
