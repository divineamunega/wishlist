# Build log

An honest record of building this app: each step or prompt, each error and its fix, and each moment that would confuse a beginner. It becomes lesson material. No account IDs, emails or tokens go in here.

Entries are in the order they happened. Tags: **Step**, **Error**, **Confusing**.

## Ticket 8: the owner clears every claim, or deletes the list

- **Step.** The brief to the AI (paraphrased): build GitHub issue 8. The owner can clear every claim at once after a warning that genuine claims go too, and the button is off when nothing is claimed. The owner can delete the list for good after a confirmation, and land on the create page with "List deleted". Every old link then says the right thing (rule 8). Also from the reviews of tickets 4 and 7: when the list goes at the same moment as another action, say the list is gone, not the gift. Same pattern as ticket 7: a link to a confirmation page, a plain form that works without JavaScript, a 303 afterwards, one SQL statement scoped by the private code, a fixed word in the address. The owner may learn how many gifts are claimed, never which. Plain HTML, no styling. Not in this ticket: closing after the event (9).
- **Step.** Wrote the 56 new tests first, as web requests, and ran them against the old app: 47 failed and 9 passed. I looked at the 9.
  - Seven are guards that were true before and must stay true: a form from another website is refused (Astro refuses it before it even looks for the page), nothing is saved from a form sent to a friend's address, headers and codes stay off the answers, a gift that really is gone still says so. Each one got its own break later, to prove it can fail.
  - Two passed for the wrong reason: "the clear page shows no gift's name" and "the delete page is the same whichever gift is claimed". Both passed because the page did not exist, and a "page not found" has no gift names. They now first check that it is the real page (status 200 and its heading). Lesson, again: a test about something being absent needs a check that the thing it is absent from is there.
  - The 47 failed for the right reasons: 404 where a page should be, no redirect, and, for the "list went first" ones, "This gift is no longer on the list." where the list should have been named.
- **Step.** Decisions on clearing:
  - The manage page shows a link, "Clear all claims", when something is claimed. When nothing is claimed it shows a real button with the same words that is turned off (`disabled`), and says why. A link cannot be turned off, so the off state is a button, and the on state is a link to the warning page, like Remove in ticket 7. That one paragraph is the only difference between a list with a claim and a list without; the number of claims already tells the owner as much.
  - The warning page says how many gifts are claimed ("2 of 3 gifts claimed"), that clearing makes every gift available and wipes genuine claims too, that cancel links stop working, and that it cannot be undone. It has no gift's name and the same page whichever gift is claimed (tested by claiming each of three gifts in turn and comparing whole pages).
  - One DELETE statement does it: `DELETE FROM claims WHERE gift_id IN (the gifts of the list with this private code) RETURNING id`. Only the number of rows comes back. Another list's claims cannot be reached by it.
  - Afterwards the owner goes to the manage page with `?done=cleared`. A second press finds nothing to clear, and that is not an error: it goes to the same page with `?done=nothingtoclear`, which says nothing was claimed and that the first press worked. The owner may know the number, so two words are fine. Neither word, and nothing else in the answer, says which gifts were claimed.
  - Opening the warning page when nothing is claimed gives a plain "There is nothing to clear" with no button, which is what Back or a stale tab will show.
  - Clearing works after the event date has passed, because the owner can always manage the list (rule 6).
