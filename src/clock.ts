// The one place the app asks "what time is it?".
//
// It reads the server's own clock and nothing else. It never looks at the
// request, so a visitor cannot change the time. Tests move the clock with
// `setClock` in test/helpers.ts, which works because the tests and the app run in the
// same Cloudflare runtime.
export function now(): Date {
  return new Date();
}

// Today's date in Nigerian time, written year-month-day. Nigeria is one hour ahead
// of UTC all year round (no clock changes), so its day starts at 23:00 UTC.
export function todayInNigeria(): string {
  const oneHour = 60 * 60 * 1000;
  return new Date(now().getTime() + oneHour).toISOString().slice(0, 10);
}
