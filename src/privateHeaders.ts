// Sent with every page that only the owner should see, with the redirect to it, and with the error page.
// - same-origin: when the owner clicks a link to another website, the private address is not passed
//   along. "no-referrer" would hide it from this app too, and older iPhones would then have the
//   owner's own forms refused, because the app could not tell where they came from.
// - noindex: search engines are asked not to list the page.
// - no-store: browsers and caches along the way are asked not to keep a copy.
export const privateHeaders = {
  "Referrer-Policy": "same-origin",
  "X-Robots-Tag": "noindex",
  "Cache-Control": "no-store",
};