- **Step.** Decisions on deleting:
  - A page that asks first (a link from the manage page, one form, one button, a link to keep the list), then one statement: `DELETE FROM lists WHERE private_code = ? RETURNING id`. The database does the rest: the list's gifts go with it (migration 0003) and every gift's claim goes with the gift (migration 0004). That is why "a claim arrives during a delete" can never leave an orphan row: the claim's gift number must point at a gift, so the claim is either saved before and deleted with the list, or finds nothing after. Checked by pressing delete and claim at the same moment, several times over, and by deleting with a claim, a clear and a second claim all in flight.
  - The confirmation page is the same page for every list whatever is claimed, so it does not even carry the number.
  - The answer is a 303 to `/?done=deleted`. The create page turns that one fixed word into "List deleted" and shows nothing for any other word or for text put in the address. A test checks that nothing of the list (its codes, the owner's name, the event) is in any header or address of the answer.
  - A second press is a 404 with "This list no longer exists." and a line saying the first press worked. That line is only on a POST, so someone who simply mistyped an address is not told they deleted something.
- **Step.** Rule 8, every old link, checked in one list of twelve: the private link, the share link, the confirmation page of a claimed gift and of an unclaimed one, the cancel link, the page after cancelling, edit, remove, details, clear, delete, and the private link with a message. Each is opened (GET and HEAD) and, where it has a button, pressed. All are 404. The cancel link says "This claim no longer exists." and the rest say "This list no longer exists.". None shows the owner's name, the event or a gift. None says "gift". `ListGone` got a slot so a page can say one more thing under its message.
- **Step.** The leftovers from the reviews: when the list goes at the same moment as another action, the page said the gift was gone, or that the list was full, or that nothing was saved. Now the statement that found nothing is followed by one more look at the list, and only then. A save or remove that works costs no extra query. This is in the edit page (save, and a refused save, and opening it), the remove page (press, and opening it), `addGift` on the manage page, and `claimGift`, which now answers "listGone" besides "gone". A gift that really is gone and a list that really is full still say so (a test for each).
- **Step.** How to test "at the same moment" without luck. Racing two requests only sometimes lands in the gap between the app's first look at the list and its statement. The tests make it land every time: they wrap the database's `prepare` for one test, and when the app is about to run the statement they name, they delete the list first. It works because the tests and the app share one runtime (the same reason the clock can be set). With that, every one of these is a test that fails without the fix, not a test that fails once in a while. The racing tests are still there, for what they can show (no orphan rows, no 500).
- **Error.** Two old tests failed once the page was built, and they failed for a good reason. `test/edit.test.ts` and `test/claims.test.ts` compare the manage page with nothing claimed and with something claimed, and the manage page now differs there on purpose (button off, then a link). The first full run showed only the one in `claims.test.ts`, because the one in `edit.test.ts` I had already changed. I changed both to leave out that one paragraph, said why in a comment, and put the strict check in the new file: with one gift claimed the whole page is identical whichever gift, and with none it differs only in that paragraph. The changed test in `claims.test.ts` also checks that the paragraph is the off button before the claim and the link after it, so it cannot pass just because the paragraph went missing.
- **Confusing.** The test run went from 14 seconds to 29 and I thought my new tests were slow. They weren't: the new file runs in about 7 seconds with start-up, its slowest test is under half a second, and the next run took 16 seconds. The laptop was busy (load average above 7). Lesson: measure the file on its own before blaming the tests.
- **Confusing.** The new tests make a list by using the same helpers as the old ones, but they give the owner an unusual name and event ("Zainab", "naming ceremony"), so a page that shows any of them is easy to catch. With the default "Ada", a test that looks for the name on a page that should not have it could be fooled by another word that happens to contain it.
- **Step.** Two commits, each passing on its own: the "list gone, not gift" fixes with their tests, then clearing and deleting. Splitting needed the tests for the first part in a file of their own (`test/list-gone.test.ts`) and a few shared helpers.

### Breaking it on purpose

Six runs. Each run applied up to four breaks together, picked to hit different tests, then `npm test` (build and tests), then `git checkout`, checking the tree was clean. Counts are per run, because with several breaks at once the failures are told apart by the names of the tests, not by a count each. Seventeen breaks in all, every one noticed:

- Run 1, 11 tests failed. Clearing not scoped to the list, so it wiped other lists' claims: "clears only the claims of this list". A plain GET of the delete page deleting the list: "opening the pages changes nothing" and the delete page tests. The clear answer always saying `cleared`: the double press and the five-at-once tests. The address after deleting carrying the private code: "deletes the list … nothing of the list in the address".
- Run 2, 15 failed. The clear control a link even when nothing is claimed: "turns the clear button off when nothing is claimed" and the old test in `claims.test.ts`. The clear warning also listing the gifts' names: "shows no gift's name at all". The create page showing whatever `?done=` says: "shows nothing on the create page for any other address". The delete page without the private headers: "the private headers are on every answer the new pages give".
- Run 3, 7 failed. The remove page, the save, the claim and the add-a-gift path each not looking again for the list: one deterministic test each in `list-gone.test.ts` ("when a gift is removed" and "…the page that asks about removing a gift is opened", "when a gift is saved", "when a friend claims a gift", "when a gift is added"), and two of the tests that really race a delete against another press.
- Run 4, 14 failed. Forms from other websites accepted: the cross-site tests in every test file. Delete not scoped by the private code, so it deleted every list: "deletes only this list" and "does not read anything from the form". The clear page answering any kind of request: "answers any other kind of request with a 405".
- Run 5, 7 failed. The private-code lookup also accepting the share code: the "cannot be done with the share link" tests for clear and delete, and the old ones for the manage page.
- Run 6, 12 failed. The claim-to-gift cascade removed from migration 0004 (a shipped migration, changed only for this run and restored): removing a claimed gift and deleting a list both fail, and the tests for them, new and old, go red.

### Not checked

- Not tried in a real browser or on a real phone. The tests read the HTML the server sends. The off button is a plain `<button disabled>`, which a browser draws greyed out, but nobody has looked.
- Not tried on the live site: creating lists there was not allowed for this work, so the live site was only checked for pages that need no list (an unknown address in a clear link answers "This list no longer exists.").
- The "You're getting this. Cancel?" message beside a browser's own claims (rule 5) does not exist yet (no cookie is kept), so there is nothing there to disappear when claims are cleared. The tests cover the cancel link, not the cookie.
- Real simultaneous requests in the live Cloudflare runtime. The tests send them at the same moment in a local one, and the one-statement design is why it should hold there too, but a local run is not a live one.
- Whether a person understands the two warnings. They are written in plain words, but nobody who has never seen the app has read them.

## Ticket 7: the owner edits and removes gifts, and changes the list's details

- **Step.** The brief to the AI (paraphrased): build GitHub issue 7. The owner can change or remove any gift and change their first name, event or date. Editing a gift keeps its claim. The rule 7 warning, "Someone may already have bought this", sits beside every gift's Edit and Remove, claimed or not. A date that has already passed can stay while other details change, but a changed date must be valid like a new one. The owner's pages must never show which gifts are claimed, even by a different status, header, redirect or word, on any success or error path. Changes only by a form press that works without JavaScript; a guard against an accidental tap on Remove; honest answers when a gift or the list has gone. Plain HTML, no styling. Not in this ticket: clearing claims and deleting the list (8), closing after the event (9).
- **Step.** Wrote 74 tests first, as web requests, and ran them against the old app: 71 failed and 3 passed. I checked the 3. Two guard things that must stay true (the only form on the manage page adds a gift; friends get no Edit or Remove). The third, "the manage page looks the same whichever gift is claimed", passed for the wrong reason: the page had no Edit or Remove links yet, so it compared two pages that both lacked what it was about. It now also checks that the three warnings and the three Edit links are in the pages it compares. The 71 failed because the pages and links did not exist (`undefined` where a test looked for a link, and 404 where it posted a form), which is the right reason.
- **Decision: where things live.** Each job has its own page under the private link, instead of one page that guesses from the form what you meant:
  - `/manage/<private code>/gift/<number>` edits a gift (GET shows the form, POST saves it);
  - `/manage/<private code>/gift/<number>/remove` asks "Remove Blender?" (GET) and removes (POST);
  - `/manage/<private code>/details` changes the first name, event and date.
  Edit and Remove on the manage page are links, not buttons that change anything. A link only opens a page, so a tap that was not meant removes nothing. The page it opens has the real button, "Yes, remove Blender", and a "No, keep it" link. That guard needs no JavaScript.
- **Decision: the warning.** It is a paragraph in each gift's part of the manage page, the same words every time, directly before the two links. It is also on the edit page and the remove page, where the owner is about to act. The same constant (`EDIT_WARNING`) is used everywhere, so the words can't drift. Tests check that it is in the page's own text and that the page has no `confirm(` or pop-up.
- **Step.** Editing is one statement: `UPDATE gifts SET name = ?, ... WHERE id = ? AND list_id = (SELECT id FROM lists WHERE private_code = ?) RETURNING id`. The row keeps its number, so its place in the order and its claim (which points at the gift by number) are untouched. The statement never mentions the claims table, which is also why it can't treat a claimed gift differently. If it returns no row, the gift was not there: removed in another tab, or on another list. The same shape is used for removing (`DELETE ... RETURNING id`), where the database removes the gift's claim with it (migration 0004's `ON DELETE CASCADE`). A first idea, "look first, then change", was dropped for the same reason as in tickets 5 and 6: two presses at the same moment both see "it exists".
- **Decision: validation is shared, not copied.** The gift form became one component used by both "add a gift" and "edit a gift", and the list form one component used by "make a list" and "change your name, event or date". Both pages call the same `checkGiftValues` and `checkValues`. Tests send the same mistakes to both forms and demand identical messages, so they can't drift apart later.
- **Decision: a date that has passed.** `checkValues` takes a third argument, the date the list has now, read from the database by the server. A date equal to it is not checked against today; any other date is, in Nigerian time, with the message a new list gets. The form cannot say "this date is unchanged": a test posts a made-up `original_date` field and an old date and still gets a refusal. The date box has no `min` when the saved date has passed. A browser would otherwise refuse the unchanged date before sending anything, so the rule would work on the server and fail on the owner's screen.
- **Decision: the surprise (rule 2).** `OwnerGift` gets an `id` (the Edit and Remove addresses need it) and still has no `claimed`. None of the new pages reads the claims table. One test sends the same fourteen requests (edit page, HEAD, remove page, refused edit, saved edit, saved again, a DELETE, removal, a second removal, and the pages after removal) for a list where nothing is claimed, one where this gift is claimed and one where another gift is, and demands the same status, headers (except the date and length) and page in all three. Codes and gift numbers are replaced by words first, because they differ between lists. The length header is left out because it follows how many digits a gift number has (9 against 10); the page itself is compared whole.
- **Decision: when the gift has gone (a race).** A gift removed in another tab, a number that was never on this list, and another list's gift all get the same answer: 404, "This gift is no longer on the list." (the spec's words from rule 1), with a link back. A second press of the Remove button gets the same page with one more calm line: "If you just removed it, that worked, even if you pressed the button twice." If the owner presses Save on a gift that has just gone, nothing is saved, and the page keeps what was typed in a form that adds it as a new gift, through the normal add path. A list that has gone gets "This list no longer exists." The tests make the list vanish between opening the page and pressing the button by deleting it from the database.
- **Step.** The Remove page turns its button off while the form is sent, with the same few lines as the claim and cancel pages. Without JavaScript a double press gets the 404 above.
- **Step.** Every new page sends the privacy headers first, then answers. Only GET, HEAD and POST are allowed on the owner's pages; anything else is a 405 with `Allow`, before anything is read. The manage page itself used to answer a PUT as if it were a view; it now has the same 405.
- **Decision: no "saved" message.** After a save or a removal the owner is sent back to the manage page, where the change shows. The spec says confirmations appear inside the screens, so a message there is a later improvement. Adding one would put something in the redirect (a query or a cookie), and the redirect must be identical whatever the claim state. (Changed after the review, see "Review of ticket 7": that reason was wrong.)
- **Error (my test).** One test of mine sent a date that I thought was in the past (10 June 2031) while the test clock said 1 May 2031. It was a perfectly good future date and was accepted. I meant 1 April.
- **Error (an old test).** The existing rule 2 test that compares the manage pages of two different lists failed once the manage page had Edit and Remove links. Gift numbers are in the links now, and they differ from list to list. The test now replaces gift numbers with a word first, like it already did for the two codes. It still compares the whole page.
- **Confusing.** A page title and a heading both show a gift's name, and the tests read links by their words ("Edit Blender") instead of by address, as a person finds them. A gift named with an apostrophe arrives as `&#39;` in the HTML, so the test helper decodes it before comparing.
- **Confusing.** The gift number is in every Edit and Remove address. It does not say anything about claims. The private code in front of it is what lets the owner act, and the statement that does the change looks the gift up through that code, so a number alone does nothing.

### Breaking it on purpose

One break at a time, a build, the whole suite (`npm test`'s steps), and the number of different tests that went red. Every file was restored with `git checkout`. 41 breaks that changed behaviour; two of them first went **unnoticed** and are explained below.

- a gift of another list can be opened (1), removed (1), or saved (**0 the first time**, 1 after the fix below)
- editing deletes the gift's claim first (4); the gift's claim is not removed with the gift, as a database rule (5)
- the warning missing from every gift (4); only beside gifts with an odd number (4); different words (6); a pop-up instead of page text (5)
- a Remove button on the manage page itself, with no guard (67); opening the Remove page removes the gift (6)
- the surprise: the Remove page says something extra for a claimed gift (1); the edit page adds a header for a claimed gift (1); saving a claimed gift redirects to a slightly different address (1); removing a claimed gift answers 302 instead of 303 (2); the owner's gift type gets a `claimed` field and the page uses it (3)
- the edit form checks only the name (5); a refused edit forgets what was typed (2) and so does a refused details form (2); a refusal on the details page still saves (7)
- a removed gift's edit page answers 200 (8); the page for a gone gift says "This list no longer exists" as well (**0 the first time**, 1 after)
- the gone-gift form that keeps typed values removed (1); leading zeros accepted in a gift number (3)
- the saved date no longer allowed to stay (4); any date accepted on a change (4); the form allowed to say which date is unchanged (1); the UTC day instead of the Nigerian day (1); the date box keeping `min` for a passed date (1); the details update applied to every list (1)
- the privacy headers missing from the edit redirect (3), or from the whole Remove page (6)
- a DELETE removes a gift (2); no 405 on the manage page (1); the cross-site check off (10)
- Remove done as "look, then delete" (1, and the same in 3 more runs, because it is a race test)
- the double-tap script gone (1); the calm line after a second press gone (1)
- the share code opening the manage pages (5); a save redirecting to the share page (1); editing blocked when the list is full (1)

The two that were not noticed first:
- **Error.** Editing a gift on another list was refused by the page's look-up before the save was ever tried, so removing the same check from the save statement changed nothing anyone could see. The check is still right to have, but a check nobody's test can reach is a check that can be deleted one day without a sound. Fix: the save no longer depends on the look-up. A valid form goes straight to the one statement, and the look-up is only used to tell a refusal (400) from a gift that is gone (404). Now removing the check from the statement turns a test red.
- **Error.** A mix-up of two pages ("gift gone" shown together with "list gone") passed, because the test only looked for the right words and never for the wrong ones. It now checks that the other message is absent.
- A third try, a break that tried to turn foreign keys off inside the remove statement, changed nothing at all (the database ignores it), so it proves nothing and is not counted.

### Not checked

- **Not tried in a real browser or on a real phone.** The tests read the HTML the server sends. Not seen with my own eyes: the Remove page's button turning off while sending, the Back button after removing (the page is `no-store`, so the browser asks again and shows "This gift is no longer on the list."), the date box with no `min` for a date that has passed, and the numeric keypad on the price box in the edit form.
- **Not on the live site.** I did not make a list there. The deploy was checked by its build results, not by using the new pages.
- A form sent from another website gets Astro's own plain 403, made before our page runs, so it has no privacy headers. It shows no address and no code, and a test checks that nothing changes.
- The race tests (edit against removal, claim against removal, five presses of Remove) make the bad moment likely, not certain. Their checks do not depend on who wins: each says what must be true whichever came first. The "look first, then delete" break was caught in four runs out of four.
- Nothing yet closes a list after the event date (ticket 9), so the owner changes a passed date, and edits gifts, with nothing to reopen.
- Removing a claimed gift lowers the claimed count on the manage page, so the owner can learn that it was claimed (a known limit in the spec). Everything else the owner sees is identical.

## Ticket 6: a friend cancels a claim with the cancel link

- **Step.** The brief to the AI (paraphrased): build GitHub issue 6. The page a friend lands on after claiming (`/claim/<code>`) becomes the cancel page: the gift, the full cancel link in a read-only box, a reminder to save it and keep it secret, and a button that cancels. Opening the link never changes anything. After cancelling, a plain page says it worked. A used, unknown or malformed link says "This claim no longer exists." Tests first, as web requests. Not in this ticket: the browser cookie (ticket 14), closing after the event (9), editing gifts (7), clearing all claims (8). No new migration.
- **Step.** Wrote most of the tests before any app code. First run: 26 failed and 5 passed. I looked at each of the 5. Three were fine, because they check things the app already did (the way back to the list, nothing changing on GET, and a cross-site form being refused, which is Astro's job). Two passed for the wrong reason, and I fixed them before going on: "an old confirmation form claims the gift again" passed because the claim had never been cancelled, so the same form was just a repeat; and the result page's title test passed because the page was a 404 with a plain title. Both now check their set-up first (the claim is really gone; the page is a 200).
- **Step.** Cancelling is one statement: `DELETE FROM claims WHERE cancel_code = ? RETURNING gift_id`. If it returned a row, this press cancelled the claim. If it returned nothing, there was no such claim. There is no "look first, then delete", because two presses at the same moment would both see "it exists". `RETURNING` hands back the gift number of the row that was deleted, which is how the next page knows which gift to talk about. Only the claim with that exact code goes. Another friend's claim on the same gift later has a different code, so an old cancel link can never remove it.
- **Step.** After cancelling the app sends a **303** to `/share/<share code>/claim/<gift number>/cancelled`, a plain GET. That address has no cancel code in it, and the page has no form and no button, so nothing on it can claim or cancel anything, whoever opens it.
- **Confusing / decision.** What should that page say? The cancel code is gone after the DELETE, so the page cannot know "your claim was cancelled". Anyone can type the address of that page for any gift, and a friend whose claim was cancelled might see the gift claimed again by someone else a moment later. So the page says only what is true about the gift **right now**, read from the database each time: "Blender is available." or "Blender is claimed." plus a short, honest sentence: "If you just pressed Cancel, that worked." The word "cancelled" is never used as a fact on any of these pages, and a test checks that. The page is `no-store`, because its answer changes the moment someone claims the gift.
- **Decision.** A second press (a double tap). Two layers, both simple. (1) The same few lines of JavaScript as the claim confirmation page turn the button off as the form is sent, so one press is sent. (2) Without JavaScript, a second press gets the usual **404** "This claim no longer exists.", with one calm extra line under it: "If you just cancelled, that worked, even if you pressed the button twice. If you didn't, check that you copied the whole link." I considered answering the second press with the success redirect, but after the DELETE the code is gone, so the app could not tell a double tap from a made-up link, and a made-up link must say "no longer exists" (rule 8). **Known weakness:** that 404 page has no "Back to the list" link, because with the claim gone the app no longer knows which list it was on.
- **Decision.** The old confirmation form. The claim confirmation page (ticket 5) holds the code that becomes the cancel code. If that form is sent again after a cancel (Back, then the button), the same code claims the gift again **if it is still free**. I allowed this on purpose: the friend pressed a button that says "Yes, claim", so claiming again is what they asked for. If another friend got the gift first, the old form gets the usual 409 "Someone just claimed this", and the other friend's claim is untouched. Both are tested.
- **Step.** Same privacy headers on every answer the cancel page gives: 200, HEAD, 303, 404 on GET and on POST, and 405, and on the result page. **Not covered:** Astro's own **403** for a form from another website. It is made by Astro before our page runs, it is a single plain sentence, and it shows no address and no code, so I left it. A test checks the 403 happens and nothing is cancelled.
- **Step.** Titles. The cancel page's title is "Your claim", the result page's is "Gift available" or "Gift claimed", and neither the title nor anything else in the `<head>` names the gift or the owner. There is no preview description at all. A test checks both result titles, because my first version of that test only looked at one of them (see below).
- **Step.** Other methods (PUT, DELETE, PATCH, OPTIONS) on the cancel page get **405** with `Allow: GET, HEAD, POST`. The old ticket 5 test that said a POST there gets a 405 was removed, because POST is now the cancel button.
- **Step.** Which tests run at the same moment: two presses of one claim's button (one cancels and one gets the 404); five at once (exactly one); five different claims cancelled together (all of them, and the other list's claim stays); and a cancel against another friend's claim of the same gift. That last one runs ten times, in both directions (the claim sent first, or the cancel sent first, with 0 to 20 ms between), and asserts both results really happened ("the second friend was too early and got 409", "the second friend won the gift") so the test cannot quietly stop covering one. Either way the database ends with 0 or 1 claims, the right code, and the first friend's old link cannot remove the second friend's claim.
- **Error.** Mistakes of mine in the tests, none in the app: a helper `anchorsTo` that I never wrote; a test loop that made a new list each round, so the winning claim of round 0 was still in the table in round 1; and a "both orders" assertion (later removed; see below) that failed, because with the cancel sent second it still arrives first in this runtime (a `DELETE` has less to do first than a claim). Starting one request a few milliseconds later fixed it. Also `tsc` caught a string where a fixed word was needed.
- **Confusing.** My first "deliberate break" of the manage page was a mistake of mine: I put the cancel codes in an HTML comment, and Astro does not run code inside a comment, so nothing leaked and the tests (rightly) stayed green. The break needs a real element, like `<p hidden>`.

### Breaking it on purpose

One break at a time, `npm test`, and the number of different tests that went red. 26 breaks, all caught after one fix, and every file was restored:

- opening the link cancels, as a GET (9); the DELETE done as "look first, then delete" (2); the DELETE removing every claim on the list (3); nothing being deleted (16); a gift number cancelling, by deleting with `gift_id` (18)
- the redirect carrying the cancel code (2); the 303 without privacy headers (1); the cancel page without them (7); the 405 without them (1); a dead link answering 200 on POST (9); DELETE also cancelling (1)
- the link box not read-only (1); the box holding only the code (1); the reminder to keep it secret removed (1); the double-tap script removed (1)
- the result page always saying "available again" (3); saying "cancelled" as a fact (2); a missing gift giving 200 (1); a form with the code on the result page (2)
- the cancel page's title naming the gift (1); the result page's title naming the gift when available (**0 the first time**, 1 after I fixed the test: it only looked at the claimed gift) and when claimed (1)
- the double-tap 404 without its calm line (1); Astro's cross-site check turned off (9)
- the manage page showing cancel codes (4); the share page showing them (3)

### Not checked

- No real browser this time. The double-tap script, the Back button after cancelling (the page is `no-store`, so the browser asks again and shows "This claim no longer exists."), and how the read-only box copies on a phone are unproven. The HTTP tests only check that the script's lines are in the page.
- Closing after the event date is ticket 9: until then a friend can cancel on any day.
- The cancel code is not kept in the browser yet (ticket 14), so the only way back is the saved link.
- Cross-site requests with a JSON content type are not refused by Astro, which assumes a browser would ask first (a "preflight") and be refused. Cancelling still needs the secret code, so nobody can aim it at a victim.

### A test that failed only sometimes

- **Error.** After all of this was finished and live, the full run failed once and then passed three times. The test sends a cancel and a claim for the same gift at almost the same moment. It is tempting to call a test like that unreliable and delete it. It was right: the claim was refused because the gift was taken, and by the time the app looked for the reason, the cancel had gone through and the gift was free. The friend saw "Something went wrong" about a gift they could have had. Fix: when that happens, the app tries the claim once more.
- **Step.** Added a stronger test (twenty of these meetings at once). The old test also insisted that both friends win in turn, which really was up to timing, so that part was removed. These race tests make the bad moment likely, not certain: with the retry taken out, the reviewer saw them pass on some runs.
- **Lesson.** A test that fails now and then is telling you something. Find out what before you touch it.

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

### Review of ticket 7

Gemini Neon reviewed Claude's work and found no blockers. Changed because of it:

- **A "saved" message after all.** My reason for leaving it out was wrong: the redirect has to be the same for claimed and unclaimed gifts, not silent about what the owner did. The redirect now ends in `?done=edited`, `?done=removed` or `?done=details`, and the manage page shows a fixed sentence for those three words and nothing for any other. The same-answers test still compares claimed with unclaimed.
- **A date that has passed.** The details page now says that it can stay as it is.
- **A refused edit of a gift that has gone** now shows what needs fixing, not only what was typed.
- **A page for unknown addresses** (`404.astro`), with the private headers, because a private link with a piece missing is still private.
- One "today" for the whole details request, and more tests: a cancel code on the owner's pages, HTML in a gift's name, the Remove script's names. A test helper decoded text boxes twice; it now does it once.
- Left for ticket 8: when the whole list goes at the same moment as a save, the page says the gift has gone, not the list.
- Left for ticket 10: private pages have the gift's name in their title.
