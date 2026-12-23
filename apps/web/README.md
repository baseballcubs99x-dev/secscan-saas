# @secscan/web — P1 (Jake)

Front end: URL input → scan → blurred free teaser → Stripe unlock → full
report + account/re-scan.

## Build against the mock first

Import `packages/shared/mock-report.json` for the results page UI so
you're never blocked waiting on the real scanner. Swap in
`runScan()` from `@secscan/scanner` once Jaden's checks are live — same
shape either way.

## Pages to build (see TASKS.md for full detail)

- [ ] `app/page.tsx` — landing + URL input
- [ ] `app/scan/[id]/page.tsx` — results page (teaser vs. unlocked view)
- [ ] `app/api/scan/route.ts` — kicks off `runScan`, stores a `ScanReport`
      row in Supabase, returns an id
- [ ] `app/api/checkout/route.ts` — Stripe Checkout session for the $29
      unlock / $19 mo subscription
- [ ] `app/api/webhooks/stripe/route.ts` — flips `unlocked = true` on
      payment success
- [ ] `app/account/page.tsx` — scan history + subscription management

## Run it

```bash
npm run dev --workspace=apps/web
```
