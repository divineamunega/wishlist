// Sent with every page that only the owner should see, and with the redirect to it.
// - no-referrer: when the owner clicks a link on the page, the private address is not passed along.
// - noindex: search engines are asked not to list the page.
// - no-store: browsers and caches along the way are asked not to keep a copy.
export const privateHeaders = {
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
  "Cache-Control": "no-store",
};
