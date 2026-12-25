// The one place the app asks "what time is it?".
//
// It reads the server's own clock and nothing else. It never looks at the
// request, so a visitor cannot change the time. Tests move the clock with
// `vi.useFakeTimers({ now })`, which works because the tests and the app run in the
// same Cloudflare runtime.
export function now(): Date {
  return new Date();
}
