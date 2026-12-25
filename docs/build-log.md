# Build log

An honest record of building this app: each step or prompt, each error and its fix, and each moment that would confuse a beginner. It becomes lesson material. No account IDs, emails or tokens go in here.

Entries are in the order they happened. Tags: **Step**, **Error**, **Confusing**.

## Ticket 5: a friend claims a gift

- **Step.** The brief to the AI (paraphrased): build GitHub issue 5 from the two specs. On the share page every gift says "available" or "claimed" in words. An available one has one tap to claim it, then a confirmation page that names the gift, then the claim. No name. A friend can claim several. It must work with JavaScript off. The owner only learns how many are claimed. Tests first, as web requests. Not in this ticket: cancelling, the browser cookie, closing after the event.
- **Step.** Wrote 63 tests before any app code. First run: 61 failed and 2 passed. The 2 pass for the wrong reason ("a gift number that is left out gives 404" and "a share code does not open a claim page"): an app with no claim feature answers 404 to everything. The second one was rewritten so that a real claim exists first, and then the codes are tried.
- **Step.** Fourth migration, `0004_create_claims.sql`. It only adds a table. `gift_id` is `UNIQUE`, so the database refuses a second claim on one gift. `cancel_code` is `UNIQUE` too. The claim points at its gift with `ON DELETE CASCADE`, so removing a gift (ticket 7) takes its claim with it. The claim is a table of its own, not a column on `gifts`, so the owner's gift query cannot pick it up by accident.
- **Step.** The claim is one statement: `INSERT ... SELECT ... WHERE (the gift is on the list with this share code) ON CONFLICT DO NOTHING`. If the database saved a row, this friend won. If it saved nothing, a second query looks at why, only to pick the message. A "look first, then insert" version lets two friends both see "free". Checked by breaking it on purpose (below).
- **Confusing.** `INSERT ... SELECT ... ON CONFLICT` has a parsing trap in SQLite: the `ON` can be read as part of a join. It needs a `WHERE` before it. Mine has one, and I avoided a `JOIN` in that statement by using a sub-select for the list.
- **Step.** How the confirmation works. Opening the confirmation page is a GET and saves nothing. It holds a hidden field with a brand new random code from `newCode()`, and that code becomes the claim's secret cancel code. The server checks its shape strictly (exactly 22 letters, digits, `-` or `_`, no spaces trimmed) and the database refuses a code that is already in use. What nobody checks is that the code is truly random: the server trusts the friend's browser for that. A friend whose browser sent a weak code could only weaken their own claim.
- **Step.** Pressing the button sends a POST to the same address. The answers:
  - the claim worked: 303 to `/claim/<code>`, a tiny page that says "You're getting ..." and sends the same privacy headers as the manage page. An unknown code there says "This claim no longer exists." with 404.
  - the same form arrived again (a double tap, a reload): the same 303. The database compares the code with the saved one, so this is told apart from a stranger's claim without ever reading the saved code into the app.
  - "Someone just claimed this. Pick another gift.": **409**. The gift exists, but someone else got there first.
  - "This gift is no longer on the list.": **404**. A removed gift, a gift number nobody was given and a gift on another list all get the same answer. 410 ("gone for good") would claim to know the gift once existed, and a gift from another list must look the same as one that never was.
  - A code that is not the right shape, a form that is not a form, or a code that already belongs to a claim on a different gift: **400** "Something went wrong with that claim. Go back to the list and try again." It is never a success.
  - Opening the confirmation page for a claimed or removed gift gives the same messages and the same codes (409 and 404), with a way back to the list.
