# @secscan/scanner — P2 (Jaden)

The scanner engine. One public function: `runScan(url): Promise<ScanReport>`.
See `src/index.ts` for the entry point and `src/checks/` for where each
check lives — they're split into separate files on purpose so this is easy
to divide further or parallelize.

## Guardrails (also in root README — read them)

- Publicly reachable targets only, no login, no exploitation beyond
  confirming a finding exists.
- Never persist a raw secret anywhere (logs, DB, report JSON) — always mask
  it before it leaves a check function.
- Respect the per-domain rate limit in `.env` (`SCANNER_MAX_REQUESTS_PER_DOMAIN_PER_MIN`).

## Run it

```bash
npm run dev --workspace=apps/scanner -- https://example.com
```

## Checks to build (see TASKS.md for detail)

- [ ] `src/checks/secrets.ts` — grep JS bundles for key-shaped strings
- [ ] `src/checks/supabase.ts` — anon-key + RLS probe
- [ ] `src/checks/routes.ts` — unauthenticated API route check
- [ ] `src/checks/rateLimit.ts` — missing throttling on auth routes
- [ ] `src/scoring.ts` — severity + fix-prompt assignment
- [ ] `src/cli.ts` — `npx secscan <url>` prints the JSON report
