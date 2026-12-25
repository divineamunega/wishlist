# Wishlist

A web page where someone lists gifts they'd like, shares one link, and friends claim gifts so nobody buys the same one twice. This is the reference app for the "Ship with AI" course.

The specs live in the course repo, `divineamunega/ship-with-ai`: `docs/wishlist-spec.md` (how the app behaves, plus "Notes for the builder") and `docs/course-spec.md` (the Reference app and Testing Decisions sections). The work is split into tickets there as GitHub Issues. Where the two specs disagree about the app, the wishlist spec wins.

## Stack

npm, TypeScript, Astro with `@astrojs/cloudflare`, Cloudflare Workers, and Cloudflare D1 (SQLite) with plain SQL migration files in `migrations/`. No ORM. Cloudflare is set up through `cloudflare.config.ts` and the `cf` command line tool. There is no Wrangler.

## Commands

- `npm run db:local`: apply the migrations to the local database. Run it once, and again after adding a migration. Without it, `npm run dev` shows an error page.
- `npm run dev`: run the app locally with a local database.
- `npm test`: build the app, then run the tests against the built app. Takes about 7 seconds. This is the fast test that gates every deploy.
- `npm run build`: build only.
- `npm run deploy`: apply the database migrations to the live database, then deploy. Cloudflare runs this on `main`. Don't run it by hand unless you mean to change the live site.
- New database change: add the next numbered file to `migrations/` (for example `0002_create_lists.sql`). Never edit a migration that has already shipped.

## How the tests work

Tests send real HTTP requests to the built app (`exports.default.fetch(...)` in `test/*.test.ts`), running in Cloudflare's own runtime (`workerd`) with a fresh local D1 database that has every migration applied. They never import app modules directly, so they still pass after a rewrite.

The server's clock is read in one place, `src/clock.ts`, and only from the server itself, never from the request. Tests set it with `vi.useFakeTimers({ now })`, which works because the tests and the app share one runtime. Don't add any way for a request to set the time.

## Shipping

Every push to `main` goes live by itself through Workers Builds. The build command is `npm test` (build, then tests; any failure stops the deploy). The deploy command is `npm run deploy` and runs on `main` only. Other branches run the build command only.

## Keeping a log

`docs/build-log.md` records each step, error and confusing moment while building. It becomes lesson material. Add to it as you go, honestly and concretely, and leave out account IDs, emails and tokens.