- **Step.** The confirmation page sends the same privacy headers as the manage page. The important one is `no-store`: the page holds a code that will be somebody's secret, and a cache that kept it could hand one friend's code to another.
- **Step.** Rule 2. The manage page shows "1 of 3 gifts claimed" and nothing else. The owner's gift query is untouched and never mentions claims. The count is a second, separate query that returns a single number. A test makes the same list three times, claims a different gift each time, and checks that the manage page, with the number taken out, is the same page and the same headers every time. The word "claimed" appears nowhere else on it.
- **Step.** Four older tests asked the share page for "no links at all" for a gift with no shop link. Every available gift now has a claim link, so they now ask for "no shop links" (`shopLinks` in `test/helpers.ts`).
- **Step.** A few lines of plain JavaScript turn the confirm button off as the form is sent, and turn it back on when the page is shown again (`pageshow`, which also runs when the Back button brings an old page back). Without JavaScript the form still works.
- **Error.** Mistakes of mine in the tests, none in the app: a test name with unescaped quotes that stopped the whole file from loading (the test tool printed a parse error, not a failure); `/claim/..` was turned into `/` by the web request tool before it left, so it returned the home page, not a claim page; my cross-site test tried to send `Origin` without `Sec-Fetch-Site`, but the helper always adds `same-origin`, and Astro trusts `Sec-Fetch-Site` first, so that case could never be refused. Now all three cross-site cases say `cross-site` or `same-site`.
- **Confusing.** I tried the page in a real browser against `npm run dev`. Pressing the button twice quickly turned the button off after the first press, and the claim worked. Pressing Back from the "You're getting" page does not show the confirmation page again: because it is `no-store`, the browser asks for it again, and the gift is now claimed, so the friend sees "Someone just claimed this. Pick another gift." about their own gift. The button-on-Back lines only help in browsers that bring the old page back from memory. This is a real flaw in the design, and for the same reason the "You're getting this" reminder in the same browser (ticket 14) is needed: the server cannot tell the claimant apart without a cookie. The wording was changed after the review (see "Second opinion on ticket 5").
- **Confusing.** Ticket 6 will let a friend cancel. A cancelled claim frees its cancel code, so if an old confirmation form is sent again after the cancel (Back, then press the button), the same code would claim the gift again. Ticket 6 must decide whether that is wanted.

### Breaking it on purpose

One break at a time, `npm test`, and the number of different tests that went red. All 24 were caught, and every file was restored:

- the `UNIQUE` on `gift_id` dropped (5); check first, then insert, with `UNIQUE` dropped (5) and with it kept (8)
- a repeated form treated as a loser (3); a code from another gift counted as success (1)
- claiming on GET (44); the gift-belongs-to-this-list check dropped (1); the code's shape not checked (3)
- the manage page showing which gifts are claimed (3); showing every list's claims in the count (1); claimed gifts moved to the end of the owner's list (3) and of the share page (1)
- the share page carrying the cancel code (2)
- the claim page without privacy headers (2); the confirmation page without them (1)
- the confirmation page giving the same code every time (11); making its code with `Math.random` (1)
- no `ON DELETE CASCADE` (3); the cross-site check off (8)
- the button script gone (1); never turned back on (1)
- a removed gift answering 409 (10); a claimed gift keeping its claim link (2); an unknown claim code answering 200 (5)

### Not checked

- The Back button in a browser that brings the old page back from memory (Safari does this even for `no-store`). I only ran the `pageshow` handler by hand, in Chromium, and saw the button come back on. The HTTP tests only check that the script lines are in the page.
- Not tried on a real phone, or with JavaScript off in a browser. Without JavaScript the page is a plain form and the tests drive it that way.
- Twenty requests at once is the most the tests send. The one-statement claim makes the winner the database's choice, but the real D1 service (a different engine from the test copy) was not tried with races.

### Second opinion on ticket 5

- **Error.** Pressing Back after claiming told the friend that someone else had just taken their gift. Gemini Neon suggested words that are true for everybody: "This gift is already claimed. If you just claimed it, you're all set. If not, pick another gift." Lesson: when the app can't tell two situations apart, write a message that is right in both.
- **Step.** Letting the browser keep a copy of the confirmation page (`Cache-Control: private`) had looked like another way out. It isn't: the page holds a secret code, and Back would ask "Claim Blender?" again, as if the claim had failed.
- **Step.** The tests had slowed down because each test file started its own copy of Cloudflare's runtime, about 3 seconds each. Now they share one (`isolate: false` in `vitest.config.ts`), and the clean-up after every test keeps them apart. No test was removed. Lesson: before deleting a slow test, find out what is slow.
- **Error.** Three tests ignored part of the answer they got, so they would have passed with it broken. Now they check it.

