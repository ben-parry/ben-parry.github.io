# Prayer app server

A Cloudflare Worker with a D1 database and an R2 bucket. Folders that start
with an underscore are not published by GitHub Pages, so this code is kept
here but not served.

- `src/index.js`: sign-in by email code, profile, picture upload, sync, ESV
- `migrations/`: the D1 database tables
- `wrangler.toml`: Worker settings (no secrets)

Secrets, set with `npx wrangler secret put NAME`: `ESV_KEY`, and `MAIL_KEY` if
Resend sends the sign-in emails.
