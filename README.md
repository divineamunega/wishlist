<img src="assets/icon.svg" width="64" height="64" alt="">

# Wishlist

A web page where someone lists gifts they'd like, shares one link, and friends claim gifts so nobody buys the same one twice. It is the practice app for "Ship with AI", a short course for people who have never coded.

It is still being built. Right now you can make a list, open its two links, add gifts that friends can see on the share page, let a friend claim a gift and cancel it again with the secret cancel link they are given, while the owner only sees how many are claimed. The owner can edit or remove any gift (with a warning that someone may already have bought it) and change their name, the event or the date. The owner can also clear every claim at once, after a warning, or delete the whole list for good, after a confirmation. Try it at https://wishlist.divinne.workers.dev.

## Run it on your laptop

You need Node 24.

```
npm install
npm run db:local
npm run dev
```

Run the tests with `npm test`.

`docs/build-log.md` is an honest record of how it was built with AI, including what went wrong.

## Licence

MIT: you can use, change and share this code, as long as you keep the licence note. See `LICENSE`.
