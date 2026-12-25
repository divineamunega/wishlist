-- One row per claimed gift. This only adds a table, so the code that is live now keeps working
-- while this change goes onto the live database just before the new code.
--
-- - gift_id UNIQUE is what makes "one claim per gift" (rule 1) true. Whatever the app code does,
--   the database refuses a second claim on the same gift. When two friends press the button at
--   the same moment, the database picks the winner, not the app.
-- - ON DELETE CASCADE: removing a gift (a later change) or deleting a list takes the claim with it.
--   Gift numbers are never used twice (see 0003), so a claim can never end up on a different gift.
-- - cancel_code is the secret that cancels this claim (rules 4 and 5): 128 random bits, made by the
--   app. UNIQUE means no two claims share one, and it gives the code an index so a claim is found
--   fast by its code. It must never be shown to anyone but the friend who claimed.
-- - Whether a gift is claimed is kept here and not as a column on gifts, so the query that feeds
--   the manage page cannot pick it up by accident (rule 2).
CREATE TABLE claims (
  id INTEGER PRIMARY KEY,
  gift_id INTEGER NOT NULL UNIQUE REFERENCES gifts (id) ON DELETE CASCADE,
  cancel_code TEXT NOT NULL UNIQUE
);
