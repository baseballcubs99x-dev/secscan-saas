# Task breakdown

Shared contract everyone codes against is `packages/shared/types.ts`
(`Finding`, `ScanReport`). Agree on that first, then work in parallel.

**Status note (2026-12-23):** this list was written before anything was
built. Most of P1 and P2 are now done; checkboxes below reflect what's
actually merged to `main`, not the original plan. Items still open as pull
requests are marked **(PR #N, open)** rather than checked.

---

## P1 — Web app (Jake) — `apps/web`

**Goal:** a founder can paste a URL, see a scary free teaser in ~15s, and pay
to unlock the full report.

- [x] Landing page: URL input + "Scan my site" CTA
- [x] Calls `apps/scanner`'s `runScan(url)` via `/api/scan`
- [x] Results page:
  - Free: finding **count** + **categories** only, details blurred
  - Paid: full severity-ranked list + copy-paste fix prompt per finding
  - Locked report no longer leaks real finding titles to the browser (PR #22)
- [x] Stripe Checkout: $29 one-time unlock for a given scan — real Checkout +
      webhook, replacing the old dev-mode stub (PR #20); fails closed (stays
      locked) if Stripe isn't configured in production (PR #15)
- [x] Stripe Checkout: $19/mo re-scan subscription — subscribe button on the
      account page, webhook tracks status in `public.subscriptions`, billing
      portal route to manage/cancel (PR #32)
- [x] Supabase: `scans`, `subscriptions` tables; RLS locked down so the
      service role (server-only) is the only way to read/write `scans`
      (PR #2, #24/#27); webhook flips `scans.unlocked = true`
- [x] Account page: scan history, manage subscription
- [x] Manual "Re-scan now" button, scoped to the signed-in owner of a scan
      with an active subscription (PR #32)
- [ ] Automatic re-scan on every deploy — still the fast-follow it always
      was, not required for v1, not started
- [ ] **Ownership verification is not wired into the web app yet.** The
      scanner can prove a caller controls a site (PR #9), but the paid scan
      flow in `apps/web` doesn't call it, and the paid report isn't gated on
      it — **(PR #18, open)** wires it in, **(PR #28, open)** gates the
      report on ownership instead of payment alone. Until one of these
      merges, anyone who pays can unlock a report for a URL they don't own.
- [ ] Per-visitor rate limiting on `/api/scan` — **(PR #23, open)**. Today
      only the scanner's own per-domain outbound limit exists; nothing stops
      one visitor from queuing many scans.
- [ ] Accessible labels, hover/focus states, shared theme module —
      **(PR #21, open)**
- [ ] Embeddable SVG security-score badge — **(PR #25, open)**

**Depends on:** `ScanReport` shape from Jaden (stub it early with mock JSON
so you're never blocked — see `packages/shared/mock-report.json`).

---

## P2 — Scanner engine (Jaden) — `apps/scanner`

**Goal:** given a URL, return a severity-ranked `ScanReport` JSON. This is
the core value — most time goes here.

- [x] Fetch the page + any same-origin JS bundles it loads
- [x] Secret-pattern grep across bundles: `sk_live_`, `sk_test_`,
      `service_role`, `OPENAI_API_KEY`, AWS `AKIA...`, generic high-entropy
      strings near a var named `key`/`secret`/`token`
- [x] Supabase anon-key check: if a Supabase URL + anon key are both exposed
      client-side, attempt a read-only `select().limit(1)` against a couple
      of common table names — confirms over-permissive RLS without dumping
      rows
- [x] Route/header checks: hits obvious API routes found in the bundle
      unauthenticated and flags ones that return 200 with data
- [x] Missing rate-limit check on `/login` / `/api/auth/*`-shaped routes
- [x] Severity scoring (critical/high/medium/low) + a canned fix-prompt
      string per finding type
- [x] CLI entry (`npx secscan <url>` via `apps/scanner`'s `dev` script)
- [x] Respects a per-domain rate limit inside the scanner itself
      (`SCANNER_MAX_REQUESTS_PER_DOMAIN_PER_MIN`)
- [x] Scans key pages of a site, not just the single URL pasted in (PR #8)
- [x] **Ownership verification** — proves a caller controls a site before
      an active/paid scan runs (PR #9). Lives in `apps/scanner/src/ownership.ts`.
      Signed by `SCANNER_OWNERSHIP_SECRET`. Not yet called from `apps/web`'s
      paid flow — see the P1 open items above.

**Ships to:** both Jake (web results page) and Noah (funnel) import this as
a package — the public API is `runScan(url): Promise<ScanReport>`.

---

## P3 — Funnel (Noah) — `apps/funnel`

**Goal:** turn the scanner into its own distribution — this is what makes it
a product instead of a tool nobody finds.

- [x] Scraper: pulls today's Product Hunt launches via their public API
      (`apps/funnel/src/sources/productHunt.ts`). Indie Hackers was never
      built — Product Hunt was the only source shipped.
- [x] For each launch's URL, calls `runScan(url)` from `apps/scanner`
- [x] Generates the "we found N issues" email from the free-tier summary
      (count + categories only — never leaks the actual secret)
- [x] Contact finder for the founder's own site (contact page / public
      profile, no login-walled scraping); made safe for real sites (PR #11)
- [x] Opt-out command (PR #10)
- [x] Opt-in list: funnel can also check founders who explicitly asked for
      it, not just today's launches (PR #14, `founderList.ts`)
- [x] Simple dedupe so the same founder isn't re-emailed every run
      (`pipeline.ts`)
- [x] Queue + send via Resend, capped per hour (`FUNNEL_MAX_EMAILS_PER_HOUR`)
- [x] Links back to `apps/web`'s results page via a pre-generated scan
      (`POST /api/internal/import-scan`, shared `FUNNEL_INTERNAL_SECRET`)
- [ ] Open/click tracking — not built; "track opens/clicks" in the original
      plan hasn't been picked up

**Depends on:** `runScan` from Jaden, and a `apps/web` URL format for
"view this pre-generated scan" from Jake. Both are in place.

---

## Cross-cutting

- [x] Agreed on `packages/shared/types.ts` (`Finding`, `ScanReport`) up front
- [x] One shared `.env.example` listing every key needed (Supabase, Stripe,
      Resend, Product Hunt, the funnel/web shared secret, the scanner's
      ownership secret)
- [x] Each app has its own README with run instructions
      (`apps/web/README.md`, `apps/scanner/README.md`, `apps/funnel/README.md`)
- [x] Code review required before merging to `main` (PR #13; see CLAUDE.md)
- [ ] CI: build + test all three workspaces on every PR — **(PR #30, open)**.
      Tests currently only run when someone runs them by hand
      (`npm test --workspaces`).

## Where things actually stand

The original "suggested order" (agree on the contract → build in parallel →
integrate → funnel goes live last) is done — the funnel, scanner and web app
are all live and wired together on `main`. What's left is mostly hardening
the paid flow rather than new product surface:

1. Land ownership gating on the paid report (PR #18, #28) — right now
   payment alone unlocks a report, with no check that the payer owns the
   scanned site.
2. Land per-visitor rate limiting on `/api/scan` (PR #23).
3. Land CI (PR #30) so the above land with tests enforced automatically
   instead of by hand.
4. Polish items (accessible theme module PR #21, embeddable badge PR #25)
   can land whenever; they don't block anything else.
