import { beforeEach, describe, expect, it } from "vitest";
import { countElements, createList, get, listCount, post, postRaw, setClock, TEST_NOW, validList } from "./helpers";

beforeEach(() => setClock(TEST_NOW));

// A refused form comes back with status 400, the message, and what the owner typed.
async function refused(fields: Record<string, string>) {
  const response = await post("/", fields);
  expect(response.status).toBe(400);
  expect(response.headers.get("location")).toBeNull();
  return response.text();
}

describe("first name and event (rule 9)", () => {
  const cases = [
    { field: "first_name", limit: 50, missing: "Enter your first name.", tooLong: "Your first name must be 50 characters or fewer. Yours is 51." },
    { field: "event", limit: 80, missing: "Enter the event, for example birthday or wedding.", tooLong: "Your event must be 80 characters or fewer. Yours is 81." },
  ];

  for (const { field, limit, missing, tooLong } of cases) {
    describe(field, () => {
      it("is refused when missing", async () => {
        const { [field as "event"]: _left, ...rest } = validList;
        expect(await refused(rest)).toContain(missing);
      });

      it("is refused when empty or only characters nobody can see", async () => {
        // Spaces, tabs, new lines, then the invisible characters people paste to send "blank" messages.
        for (const blank of ["", "   ", "\t\n ", "\u00a0\u00a0", "\u200b", "\u2800", "\u3164 \u3164", "\u200d\ufe0f"]) {
          expect(await refused({ ...validList, [field]: blank })).toContain(missing);
        }
      });

      it(`is accepted at exactly ${limit} characters`, async () => {
        await createList({ [field]: "a".repeat(limit) });
      });

      it(`is accepted at ${limit} characters plus spaces around them`, async () => {
        await createList({ [field]: `  ${"a".repeat(limit)}  ` });
      });

      it(`is refused at ${limit + 1} characters, and says how long it was`, async () => {
        expect(await refused({ ...validList, [field]: "a".repeat(limit + 1) })).toContain(tooLong);
      });

      it("counts what a person sees as one character, even when it is stored as several parts", async () => {
        for (const one of ["🎁", "👋🏽", "🇳🇬", "👨‍👩‍👧‍👦", "e\u0323\u0301"]) {
          const { manageHtml } = await createList({ [field]: one.repeat(limit) });
          expect(manageHtml).toContain(one.repeat(limit));
          expect(await refused({ ...validList, [field]: one.repeat(limit + 1) }), one).toContain(tooLong);
        }
      });

      it("is refused when a few characters hide a huge amount of text", async () => {
        expect(await refused({ ...validList, [field]: "e" + "\u0301".repeat(5000) })).toContain("characters or fewer. Yours is 5001.");
      });
    });
  }
});

describe("event date (rules 6 and 9)", () => {
  const notReal = "That is not a real date. Use the form year-month-day, for example 2031-06-01.";

  it("is refused when missing or empty", async () => {
    const { event_date: _left, ...rest } = validList;
    expect(await refused(rest)).toContain("Pick the date of the event.");
    expect(await refused({ ...validList, event_date: "  " })).toContain("Pick the date of the event.");
  });

  it("is refused when it is not a real day on the calendar", async () => {
    const impossible = [
      "2031-02-30", // 30 February
      "2031-02-29", // 2031 is not a leap year
      "2031-04-31",
      "2031-13-01",
      "2031-00-10",
      "2031-06-00",
      "2031-06-32",
    ];
    for (const date of impossible) {
      expect(await refused({ ...validList, event_date: date }), date).toContain(notReal);
    }
  });

  it("is refused when it is not written year-month-day", async () => {
    for (const date of ["tomorrow", "01/06/2031", "2031-6-1", "31-06-2031", "2031-06-01T10:00", "20310601", "2031-06-01 extra"]) {
      expect(await refused({ ...validList, event_date: date }), date).toContain(notReal);
    }
  });

  it("accepts 29 February in a leap year", async () => {
    const { sharePath } = await createList({ event_date: "2032-02-29" });
    expect(await (await get(sharePath)).text()).toContain("29 February 2032");
  });

  it("accepts today, and refuses yesterday", async () => {
    setClock("2031-06-01T10:00:00Z");
    await createList({ event_date: "2031-06-01" });
    expect(await refused({ ...validList, event_date: "2031-05-31" })).toContain(
      "The event date cannot be before today. Today is 1 June 2031 in Nigeria.",
    );
  });

  // Nigeria is one hour ahead of UTC all year, so its day changes at 23:00 UTC.
  describe("the Nigerian midnight boundary", () => {
    it("still counts the day as today one second before midnight in Nigeria", async () => {
      setClock("2031-06-01T22:59:59Z");
      await createList({ event_date: "2031-06-01" });
    });

    it("counts the day as yesterday from the first second after midnight in Nigeria", async () => {
      setClock("2031-06-01T23:00:00Z");
      expect(await refused({ ...validList, event_date: "2031-06-01" })).toContain(
        "The event date cannot be before today. Today is 2 June 2031 in Nigeria.",
      );
      await createList({ event_date: "2031-06-02" });
    });

    it("is already the new day in Nigeria while it is still the old day in UTC", async () => {
      setClock("2031-06-01T23:30:00Z");
      await refused({ ...validList, event_date: "2031-06-01" });
      await createList({ event_date: "2031-06-02" });
    });

    it("treats midnight in UTC as 1am on the new day in Nigeria", async () => {
      setClock("2031-06-02T00:00:00Z");
      await createList({ event_date: "2031-06-02" });
      await refused({ ...validList, event_date: "2031-06-01" });
    });

    it("works across New Year", async () => {
      setClock("2031-12-31T23:30:00Z");
      await refused({ ...validList, event_date: "2031-12-31" });
      await createList({ event_date: "2032-01-01" });
    });
  });
});

describe("a refused form", () => {
  it("lists every problem at once", async () => {
    const html = await refused({ first_name: " ", event: "", event_date: "2031-02-30" });
    expect(html).toContain("Enter your first name.");
    expect(html).toContain("Enter the event");
    expect(html).toContain("That is not a real date.");
  });

  it("gives back what the owner typed, so they only fix the mistake", async () => {
    const html = await refused({ first_name: "Ada", event: "Ada's big day", event_date: "2031-02-30" });
    expect(html).toContain('value="Ada"');
    expect(html).toContain(`value="Ada's big day"`);
    expect(html).toContain('value="2031-02-30"');
  });

  it("gives back text that is too long, without cutting it short", async () => {
    const long = "a".repeat(51);
    expect(await refused({ ...validList, first_name: long })).toContain(`value="${long}"`);
  });

  it("shows typed HTML as text and never as markup", async () => {
    const html = await refused({ first_name: '"><img src=x onerror=alert(1)>', event: "<script>alert(1)</script>", event_date: "nope" });
    // The quote in the typed text is escaped, so it cannot end the value early and add its own markup.
    expect(html).toContain('value="&quot;>');
    expect(await countElements(html, ["img", "script"])).toBe(0);
  });

  it("saves nothing, and the next good form still works", async () => {
    await refused({ ...validList, first_name: "" });
    expect(await listCount()).toBe(0);
    await createList();
    expect(await listCount()).toBe(1);
  });

  it("is also refused when the form is empty", async () => {
    const response = await post("/", {});
    expect(response.status).toBe(400);
  });

  it("is refused, not a crash, when what arrives is not a form", async () => {
    const response = await postRaw("/", '{"first_name":"Ada"}', "application/json");
    expect(response.status).toBe(400);
  });
});
