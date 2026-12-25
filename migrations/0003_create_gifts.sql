-- One row per gift. This only adds a table, so the code that is live now keeps working while
-- this change goes onto the live database just before the new code.
--
-- - AUTOINCREMENT means a number is never used twice, even after a gift is removed. Gifts are shown
--   in the order of this number, which is the order they were added. Claims (a later change) will
--   point at a gift by this number, so it must never come to mean a different gift.
-- - ON DELETE CASCADE: deleting a list (a later change) deletes its gifts with it.
-- - Whether a gift is claimed is NOT kept here. Claims get their own table later, so a query for
--   the manage page cannot pick them up by accident (rule 2).
-- - The CHECKs repeat the price and link rules (9 and 10) as a last line of defence. The app
--   checks them first and tells the owner what is wrong.
-- - Details the owner leaves empty are stored as NULL, not as empty text.
CREATE TABLE gifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  list_id INTEGER NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  price INTEGER CHECK (price IS NULL OR price BETWEEN 1 AND 100000000), -- whole naira
  shop_link TEXT CHECK (shop_link IS NULL OR shop_link LIKE 'http://%' OR shop_link LIKE 'https://%'),
  note TEXT
);

-- Finds the gifts of one list quickly. They come back in id order, because an index also
-- holds each row's id.
CREATE INDEX gifts_by_list ON gifts (list_id);
