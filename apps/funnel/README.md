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

- [ ] `src/sources/productHunt.ts` — pull today's launches (public API/page)
- [ ] `src/sources/indieHackers.ts` — same, for IH
- [ ] `src/contact.ts` — find a contact email from the launch's own site
- [ ] `src/email.ts` — render the "we found N issues" email from a
      `ScanReport` teaser
- [ ] `src/send.ts` — queue + send via Resend, rate-limited, deduped
- [ ] `src/index.ts` — glue: sources → `runScan` → email → send

## Run it

```bash
npm run dev --workspace=apps/funnel
```
