# End-to-end tests: scan → pay → unlock → verify

What these cover, and the infra decisions behind them — read this before
changing the suite or wondering why it doesn't use real Stripe/your own
Supabase project.

## Why Playwright

A real browser, driving the app's own pages — not mocks of them — because
every bug this flow has actually had (a locked report's finding titles
reaching the browser twice, a payment-only unlock bypass, an ownership gate
that leaked before its fix) was a gap between "the code looks right" and
"what a browser actually receives." Unit tests (already good, see the repo's
existing `*.test.ts` files) cover functions in isolation; nothing before this
exercised the whole path a paying customer walks. Playwright was chosen over
Cypress/WebdriverIO for first-class Next.js support, built-in trace/video
capture on failure (useful in CI, where you can't just rerun it watching),
and because this team's other tooling has no existing preference either way.

## Why the scan target is a committed fixture file, not localhost

`apps/scanner`'s `runScan()` refuses to fetch loopback/private addresses —
see `apps/scanner/src/http.ts`'s `isPublicAddress` and its block lists. That
SSRF guard is correct and apps/scanner is read-only for this work, so a local
fixture server was never an option. Instead `e2e/fixtures/leaky-site.html` is
committed to this repo and scanned via its `raw.githubusercontent.com` URL,
pinned to the commit under test (`e2e/scanTarget.ts` uses `$GITHUB_SHA` in
CI, `git rev-parse HEAD` locally) — a real, public, stable URL with no
external service dependency and nothing in it that isn't already public in
this repo. The planted "secret" is a fabricated string shaped like an AWS
access key id, deliberately **not** AWS's well-known
`AKIAIOSFODNN7EXAMPLE` documentation placeholder — apps/scanner's own
`isPlaceholder()` filter ignores anything containing "example", which this
suite nearly tripped over (see the git history for this file if curious).

## Why there's no real Stripe Checkout

Clicking "Unlock" when `STRIPE_SECRET_KEY` is set makes apps/web call
`stripe.checkout.sessions.create()` against Stripe's real API — that needs a
real Stripe test-mode account and price IDs, which this environment doesn't
have, and creating a Stripe account isn't something to do without asking
first. Automating Stripe's own hosted checkout page in a browser would also
mean driving a third party's UI across a cross-domain redirect, which the
task that produced this suite flagged as likely impractical in CI; this
project already agrees — `app/api/checkout/route.ts`'s own comment describes
exactly this tradeoff for local dev.

So: these tests run the app with Stripe **unconfigured**, under `next dev`
(not `next build && next start` — Next hard-sets `NODE_ENV=production` for a
build, and `lib/env.ts`'s `isProductionEnv()` then refuses this path on
purpose). That takes the app's own existing, intentional, already-shipped
non-production fallback: `POST /api/checkout` unlocks the scan directly,
with no payment at all, exactly the path local dev already uses without
Stripe keys configured. It exercises the real `/api/checkout` route and the
real `unlockScan()` — only the Stripe-hosted-page half is skipped.

The real webhook-driven path (`POST /api/webhooks/stripe`, HMAC-signature
verification, `checkout.session.completed` → `unlockScan`) is **not**
duplicated here: it's already covered by
`app/api/webhooks/stripe/route.test.ts` using Stripe's own
`webhooks.generateTestHeaderString()` test helper (no network call). If this
team gets a real Stripe test account and price IDs wired into CI secrets,
the natural next step is a true hosted-checkout test with Stripe's test
cards — until then, duplicating the webhook route's own already-tested logic
at the browser layer wasn't worth the added flakiness for no new coverage.

## Why ownership proof is a test-only stub route, not a real DNS/file/tag

`apps/scanner/src/ownership.ts`'s `verifyOwnership` checks a tag, a file or a
DNS TXT record are actually published on the scanned host. The e2e fixture
lives on `raw.githubusercontent.com`, which this suite can publish *to* (by
committing the fixture file) but can't publish a *per-test-run, per-account*
proof to, since the proof value is an HMAC of the signed-in user's account id
— unknown until the test creates that account.

`app/api/test/verify-ownership/route.ts` stands in for it: gated behind
`E2E_TEST_MODE=1` **and** `NODE_ENV !== "production"` (404s otherwise —
neither is ever set this way outside this test run, and the second check is
defense-in-depth so one misconfigured env var alone can never open this
bypass in a real deployment). It calls the exact same
`recordOwnershipVerified()` that `lib/reportAccess.ts` calls once a real
`verifyOwnership` succeeds. Same boundary the project's own unit tests
already stub (`lib/reportAccess.test.ts`'s `deps.verifyOwnership`), just
reachable over HTTP so a real signed-in browser session can drive it.

## Why auth needs a real (local) Supabase, not a mock

`FullReport.tsx` only calls `/api/scan/:id/report` with a real Supabase
session's access token, and the server verifies it with
`supabase.auth.getUser(token)` — there's no seam to fake a signed-in user at
the HTTP boundary without either modifying that verification (risking
exactly the kind of auth bug this whole effort exists to catch) or running a
real Supabase instance. **CI runs a local Supabase** via the official
`supabase` CLI (`supabase start`, Docker-backed, applies
`supabase/migrations/*.sql` automatically) — real Postgres, real GoTrue
auth, real `scans` table RLS, no cloud project, no secrets to manage. Local
sign-up/sign-in through `/account`'s own form creates real accounts; this
project's local Supabase has email confirmation off, so sign-up returns a
session immediately.

This sandbox had no Docker available to run `supabase start` locally while
writing this suite, so scenarios 3–5 (anything needing a signed-in session)
are skipped — not failed — when `NEXT_PUBLIC_SUPABASE_URL` isn't set
(`hasSupabase` in `flow.spec.ts`). They run for real in CI, and will run
locally too for anyone with Docker: `supabase start`, export the three env
vars `supabase status -o env` prints, then `npm run test:e2e --workspace=apps/web`.

## What's tested, and what was found while writing it

1. Pasting a URL shows the free teaser (count, categories, highest
   severity) and never a finding's title — in the rendered page **and**
   every response body the page loaded, not just what's visually hidden.
2. Paying (dev-mode unlock) moves `unlocked` to true but still shows no
   finding content while signed out.
3. Signed in but not yet proven as the site's owner: still nothing.
4. Proving ownership (via the stub) reveals the real finding.
5. A second, never-verified account's access to the *same* report.

**Scenario 5 caught a real, reproducible secret-exposure bug**, not a
product judgment call: as originally written, `lib/reportAccess.ts`'s
ownership memory was a plain boolean on the *scan row*, not scoped to who
proved it. Once any one signed-in account proved ownership, the check
short-circuited (`if (record.ownershipVerified) return 200`) for *any*
other signed-in account that had the scan's id — a second account's raw
server HTML genuinely contained the first account's finding title, detail
and fixPrompt. Confirmed live in CI (not just from reading the code) before
any fix landed, by making the test assert on the loaded page's actual
network responses rather than checking too early.

PR #28 (`gate-report-ownership`) independently found and fixed the exact
same class of bug while this suite was being built — its `verified_by`
column and `recordOwnershipVerified(id, userId)` scope the "skip re-check"
fast path to the account that actually verified. Rather than carry two
diverging fixes, this branch merged PR #28's version in; scenario 5 now
passes against the real fix and stays in the suite as its regression test.
