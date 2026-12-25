export const LIMITS = { first_name: 50, event: 80 };

export type Values = { first_name: string; event: string; event_date: string };
export type Errors = Partial<Record<keyof Values, string>>;

export type List = { firstName: string; event: string; eventDate: string; shareCode: string; privateCode: string };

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

// Reads the create form. Spaces around a value are dropped, so spaces alone count as nothing.
export function readValues(form: FormData | null): Values {
  const read = (name: keyof Values) => {
    const value = form?.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  return { first_name: read("first_name"), event: read("event"), event_date: read("event_date") };
}

// Returns a message for each field that is not acceptable. No messages means the form is fine.
export function checkValues(values: Values, today: string): Errors {
  const errors: Errors = {};

  // Counting with [...text] counts each emoji as one character, as the owner sees it.
  const length = (text: string) => [...text].length;

  if (!values.first_name) {
    errors.first_name = "Enter your first name.";
  } else if (length(values.first_name) > LIMITS.first_name) {
    errors.first_name = `Your first name must be ${LIMITS.first_name} characters or fewer. Yours is ${length(values.first_name)}.`;
  }

  if (!values.event) {
    errors.event = "Enter the event, for example birthday or wedding.";
  } else if (length(values.event) > LIMITS.event) {
    errors.event = `Your event must be ${LIMITS.event} characters or fewer. Yours is ${length(values.event)}.`;
  }

  if (!values.event_date) {
    errors.event_date = "Pick the date of the event.";
  } else if (!isRealDate(values.event_date)) {
    errors.event_date = "That is not a real date. Use the form year-month-day, for example 2031-06-01.";
  } else if (values.event_date < today) {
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

const columns = "share_code AS shareCode, private_code AS privateCode, first_name AS firstName, event, event_date AS eventDate";

// Each link kind looks in its own column, so a share code never opens the manage page.
export function findByPrivateCode(db: D1Database, code: string): Promise<List | null> {
  return db.prepare(`SELECT ${columns} FROM lists WHERE private_code = ?`).bind(code).first<List>();
}

export function findByShareCode(db: D1Database, code: string): Promise<List | null> {
  return db.prepare(`SELECT ${columns} FROM lists WHERE share_code = ?`).bind(code).first<List>();
}
