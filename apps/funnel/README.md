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
      legal guarantee. Uses the scanner's web client, so it follows `robots.txt` and
      never reaches private networks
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

To check founders who **asked for it**, list them in a CSV file (in a
spreadsheet, "Download as CSV") with the columns `name`, `url` and `email`:

```csv
name,url,email
Their App,https://their-app.com,founder@their-app.com
```

```bash
npm run dev --workspace=apps/funnel -- --list apps/funnel/.data/founders.csv
```

It scans each site in passive mode and prints the results email each founder
would get, including the ones where nothing was found. Keep the file in
`apps/funnel/.data/`, which git ignores: this repo is public, and the file has
people's email addresses. Only add people who said yes.

To get working report links, set the same `FUNNEL_INTERNAL_SECRET` in
`apps/web/.env.local` and the root `.env`, start `apps/web`, then run:

```bash
npm run dev --workspace=apps/funnel -- --save-reports
```

This saves the sample reports wherever `apps/web` stores scans, so don't use it
against the live database. No email is sent.

```bash
npm test --workspace=apps/funnel
npm run build --workspace=apps/funnel   # type check only
```

## Record an opt-out

When someone asks not to be emailed again, by replying "unsubscribe" or with
their mail app's unsubscribe button (both land in the reply inbox):

```bash
npm run opt-out --workspace=apps/funnel -- someone@example.com another@example.com
```

Use the address we emailed, which can differ from the one they reply from. This
saves to `apps/funnel/.data/ledger.json`, and is safe to use during a run. If any
address is invalid, none are saved. It is a manual step: nothing reads the inbox
for you.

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
- [ ] `ledger`: `new Ledger(LEDGER_PATH)`, so nobody is emailed twice across
      runs and opt-outs count. It holds email addresses and is gitignored
- [ ] `send`: `resendSender(new Resend(key), from, replyTo)`, with
      `FUNNEL_SENDER_EMAIL` and `FUNNEL_REPLY_TO_EMAIL`. Someone has to read the
      reply inbox
- [ ] Set `FUNNEL_POSTAL_ADDRESS`, and [record every opt-out](#record-an-opt-out)
