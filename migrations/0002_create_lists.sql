-- One row per wishlist. The two codes are the secret parts of the two links:
-- the share code goes in the link for friends, the private code in the owner's link.
-- They are made separately at random, so neither can be worked out from the other.
-- UNIQUE also gives each code an index, so finding a list by its code is fast.
CREATE TABLE lists (
  id INTEGER PRIMARY KEY,
  share_code TEXT NOT NULL UNIQUE,
  private_code TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  event TEXT NOT NULL,
  event_date TEXT NOT NULL -- written year-month-day, such as 2031-06-01
);