## Ticket 4: add gifts and see them on the share page

- **Step.** The brief to the AI (paraphrased): build GitHub issue 4 from the two specs. The owner adds gifts (a name, and optionally a price, a shop link and a note) on the manage page, at most 50 a list, and friends see them on the share page in the order they were added. Tests first, as web requests. No claims, editing or removing yet.
- **Step.** Wrote 92 new tests before any app code. First run: 83 failed and 9 passed. The 9 pass for the wrong reason: they check that something is refused (a share code in the manage address, a form from another website, a friend's page with no form), and an app with no gift feature refuses everything. A refusal test proves nothing until you break the real check on purpose and watch it go red, so that came last (see "Breaking it on purpose").
- **Step.** Third database migration, `0003_create_gifts.sql`. It only adds a table, so the code that is live now keeps working while the change goes in. Choices a beginner would not guess:
  - The gift number is `AUTOINCREMENT`. Plain SQLite can hand out the number of a removed gift again. Gifts are shown in number order, and claims (a later ticket) will point at a gift by its number, so a number must never come to mean a different gift.
  - The list owns its gifts with `ON DELETE CASCADE`, so deleting a list (a later ticket) takes its gifts with it.
  - Whether a gift is claimed is not a column here. Claims will get their own table, so the query that feeds the manage page cannot pick them up by accident (rule 2).
  - The price range and the `http://` or `https://` start of a link are repeated as `CHECK`s in the table. The app checks first and explains; the database is the last line of defence.
- **Step.** The 50-gift limit lives inside one SQL statement: `INSERT ... SELECT ... WHERE (SELECT COUNT(*) ...) < 50`. Counting first and inserting afterwards looks the same, but two gifts arriving at the same moment can both count 49 and both be saved. A single statement is finished before the next one starts, so one of the two sees 50. Checked by sending two gifts at once at 49, and ten at once at 45 (exactly five must win). The same statement finds the list by its private code, so a gift cannot be added without it.
- **Step.** Decisions on odd prices (all tested):
  - Digits, with commas allowed only as thousands separators: `25,000` and `25000` are the same, but `2,5000`, `1,,000`, `,500` and `25,` are refused, because nobody can tell what was meant.
  - A `₦` in front is accepted, since that is how prices are shown and people copy it. `25000₦`, `N5000` and `5000 naira` are refused.
  - Decimals (`12.50`, `25000.`), signs (`-5`, `+5`), exponents (`1e5`), hex (`0x10`), spaces inside (`25 000`) and digits from other scripts are refused with one message. `25.000` is refused too: to a Nigerian reader a dot is a decimal point.
  - Leading zeros are ignored: `007` is ₦7. Zero has its own message, and so does anything over ₦100,000,000.
  - Why so many cases: JavaScript's own `Number()` reads `1e5` as 100000 and `0x10` as 16 and `" "` as 0. The rule is checked on the typed text first, and `Number()` is only used on text that is already known to be plain digits.
- **Step.** Decisions on shop links (all tested): it must start with `http://` or `https://` (any capitals) and have a host. `javascript:`, `data:`, `file:`, `mailto:`, `//shop`, `shop.example`, `https://`, `https:///x`, `https://.`, a port out of range and backslashes are refused. A name and password in front (`https://shop.example@evil.example`) is refused, because that is a classic way to disguise where a link goes. Any space or invisible character anywhere inside is refused, with its own message: browsers quietly delete tabs and line breaks from links, so `java<tab>script:` could pass a naive check and still run. Links are shown as typed, with `rel="noopener noreferrer"`, so a shop is not told which page (possibly a private one) the link was on.
- **Step.** A form posted to a share address returns 405 ("method not allowed") and changes nothing. A post to an unknown code returns the usual "This list no longer exists." with 404.
- **Step.** Reused the helpers from ticket 3 for counting characters and finding invisible text, by exporting them from `src/lists.ts` instead of copying them.
- **Error.** First full run: 4 failures, all mistakes in my tests, none in the app.
  - The test tool reports an attribute as it was written in the HTML, so `&` arrives as `&amp;` and `"` as `&quot;`. The test now turns them back before comparing.
  - Two "link has a space in it" cases put a non-breaking space and an ideographic space at the end. Spaces at the ends are trimmed on purpose, so those links were correctly accepted. Moved the spaces to the inside.
  - The "a few characters hide a huge amount of text" test used 5,000 hidden parts. The cap is 20 times the limit, so for a note (limit 300) it is 6,000 and 5,000 was still counted by what a person sees. The test now works out the cap from the limit.
- **Confusing.** While breaking the code on purpose, the run reported `Tests 139 passed (163)` and `1 error`, with no failed test named. Cause: my test helper labels a failure with the first 100 characters of what was typed, cutting through the middle of an emoji. Half an emoji is not valid text, and the test tool crashed while sending it. A tool that crashes while reporting a failure hides the failure. Fix: cut by whole characters.
- **Confusing.** A few `FAIL` lines print the typed text in full, and a gift name made of 101 emoji is a wall of emoji. Keep labels short.

### Breaking it on purpose

Changed the code one way at a time, ran `npm test`, and checked that something went red before putting it back:

- limit of 51 gifts instead of 50 (4 tests failed)
- counting first, then inserting, instead of one statement (2 failed: the two tests that send gifts at the same moment)
- the link check letting any scheme through, `javascript:` included (1 failed)
- the hidden-character check on links removed (1 failed); a name and password allowed in links (1 failed)
- friends, then the owner, seeing the newest gift first (2 failed each)
- the link losing its `rel` (16 failed)
- the price check replaced by "whatever `Number()` accepts" (4 failed); decimals allowed (3 failed); the lowest price changed to 0 (1 failed); the highest price one too high (2 failed)
- the gift name limit 101, the note limit 301, the shop link limit 501 (2, 3 and 2 failed)
- the cross-site check turned off (7 failed)
- a note shown as raw HTML (1 failed)
- a gift added without needing the private code (3 failed)
- the share page treating a posted form like a page view (1 failed)
- an empty shop link stored as empty text instead of nothing (43 failed, from the database's own `CHECK`)

### Second opinion on ticket 4

- **Error.** Gemini Neon found that real links would be refused. WhatsApp can put an invisible mark at the start or end of something you copy, and the owner was told to remove a character they couldn't see. Links containing emoji such as 🛍️ were refused too, because that emoji is stored with an invisible part, while 🎁 was fine. Fix: drop the marks at the ends, and allow the emoji parts after the website's name but never inside it. Lesson: strict checks need real examples of good input, not only bad.
- **Error.** Three tests looked for "no shop link" in a way that skipped a broken one, one ignored the note it had typed, and one promised a check it didn't make. All passed. Fixed the checks, or the name.

### Not checked

- Not tried in a real browser or on a real phone: the tests read the HTML the server sends. The price box uses the number keypad on phones (`inputmode="numeric"`), which has no comma key; commas are optional.
- Rule 2 (the manage page never shows which gifts are claimed) has nothing to test yet, because there are no claims. It is protected by shape: the owner's gift type has no claimed field, and the owner's query never touches claims.

## Ticket 3: create a list and open its two links

- **Step.** The brief to the AI (paraphrased): build GitHub issue 3 from the two specs. An owner types a first name, an event and a date, and lands on a manage page that shows a share link and a private link. The share link opens a friend's view of the empty list. Write each test first and watch it fail. Nothing else: no gifts, claims, editing or design.
- **Step.** Wrote the tests before any app code, as web requests to the built app. First run: 59 of 66 failed, and 7 passed: the 6 old ones, plus one new one that Astro's built-in protection already satisfied. A test you have never seen fail proves nothing, so this is the step to show a student.
- **Step.** Added a second database migration, `0002_create_lists.sql`, instead of editing the first. It only adds a table, so the code that is live now keeps working while the new database change goes in just before the new code.
- **Step.** Picked how a link code is made: 16 random bytes (128 bits) from `crypto.getRandomValues`, written with letters and digits so it is safe in a link (22 characters). `Math.random()` is not allowed, because its numbers can be predicted. The share code and the private code are two separate draws, so neither can be worked out from the other. Each page looks the code up in its own column, so the share code cannot open the manage page.
- **Step.** Tested "does not use `Math.random`" by replacing it with a function that always returns 0.5 and checking that new lists still get different codes. Not a proof of security, but it fails the moment someone swaps in the wrong generator. Checked that by making that exact swap and watching one test go red.
- **Step.** Tested the Nigerian midnight with a clock the test sets: at 22:59:59 UTC (one second before midnight in Nigeria) today's date is still allowed, and at 23:00:00 UTC it is refused. Also New Year, where the UTC year and the Nigerian year differ for an hour. Checked that these tests fail if the app uses the UTC day instead.
- **Confusing.** "Nigerian time" is simply UTC plus one hour, all year, because Nigeria has no clock changes. So today's date is "the server's clock plus one hour, read as a UTC date". Lesson: say that sentence out loud before writing code; it is the whole trick.
- **Step.** An impossible date such as 30 February: JavaScript quietly turns `2031-02-30` into 2 March instead of refusing it. The fix is to turn the text into a date, write it back as text, and refuse it if it came back different.
- **Step.** Counted characters with `[...text].length`, so a simple emoji counts as one. (Not all of them do; see "Second opinion" below.) Spaces around a value are removed before checking, so a name of only spaces (or tabs, or a non-breaking space) counts as empty.
- **Confusing.** Astro already refuses a form posted from another website. It is on by default (`security.checkOrigin`) and is invisible until a test sends a form with a foreign `Origin` header and gets a `403`. Written out in `astro.config.mjs` so nobody turns it off by accident, and covered by tests. It looks at `Sec-Fetch-Site` first and `Origin` second. A page that sends `Referrer-Policy: no-referrer` makes browsers send `Origin: null` with its own forms. Astro accepts that only when `Sec-Fetch-Site: same-origin` comes with it, which older phones don't send (see "Second opinion" below).
- **Error.** One of my tests failed on a page that was actually safe. It checked that typed HTML such as `"><img src=x>` appeared as `&lt;img` inside a form field. Astro only escapes the quote in an attribute value, which is enough, because inside quotes a `<` is plain text. Fix: stop looking for particular spelling in the HTML text, and instead read the page the way a browser does with `HTMLRewriter` (available in the test runtime) and check that it contains no `<img>`, `<script>` or `<b>` element. Lesson: test what the page does, not how the text happens to be written.
- **Confusing.** A page file named `[code].astro` needs quotes or a backslash in a shell, because `[` means something to the shell. Also in Astro a page can `return new Response(...)` from its top section, which is how the form redirects after saving.
- **Confusing.** The redirect after saving is status 303, not 302. It tells the browser to ask for the next page with a plain GET, so reloading the manage page never sends the form again.
- **Step.** The private pages send `Referrer-Policy: no-referrer` (later changed to `same-origin`), `X-Robots-Tag: noindex` and `Cache-Control: no-store`. The redirect that carries the private link sends them too, and so does the "no such list" answer on a manage link. Cheap, and it means nothing about a manage address can end up cached or passed on.
- **Step.** "Never log private links": the app never prints anything, and it does not turn on Cloudflare's Workers Logs, which would record request addresses. A test watches every `console` method while a list is made and opened, and checks the private code never shows up.
- **Step.** Mutation check: broke the code on purpose in four ways (UTC day instead of Nigerian day, share page looking in the private column, `Math.random` for codes, the cross-site check switched off) and made sure the tests went red each time. This found nothing new, which is the point.
- **Confusing.** `npm test` (build, then 66 tests) takes about 10 seconds on a warm laptop run and up to 16 the first time after a change. The tests themselves take under 5 seconds; most of the time is the build and starting a runtime per test file.
- **Step.** Fake clock: `vi.useFakeTimers({ now, toFake: ["Date"] })` moves only the date. Faking every timer as well risks hanging anything that waits, such as the database.

### Second opinion on ticket 3

- **Step.** Gemini Neon reviewed the code again. All 66 tests passed, and it still found real gaps.
- **Error.** If the database failed, every page came back completely blank, and the manage page lost its privacy headers. Fix: an error page (`src/pages/500.astro`) with a plain message and the same headers. The test breaks the database on purpose by deleting the table.
- **Error.** The share page's code was handed the private code, although it never showed it. One careless edit later could have leaked it. Fix: the share page's database query no longer asks for it. Lesson: the safest secret is the one you never fetch.
- **Error.** 👋🏽 counted as two characters and a family emoji as seven, so a short name could be refused as too long. Fix: `Intl.Segmenter`, which is built into JavaScript and counts what a person sees. That opened a new hole, since one visible character can hide thousands of stored ones, so there is a cap on that too.
- **Error.** A name made only of invisible characters, which people paste to send "blank" WhatsApp messages, was accepted. Fix: text must contain at least one character you can see.
- **Error.** Three tests would have passed with the feature broken: their names promised more than they checked. Lesson: read a test's name, then ask whether the test would notice if that stopped being true.
- **Step.** Changed `Referrer-Policy` from `no-referrer` to `same-origin`. Other websites still never see the private address, and by the web's rules older iPhones will send a proper `Origin` with the owner's forms, so they won't be refused. Not yet tried on a real old iPhone.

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
- **Fix.** Point the plugin at the built app instead (`.cloudflare/output/v1/workers/default/bundle/entry.mjs`), so `npm test` is "build, then test". It works first time, takes about 10 seconds, and has a bonus: the tests run exactly the thing that gets deployed. The same build can be deployed afterwards.
- **Step.** The plugin runs the tests and the app in the same runtime. That lets a test move the server's clock with `vi.useFakeTimers({ now })`, with no special code in the app. The app reads the time in one place, `src/clock.ts`, and only from the server. To see the clock in action, the page footer prints the current year.
- **Step.** Test that a visitor cannot set the clock: try a `?now=` address, `x-now` and `Date` headers and a `now` cookie claiming the year 2099, and check the page still shows the test's clock. The real protection is that no code reads the request for the time.
- **Error.** First test run: 2 of 3 failed. The page contained `&copy; 2031` but the test looked for the `©` symbol. Astro writes the HTML code `&copy;` for it. Fix: assert on the HTML as the server sends it. Lesson: tests see the page's HTML, not what a browser draws.

### First deploy, by hand

- **Step.** `cf d1 migrations apply <id>` to put the migration on the live database, then `cf deploy`. Result: the page is live at a free `workers.dev` address.
- **Error.** `cf d1 migrations apply wishlist-db` failed: `Expected a D1 database ID ... Database names ... are not accepted`. The command wants the long id (a UUID), not the name. Fix: use the id in the `deploy` script in `package.json`. A beginner will find it odd that the name works in some places and the id in others. The id is not a secret.
- **Confusing.** This first deploy by hand is only needed because Workers Builds can only connect to a Worker that already exists. After this, nobody deploys by hand again.
- **Confusing.** `cf d1 migrations apply` talks to the live database unless you add `--local`. There is no `--remote` flag. Running it twice is safe: the second run prints `[]` because nothing is left to apply.

### Connecting GitHub to Cloudflare (Workers Builds)

- **Step.** Made the private GitHub repo with `gh repo create --private` and pushed `main`.
- **Step.** Connected it with the `cf builds` commands instead of the dashboard: `cf builds repos connections replace` (needs the GitHub account id and repo id, from `gh api repos/<owner>/<repo>`), then `cf builds workers create <worker-id>` with the build and deploy commands.
- **Confusing.** The commands ask for the Worker's *script tag*, which is a long hex id, not its name. Find it with `cf workers scripts search`.
- **Confusing.** A build needs a *build token*, which is a permission Cloudflare gives its build machine. Making a new one needs a new API token, which is a dashboard step. An existing build token on the account was reused instead. A student's first project makes its own token in the dashboard when they connect the repo, so this step looks different for them.
- **Error.** Asking for "previews" to be turned on failed: `Cannot enable preview settings while a non-production trigger exists`. Creating the build setup already created the rule that builds other branches. Fix: leave the previews feature off. Other branches still build, using the "non-production" commands.
- **Confusing.** Cloudflare's wording is "build command" and "deploy command", plus separate ones for "non-production branches". Our setup: every branch runs `npm test` (build, then tests). Only `main` runs `npm run deploy` (apply the live database changes, then deploy). Other branches run `npx cf deploy --prebuilt --dry-run`, which checks the build and deploys nothing. Cloudflare insists on some deploy command for other branches, so a harmless one is used.
- **Confusing.** The spec says the tests go in the build command and then the build. Here the tests need the built app, so `npm test` builds first and then tests, and the deploy step reuses that same build with `--prebuilt`. The thing tested is exactly the thing deployed.
- **Step.** First push to `main` started a build by itself. It cloned, installed (`npm clean-install`), ran `npm test` (3 tests passed), applied migrations, and deployed. About 45 seconds from push to live. Cloudflare's build machine used Node 24 and npm 10, and the tests passed there without changes.
- **Error.** While watching builds I asked the Cloudflare API for the build list several times in a row and was blocked: `429 Too Many Requests`, retry after about 250 seconds. Every `cf` command first looks up the account, and that lookup is what is rate limited. Fix: wait, and set the account id in the `CLOUDFLARE_ACCOUNT_ID` environment variable so the lookup is skipped. Lesson: don't refresh a status command in a tight loop.

### Proving the gate

- **Step.** Pushed a change to the page text. No other action. About a minute later the live page showed it. This is the "no manual step" check.
- **Step.** Recorded a fingerprint (a hash) of the live page, then pushed a commit with one deliberately failing test (`expect(1 + 1).toBe(3)`) straight to `main`.
- **Result.** Cloudflare's build failed at `npm test`: `Failed: error occurred while running build command`. The log has no "Executing user deploy command" line, so the migrations and deploy never ran. The live page fingerprint was identical before and after.
- **Step.** Undid it with a normal `git revert` commit and a normal push (no force). The next build passed and deployed.
- **Step.** Pushed a spare branch to check other branches. It ran `npm test` and the dry-run deploy command only: no migrations, nothing deployed. Deleted the branch afterwards.
- **Confusing.** The failed build is on `main`, so GitHub shows it as the latest commit even though the live site is fine. A student will worry. Say that the live page is the last passing version, and show how to check.

### Running it on a laptop

- **Error.** `npm run dev` started but the page returned a 500 error. Cause: the local database had no tables yet because migrations only ran inside the tests. Fix: `npm run db:local` once (`cf d1 migrations apply <id> --local`). Lesson: a local database is a separate, empty copy until you apply the migrations to it.

### Second opinion from a different AI

- **Step.** A different company's AI (Gemini Neon) reviewed the code, which Claude wrote. All tests were passing, and it still found problems that would have hurt on the very next ticket.
- **Error.** Data written by one test was still there for the next one. Nothing showed it yet, because no test wrote anything. Fix: empty the database and apply the migrations before every test (`test/setup.ts`).
- **Error.** Asking for an address that doesn't exist crashed inside the tests, because the test setup didn't include the app's static files. Fix: add them, and load the rest of the settings from `cloudflare.config.ts` so the tests and the live app can't drift apart.
- **Error.** `npm run deploy` could be run from a laptop, skipping the tests and changing the live database. Fix: it now refuses to run anywhere except Cloudflare's build machine.
- **Confusing.** On Windows, `&&` works inside npm commands, but pasting a line containing `&&` into the older Windows PowerShell gives an error. Students should run `npm test`, not the commands inside it.
- **Step.** The tools need Node 22 (22.23.4 or newer), Node 24, or Node 26 and up. Nodes 23 and 25 are left out. Tell students to install Node 24.
- **Lesson.** Passing tests only prove what they check. A second reader finds what nobody thought to check.

### Still to try before writing lesson 1

- The Cloudflare dashboard steps for connecting GitHub. This build used commands and an existing build token, which a student won't have.

### Not done

- The Claude Code cloud session check could not be run from here. It needs a person to open the repo in Claude Code on the web.
