# Task breakdown

Shared contract everyone codes against is `packages/shared/types.ts`
(`Finding`, `ScanReport`). Agree on that first, then work in parallel.

---

## P1 — Web app (Jake) — `apps/web`

**Goal:** a founder can paste a URL, see a scary free teaser in ~15s, and pay
to unlock the full report.

- [ ] Landing page: URL input + "Scan my site" CTA
- [ ] Calls `apps/scanner`'s `runScan(url)` (either in-process or via a
      `/api/scan` route that shells out to it) and polls/streams progress
- [ ] Results page:
  - Free: finding **count** + **categories** only, details blurred
  - Paid: full severity-ranked list + copy-paste fix prompt per finding
- [ ] Stripe Checkout: $29 one-time unlock for a given scan; $19/mo for
      re-scan-on-deploy subscription
- [ ] Supabase: store `scans`, `users`, `subscriptions`; webhook from Stripe
      flips `scans.unlocked = true`
- [ ] Account page: scan history, manage subscription
- [ ] Re-scan trigger (manual button now; "on every deploy" via webhook is a
      fast-follow, not required for v1)

**Depends on:** `ScanReport` shape from Jaden (stub it early with mock JSON
so you're never blocked — see `packages/shared/mock-report.json`).

---

## P2 — Scanner engine (Jaden) — `apps/scanner`

**Goal:** given a URL, return a severity-ranked `ScanReport` JSON. This is
the core value — most time goes here.

- [ ] Fetch the page + any same-origin JS bundles it loads
- [ ] Secret-pattern grep across bundles: `sk_live_`, `sk_test_`,
      `service_role`, `OPENAI_API_KEY`, AWS `AKIA...`, generic high-entropy
      strings near a var named `key`/`secret`/`token`
- [ ] Supabase anon-key check: if a Supabase URL + anon key are both exposed
      client-side, attempt a read-only `select().limit(1)` against a couple
      of common table names — confirm over-permissive RLS **without**
      dumping rows (grab row *count*, not contents, for the report)
- [ ] Route/header checks: hit obvious API routes (`/api/*` found in the
      bundle) unauthenticated and flag ones that return 200 with data
- [ ] Missing rate-limit check on `/login` or `/api/auth/*`-shaped routes
      (a handful of requests, back off, don't hammer)
- [ ] Severity scoring (critical/high/medium/low) + a canned fix-prompt
      string per finding type (e.g. "move this key server-side and proxy
      the call through an API route; rotate the key now")
- [ ] CLI entry (`npx scanner <url>`) that prints the JSON — lets Jake and
      Noah integrate without waiting on a live API
- [ ] Respect `robots.txt` / a simple per-domain rate limit inside the
      scanner itself

**Ships to:** both Jake (web results page) and Noah (funnel) import this as
a package — keep the public API to one function: `runScan(url): Promise<ScanReport>`.

---

## P3 — Funnel (Noah) — `apps/funnel`

**Goal:** turn the scanner into its own distribution — this is what makes it
a product instead of a tool nobody finds.

- [ ] Scraper: pull today's Product Hunt + Indie Hackers launches (their
      public listing pages / public API — no auth, no scraping behind a
      login)
- [ ] For each launch's URL, call `runScan(url)` from `apps/scanner`
- [ ] Generate the "we found N issues" email from the free-tier summary
      (count + categories only — never leak the actual secret in the email)
- [ ] Find a contact address for the founder (their site's contact page /
      public profile — nothing scraped from a login-walled source)
- [ ] Queue + send via Resend (or similar), capped rate per hour so this
      never looks like spam/abuse
- [ ] Track opens/clicks → link back to `apps/web` results page for that
      scan (pre-generated, so clicking the email shows the same report
      instantly)
- [ ] Simple dedupe so we don't re-email the same founder on every run

**Depends on:** `runScan` from Jaden, and a `apps/web` URL format for
"view this pre-generated scan" from Jake.

---

## Cross-cutting

- [ ] Agree on `packages/shared/types.ts` in the first 15 minutes — this
      unblocks all three of you to work in parallel
- [ ] One shared `.env.example` listing every key needed (Supabase, Stripe,
      Resend) so nobody blocks on secrets
- [ ] Each app gets its own README with run instructions

## Suggested order

1. Everyone: agree on `ScanReport`/`Finding` shape (shared/types.ts) — 15 min
2. Parallel: P1 builds UI against mock JSON, P2 builds real checks, P3
   builds the scraper + email template against mock JSON
3. Integration: swap mocks for the real `runScan` import
4. Funnel goes live last — it's the one that needs the other two working
