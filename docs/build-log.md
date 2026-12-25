# Build log

An honest record of building this app: each step or prompt, each error and its fix, and each moment that would confuse a beginner. It becomes lesson material. No account IDs, emails or tokens go in here.

Entries are in the order they happened. Tags: **Step**, **Error**, **Confusing**.

## Ticket 2: a plain page, live, with tests that can block a deploy

### Start

- **Step.** The brief to the AI (paraphrased): build GitHub issue 2 from the specs. A private repo, a plain page at a public workers.dev address, a test that sends a request to the running app using a local copy of the database and a clock the test can set, and a deploy that is blocked when a test fails. The folder started with only a generated README and an icon.
- **Confusing.** The Cloudflare command line tool keeps separate sign-ins, called profiles. A brand-new folder uses a profile called `default`, which is not the one used for the author's other projects. Both profiles can see the same account, so nothing looks wrong until something is created in the wrong place. Fix: bind the folder to the right profile with `cf auth activate <profile> .` and confirm with `cf auth whoami` (the `profile` line shows `source: directory`) before creating anything. The student version of this: check who you are signed in as before you create anything.
- **Step.** Checked the names were unused before creating them: the GitHub repo name, the Worker name and the database name. A Worker is the program Cloudflare runs for you; D1 is Cloudflare's database.

### Installing

- **Step.** `npm install` for Astro and the Cloudflare adapter, then for the dev tools (the `cf` tool, Vitest and its Cloudflare plugin, TypeScript).
- **Confusing.** The first install took a few minutes with no progress shown. A beginner would think it had frozen. Say it will take a while.
- **Confusing.** npm printed `install-scripts ... workerd ... not yet covered by allowScripts`. That is npm 11 telling you a package wants to run a setup script and you haven't approved it. The install still worked and the tests ran, so it was only a warning here. A beginner will read it as an error.
- **Error / Confusing.** The brief and most documentation online say "Cloudflare Workers" means a `wrangler.jsonc` file and the `wrangler` tool. The newest Astro adapter (`@astrojs/cloudflare` 15) refuses to build if it finds a Wrangler config file, and wants `cloudflare.config.ts` and the newer `cf` tool instead. I installed Wrangler first, then removed it. Fix: use `cloudflare.config.ts` and `cf`. Lesson impact: any tutorial or AI answer that mentions `wrangler` is out of date for this setup, and a student's AI may suggest it. Put a note in CLAUDE.md to prevent that.

### The database

- **Step.** Created the database with `cf d1 create --name wishlist-db`. Put its id in `cloudflare.config.ts`. (A database id is not a secret.)
- **Step.** First migration, `migrations/0001_create_app_meta.sql`: a tiny table with one row. A migration is a numbered SQL file that changes the database's shape. The page reads that one row on every visit and shows nothing from it, which proves the whole path works.

### The surprise in the build

- **Confusing.** The first `cf build` quietly printed "Enabling sessions with Cloudflare KV" and "Enabling image processing with Cloudflare Images". The adapter had added two extra things (a KV store called SESSION and an images service) that Cloudflare would create on the first deploy. This app needs neither, and creating things nobody asked for is a surprise on someone's account. Fix: `session: false` and `imageService: "passthrough"` in `astro.config.mjs`. Then the build output lists only the database and the static files. Lesson: read the build's output once, line by line, before the first deploy.

### The tests

- **Step.** Goal: tests that send requests to the running app, with a real local D1 database that has the migrations applied. First try: the Cloudflare Vitest plugin (`@cloudflare/vitest-plugin`), which runs tests inside Cloudflare's own runtime.
- **Error.** The author's other project uses that plugin, but its tests import code directly. Asking the plugin to run the Astro app straight from its source (`@astrojs/cloudflare/entrypoints/server`) failed: `Could not resolve ...` and `Cannot find module cloudflare:test-internal`. Astro's code uses special imports that only Astro's own build understands, and the adapter also starts its own Cloudflare runtime, so the two collide. Getting it to work would need fragile glue code.
- **Fix.** Point the plugin at the built app instead (`.cloudflare/output/v1/workers/default/bundle/entry.mjs`), so `npm test` is "build, then test". It works first time, takes about 7 seconds, and has a bonus: the tests run exactly the thing that gets deployed. The same build can be deployed afterwards.
- **Step.** The plugin runs the tests and the app in the same runtime. That lets a test move the server's clock with `vi.useFakeTimers({ now })`, with no special code in the app. The app reads the time in one place, `src/clock.ts`, and only from the server. To see the clock in action, the page footer prints the current year.
- **Step.** Test that a visitor cannot set the clock: try a `?now=` address, `x-now` and `Date` headers and a `now` cookie claiming the year 2099, and check the page still shows the test's clock. The real protection is that no code reads the request for the time.
- **Error.** First test run: 2 of 3 failed. The page contained `&copy; 2031` but the test looked for the `©` symbol. Astro writes the HTML code `&copy;` for it. Fix: assert on the HTML as the server sends it. Lesson: tests see the page's HTML, not what a browser draws.
