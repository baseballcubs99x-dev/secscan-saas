# @secscan/funnel — P3 (Noah)

Distribution: finds today's public launches, scans them, emails the
founder a teaser of what was found, linking to the results page on
`apps/web`.

## Guardrail specific to this app

Only pull from **public** listing pages/APIs — no logging into Product
Hunt/Indie Hackers, no scraping anything behind auth. Rate-limit sends per
hour. Never put a real secret value in the email body — only counts and
categories (same as the free-tier teaser `apps/web` shows).

## Pieces to build (see TASKS.md)

- [x] `src/sources/productHunt.ts` — launches from the last 24 hours, via the
      public API (not connected yet, see "Going live")
- [ ] `src/sources/indieHackers.ts` — same, for IH
- [x] `src/contact.ts` — find a contact email from the launch's own site (not
      connected yet, see "Going live"). Skips a site if a page it reads asks not
      to get marketing email. That's a best-effort text check in English, not a
      legal guarantee
- [x] `src/email.ts` — render the "we found N issues" email from a
      `ScanReport` teaser
- [x] `src/send.ts` — send via Resend, rate-limited, deduped (not wired up yet)
- [x] `src/pipeline.ts` + `src/index.ts` — glue: launches → scan → email →
      send (dry run on sample data for now)

## Run it

```bash
npm run dev --workspace=apps/funnel
```

This is a **dry run**: sample launches, the shared mock report, and emails
printed to the terminal. It makes no network requests and can't send anything.

To really scan a site **you own** and see the email it would get:

```bash
npm run dev --workspace=apps/funnel -- --scan https://your-site.com
```

It uses the scanner's passive mode, which only reads public pages, their scripts
and `robots.txt`.

To get working report links, set the same `FUNNEL_INTERNAL_SECRET` in
`apps/web/.env.local` and the root `.env`, start `apps/web`, then run:

```bash
npm run dev --workspace=apps/funnel -- --save-reports
```

This saves the sample reports wherever `apps/web` stores scans, so don't use it
against the live database. No email is sent.

```bash
npm test --workspace=apps/funnel
```

## Going live

Everything to swap is in `src/index.ts`:

- [ ] Get Product Hunt's permission. Their
      [API docs](https://www.producthunt.com/v2/docs) don't allow commercial
      use without it: hello@producthunt.com. Then set `PRODUCT_HUNT_TOKEN`
- [ ] `launches`: the real sources
- [ ] `findContact`: `findContact` from `src/contact.ts`
- [ ] `scan`: `passiveScan` from `src/scan.ts`. Never use the scanner's active
      mode here, because these owners haven't opted in
- [ ] `reportLink`: always use `reportSaver` from `src/report.ts`, with the live
      `FUNNEL_WEB_BASE_URL`
- [ ] `ledger`: `new Ledger(".data/ledger.json")`, so nobody is emailed twice
      across runs. It holds email addresses and is gitignored
- [ ] `send`: `resendSender(new Resend(key), from)`
- [ ] Set `FUNNEL_POSTAL_ADDRESS`, and call `ledger.optOut(email)` for anyone
      who replies "unsubscribe"
