# @secscan/scanner — P2 (Jaden)

The scanner engine. It takes a website address and returns a `ScanReport`
(see `packages/shared/types.ts`), most severe finding first. Use it as a
library or as the `secscan` command.

## Guardrails (also in root README — read them)

- Publicly reachable targets only, no login, no exploitation beyond
  confirming a finding exists.
- Never persist a raw secret anywhere (logs, DB, report JSON) — always mask
  it before it leaves a check function.
- Respect the per-domain rate limit in `.env` (`SCANNER_MAX_REQUESTS_PER_DOMAIN_PER_MIN`,
  30 by default).

## Command

Run `npm install` once at the repo root, then, from anywhere in the repo:

```bash
npx --no -- secscan example.com
```

`--no` makes npx use this repo's copy or fail. Keep it: this package isn't
published, so without it npx could offer to download an unrelated package
with the same name.

| Option | What it does |
| --- | --- |
| `--active` | Runs the extra checks described below |
| `-h`, `--help` | Shows the usage |

- A bare domain gets `https://`. Type `http://` yourself if a site needs it.
- Stdout holds only the JSON report. Errors and the active-mode notice go to
  stderr, so `secscan example.com > report.json` is safe.
- Exit codes: `0` the scan finished, with or without findings; `1` the scan
  failed; `2` wrong usage.
- In an npm script, plain `secscan example.com` works. Running
  `node_modules/.bin/secscan` directly doesn't, because it needs `tsx` on the
  `PATH`, which npx and npm scripts set up.

`npm run dev --workspace=apps/scanner -- example.com` runs the same thing, but
npm prints its own lines on stdout, so don't pipe it into a JSON parser.

## Library (Jake and Noah)

```ts
import { runScan } from "@secscan/scanner";

const report = await runScan("https://example.com");
```

- `findings` is sorted, most severe first. `summary` has the counts.
- `coverage` says how much was read. When `coverage.complete` is false, some
  scripts or checks were skipped, so don't present the site as clean; show
  "partial scan" with `scriptsChecked` of `scriptsFound`. `coverage.pagesChecked` counts the
  pages read. It's also in
  `toTeaser(report)`, and is missing on reports saved before it existed.
- `title` is safe to show on the free tier. `detail`, `fixPrompt` and
  `location` are for the paid report; `toTeaser(report)` leaves out all
  findings.
- `title`, `detail`, `fixPrompt` and `location` can include text from the
  scanned site. Control characters are removed and lengths are capped, but
  they are not HTML-escaped. React does that for you; escape them yourself in
  email HTML.
- An `id` such as `exposed_secret:openai:1` is unique within one report, and
  the same findings always get the same ids. The number can shift when
  findings are added or fixed, so don't use it to track one across scans.

## Passive and active

| Mode | What it does | When to use it |
| --- | --- | --- |
| passive (default) | Reads the page, up to 4 key pages it links to and their same-origin scripts, and looks for keys in them | Any public site, including the funnel's |
| active | Also tests whether the Supabase anon key can read tables, whether API routes answer without a login, whether login routes slow down repeated attempts, whether `/.git/HEAD` or `/.env` is public, whether other sites can frame the page, whether it trusts any other site's requests, and whether it has unsafe login cookies, no HSTS header, unchecked redirects or http content on an https page | Only sites you own or have permission to test |

## Proving site ownership

Customers get an active scan only for a site they control. All of this runs on
the server and needs `SCANNER_OWNERSHIP_SECRET`.

```ts
import { ownershipInstructions, OwnershipError, runVerifiedScan, verifyOwnership } from "@secscan/scanner";

const request = { url, accountId: user.id }; // the id from the session, never from the request body

ownershipInstructions(request); // what to show: `tag.prompt` first, a file or DNS record as other ways
await verifyOwnership(request); // for a "Check now" button; `problems` says what's wrong
await runVerifiedScan(request); // checks again, then runs the active scan
```

- Use `runVerifiedScan` for customers, not `runScan` with `mode: "active"`,
  which checks nothing. The proof must stay in place: it's checked every time,
  because sites change hands.
- The code is tied to one account and one exact host. Proof for `example.com`
  doesn't cover `www.example.com` or `app.example.com`. If the site redirects
  to another host, `runVerifiedScan` rejects and names the address to use.
- `tag.prompt` is the easy way: the customer pastes it into the AI tool that
  built the site (Lovable, Cursor), publishes, and presses "Check now".
- The tag must be in the `<head>` the server sends. A page can hold several
  tags, and a file several codes, one per line.

## Practice site

A made-up bakery site for trying the full scan without touching anyone's real
site. The leaky version has a hole for every check that works over http. The fixed
version is the same site done right, so anything found there is a false alarm.

```bash
npm run practice --workspace=apps/scanner             # scan both versions
npm run practice --workspace=apps/scanner -- --serve  # open them in a browser
```

- It runs on your computer only. Every key on it is invented when it starts.
- Each run also proves ownership with the tag, and checks that a full scan is
  refused without it.
- `npm test` runs it too. A new `FindingKind` fails the type check until the
  it's listed in `PLANTED` in `src/practice/practice.ts`. The HSTS and http content
  checks need https, so only their own tests cover them.
- Its hosted database is a stand-in on the same computer, so the real one's
  encryption and settings aren't tried.

## Severity

| Finding | Severity |
| --- | --- |
| Supabase service_role, Stripe live, OpenAI or Anthropic key, GitHub or Slack token, private key | critical |
| Public `.env` file | critical |
| AWS access key ID | high |
| Supabase table readable with the anon key | high |
| Public `.git` folder | high |
| Any other site's origin accepted with credentials | high |
| API route that returns data without a login | medium, "check this" |
| No rate limiting detected on a login route | medium, "check this" |
| Page can be framed by any other site | medium |
| Login cookie missing `Secure` or `HttpOnly` | high |
| Address parameter that can send visitors to any site | medium, "possible" |
| Script, stylesheet or frame loaded over http | medium |
| Image or media loaded over http, no HSTS header, other cookie gaps | low |
| Random-looking value that may be a secret | medium, "possible" |
| Stripe test key | low |

Severities, titles and fix prompts live in `src/scoring.ts`. A new
`FindingKind` in `src/context.ts` fails the type check until it has an entry
there.

## Limits

- It sees only what a visitor's browser can load: not server code, and not
  pages behind a login. A report with no findings doesn't mean a site is
  secure.
- It reads the page it is given and up to 4 key pages that page links to, such
  as login, checkout and pricing, on the same origin. It doesn't read the whole
  site, and `coverage.complete` is only about those pages. It skips links that
  have a query string or might change something, such as logout, and pages on
  another subdomain.
- Keys are found by their shape and never tried, so a match may be an old or
  revoked key.
- An open route may be public on purpose, and a login limit may start above
  the few attempts the scan makes. Those findings ask the founder to check.
- A site's `robots.txt` and the request limit can stop a check early.

## Layout

- `src/index.ts`: `runScan`
- `src/context.ts`: the contract between the engine, the checks and scoring
- `src/checks/`: one file per check (`secrets`, `supabase`, `routes`, `rateLimit`,
  `exposedFiles`, `clickjacking`, `cors`, `insecureCookies`, `hsts`,
  `openRedirect`, `mixedContent`)
- `src/ownership.ts`: proof that a customer controls a site
- `src/practice/`: the practice site and its answer sheet
- `src/scoring.ts`: severity, titles, ids and fix prompts
- `src/command.ts` and `src/cli.ts`: the `secscan` command

## Test it

```bash
npm test --workspace=apps/scanner
npm run build --workspace=apps/scanner   # type check only
```
