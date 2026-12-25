// Stops `npm run deploy` anywhere except Cloudflare's build machine, where the
// tests have just passed. Cloudflare sets WORKERS_CI there.
if (!process.env.WORKERS_CI) {
  console.error("This app deploys itself. Push to main and Cloudflare will test it, then put it live.");
  process.exit(1);
}
