# SecScan — "we found your exposed keys" scanner

Self-serve security scanner for vibe-coded apps. A founder pastes their URL,
the scanner runs a handful of **publicly-reachable, non-destructive** checks,
shows a free teaser (counts + categories, details blurred), and charges to
unlock the full report + copy-paste fix prompts.

## Guardrails (read before writing any check)

- **Only scan what's publicly reachable.** No login, no credential stuffing,
  no exploiting a finding beyond confirming it exists (e.g. for an exposed
  Supabase anon key: confirm it can `SELECT` from a table, don't dump data).
- **Never store a secret you find.** Hash or truncate it in storage
  (`sk_live_AB12...****`). The report tells the founder it's exposed; it
  doesn't become a second place the key now lives.
- **Rate-limit outbound scans** against any single target domain so the tool
  itself never looks like an attack.
- Every scan target the funnel picks up must be a **public launch post**
  with a public URL — not something we had to guess or brute-force our way
  into. Today that's Product Hunt (`apps/funnel/src/sources/productHunt.ts`)
  plus an opt-in list of founders who asked to be checked
  (`founderList.ts`); Indie Hackers was never built as a source.

## Repo layout (3-way split)

```
apps/
  web/       → P1: Jake — Next.js front end (URL input, results page,
               paywall, Stripe checkout, account/re-scan). This is the
               product people pay for.
  scanner/   → P2: Jaden — the scanner engine. A library + CLI that takes
               a URL and returns a severity-ranked JSON report. web/ and
               funnel/ both import this.
  funnel/    → P3: Noah — distribution. Scrapes recent Product Hunt
               launches (plus an opt-in founder list), runs the scanner
               against each, generates the "we found 3 exposed keys"
               email, and queues it.
packages/
  shared/    → Types shared across all three apps (Finding, ScanReport).
```

See [TASKS.md](./TASKS.md) for the full breakdown, interfaces, and
milestones for each person.

## Stack

- Next.js 14 + Tailwind (apps/web)
- Node/TypeScript scanner library (apps/scanner), usable standalone or
  imported
- Supabase (auth + Postgres) for accounts, scans, re-scan subscriptions
- Stripe (one-time unlock + subscription)
- Resend (or similar) for the outreach email in apps/funnel

## Getting started

```bash
npm install
npm run dev --workspace=apps/web       # Jake — Next.js dev server
npm run dev --workspace=apps/scanner   # Jaden (CLI: scan a URL, e.g.
                                        #   npm run dev --workspace=apps/scanner -- https://example.com)
npm run dev --workspace=apps/funnel    # Noah — runs one pipeline pass
```

Each app has its own README with setup specifics:
[apps/web/README.md](./apps/web/README.md),
[apps/scanner/README.md](./apps/scanner/README.md),
[apps/funnel/README.md](./apps/funnel/README.md).

Copy `.env.example` to `.env` and fill in real values before running
`apps/web` or `apps/funnel` for real — both fail closed (locked report,
no send) without their keys, rather than quietly working in a broken way.
`apps/scanner`'s CLI needs no keys to scan a public site.

Run everything's tests with `npm test --workspaces` (`packages/shared` has
no tests of its own — it's just shared types).

## Production checklist

Not yet enforced by CI (see [TASKS.md](./TASKS.md) — PR #30 adds that), so
check this by hand before treating an environment as production:

**Environment variables that need real values, not test ones**
(`.env.example` has the full list with comments):
- `SUPABASE_SERVICE_ROLE_KEY` — the real secret/service_role key, not the
  anon/publishable key. Migration `0002_scans_server_only.sql` relies on
  this being right; with the wrong key in production, `scans` becomes
  unreadable (fails closed) rather than leaking data.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` — live Stripe keys, not test-mode
  ones. Without them in `production`, report unlock fails closed instead
  of unlocking for free (PR #15) — but that also means no real customer
  can pay until they're set.
- `STRIPE_PRICE_UNLOCK`, `STRIPE_PRICE_RESCAN` — the live-mode Price IDs
  for the $29 unlock and $19/mo re-scan, from the Stripe Dashboard's
  product catalog (not the test-mode IDs).
- `SCANNER_OWNERSHIP_SECRET` — generate with `openssl rand -hex 32`.
  Rotating it makes every customer prove ownership of their site again.
- `RESEND_API_KEY`, `FUNNEL_SENDER_EMAIL`, `FUNNEL_REPLY_TO_EMAIL`,
  `FUNNEL_POSTAL_ADDRESS` — a real, monitored reply-to inbox and a real
  postal address (CAN-SPAM requires the latter in every outreach email).
- `FUNNEL_INTERNAL_SECRET` — must be the *same* value in both `apps/web`
  and `apps/funnel`'s environments, or the funnel can't register a
  pre-scanned result with the web app.
- `FUNNEL_WEB_BASE_URL` — the real public URL of `apps/web`, not
  `http://localhost:3000`, so links in outreach email resolve.
- `PRODUCT_HUNT_TOKEN` — commercial use of their API needs Product Hunt's
  permission; get that before pointing the funnel at production traffic.

**Migrations to have run, in order** (`supabase/migrations/`): `0001_init`,
`0002_scans_server_only`, `0003_user_scans`, `0004_drop_user_scans_policy`.
By the time `0004` has run, no RLS policy lets the browser read `scans`
directly — the app reads it only through the server with the service-role
key. Per `CLAUDE.md`, once a migration has run in an environment, don't
edit it; add a new one instead.

**Known gaps, still open as pull requests, worth closing before relying on
this in production:**
- Paid report unlock doesn't yet check that the payer owns the scanned
  site — payment alone unlocks it (PR #18, #28 fix this).
- `/api/scan` has no per-visitor rate limit yet, only the scanner's
  internal per-domain limit (PR #23 fixes this).
- `public.subscriptions`'s service-role RLS policy is flagged as
  unreliable (PR #31).

**Manual setup, not automated by any script:**
- Run the Supabase migrations above against the production project.
- Create the two Stripe Products/Prices (unlock, re-scan) in live mode and
  put their IDs in `STRIPE_PRICE_UNLOCK` / `STRIPE_PRICE_RESCAN`.
- Point the Stripe webhook at `apps/web`'s deployed `/api/webhooks/stripe`
  and copy its signing secret into `STRIPE_WEBHOOK_SECRET`.
- Get Product Hunt's sign-off for commercial API use before the funnel
  runs against real launches.
