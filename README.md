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
  (Product Hunt / Indie Hackers) with a public URL — not something we had to
  guess or brute-force our way into.

## Repo layout (3-way split)

```
apps/
  web/       → P1: Jake — Next.js front end (URL input, results page,
               paywall, Stripe checkout, account/re-scan). This is the
               product people pay for.
  scanner/   → P2: Jaden — the scanner engine. A library + CLI that takes
               a URL and returns a severity-ranked JSON report. web/ and
               funnel/ both import this.
  funnel/    → P3: Noah — distribution. Scrapes recent PH/IH launches,
               runs the scanner against each, generates the "we found 3
               exposed keys" email, and queues it.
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
npm run dev --workspace=apps/web       # Jake
npm run dev --workspace=apps/scanner   # Jaden (CLI: scan a URL)
npm run dev --workspace=apps/funnel    # Noah
```

Each app has its own README with setup specifics.
