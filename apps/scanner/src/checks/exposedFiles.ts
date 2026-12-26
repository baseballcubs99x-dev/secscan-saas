import { ScanHttpError } from "../context";
import type { Check, HttpResponse, RawFinding } from "../context";
import { scannedOrigin } from "./routes";
import { isPlaceholder } from "./secretsFilters";

/**
 * Probes a couple of well-known paths that a misconfigured server sometimes
 * serves by mistake: a checked-out `.git` folder (the whole source history,
 * including anything ever committed and later "removed") and a plain `.env`
 * file (usually live secrets, not masked at all). Active mode only, and only
 * two requests - this isn't a crawl, just a pair of known, high-value probes.
 *
 * Each response is checked for real content before being reported, not just
 * a 200: a custom "not found" page that happens to answer every path with
 * status 200 must not produce a false positive. Redirects aren't followed:
 * they could lead to a site nobody gave us permission to probe.
 */
export const checkExposedFiles: Check = async (ctx) => {
  if (ctx.mode !== "active") return [];

  const findings: RawFinding[] = [];
  const origin = scannedOrigin(ctx);
  if (!origin) return [];

  try {
    const head = await ctx.http(`${origin}/.git/HEAD`, { method: "GET", followRedirects: false });
    if (looksLikeGitHead(head)) {
      findings.push({
        kind: "exposed_git_directory",
        category: "other",
        subject: "/.git/HEAD",
        detail:
          "The site's .git folder is served as a plain file, exposing its full commit " +
          "history - including anything ever committed, even if later removed.",
        location: "/.git/HEAD",
      });
    }
  } catch (error) {
    if (!(error instanceof ScanHttpError)) throw error;
    if (error.code === "budget_exhausted") return findings;
  }

  try {
    const env = await ctx.http(`${origin}/.env`, { method: "GET", followRedirects: false });
    if (looksLikeEnvFile(env)) {
      findings.push({
        kind: "exposed_env_file",
        category: "other",
        subject: "/.env",
        detail:
          "The site's .env file is served as a plain file. These almost always hold live " +
          "secrets (database URLs, API keys) in plain text.",
        location: "/.env",
      });
    }
  } catch (error) {
    if (!(error instanceof ScanHttpError)) throw error;
  }

  return findings;
};

/** `ref: refs/heads/<name>` for a normal checkout, or a 40/64-char SHA for a detached HEAD. */
function looksLikeGitHead(response: HttpResponse): boolean {
  if (response.status !== 200) return false;
  const body = response.body.trim();
  return /^ref:\s*refs\/[\w./-]+$/.test(body) || /^[0-9a-f]{40}$|^[0-9a-f]{64}$/i.test(body);
}

/** Real .env files are small; this also bounds the work on a hostile page. */
const MAX_ENV_CHARS = 64 * 1024;

const ENV_LINE = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

/** Settings that are public by design, or say nothing worth hiding. */
const PUBLIC_NAME =
  /^(?:(?:NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|PUBLIC|VITE|REACT_APP|GATSBY)_\w+|NODE_ENV|PORT|HOST|DEBUG|LOG_LEVEL|TZ)$/i;
const PRIVATE_WORD = /secret|password|private|service_?role/i;

/**
 * Every line must be a setting, a comment or blank, and at least one setting
 * must be worth hiding. One stray `x = 1` in a script or page isn't enough.
 */
function looksLikeEnvFile(response: HttpResponse): boolean {
  if (response.status !== 200) return false;
  if (/html|javascript|json|css|xml|image/i.test(response.headers["content-type"] ?? "")) return false;

  const lines = response.body.slice(0, MAX_ENV_CHARS).split(/\r?\n/);
  if (response.body.length > MAX_ENV_CHARS) lines.pop(); // Cut mid-line.

  let sensitive = false;
  let openQuote = ""; // Inside a quoted value that spans lines, such as a private key.
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (openQuote) {
      if (line.endsWith(openQuote)) openQuote = "";
      continue;
    }
    if (line === "" || line.startsWith("#")) continue;
    const setting = ENV_LINE.exec(line);
    if (!setting) return false;
    const [, name, value] = setting;
    const quote = /^["'`]/.exec(value)?.[0];
    if (quote && !value.includes(quote, 1)) openQuote = quote;
    const isPublic = PUBLIC_NAME.test(name) && !PRIVATE_WORD.test(name);
    if (!isPublic && /[^"'`\s]/.test(value) && !isPlaceholder(value)) sensitive = true;
  }
  return sensitive;
}
