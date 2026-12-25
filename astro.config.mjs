import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  output: "server",
  adapter: cloudflare({ imageService: "passthrough" }),
  // This app has no logins, so skip the session storage Astro would otherwise set up.
  session: false,
  // Refuse forms sent from other websites. This is already Astro's default; it is written out
  // so nobody turns it off by accident. Tests: test/links.test.ts.
  security: { checkOrigin: true },
});
