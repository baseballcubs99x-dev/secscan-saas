import { ScanHttpError } from "../context";
import type { Check, HttpResponse, RawFinding } from "../context";

/**
 * Probes a couple of well-known paths that a misconfigured server sometimes
 * serves by mistake: a checked-out `.git` folder (the whole source history,
 * including anything ever committed and later "removed") and a plain `.env`
 * file (usually live secrets, not masked at all). Active mode only, and only
 * two requests - this isn't a crawl, just a pair of known, high-value probes.
 *
 * Each response is checked for real content before being reported, not just
 * a 200: a custom "not found" page that happens to answer every path with
 * status 200 must not produce a false positive.
 */
export const checkExposedFiles: Check = async (ctx) => {
  if (ctx.mode !== "active") return [];

  const findings: RawFinding[] = [];
  const origin = ctx.target.origin;

  try {
    const head = await ctx.http(`${origin}/.git/HEAD`, { method: "GET" });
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
    const env = await ctx.http(`${origin}/.env`, { method: "GET" });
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

/** At least one line that looks like `KEY=value`, and nothing that looks like HTML. */
function looksLikeEnvFile(response: HttpResponse): boolean {
  if (response.status !== 200) return false;
  const body = response.body;
  if (/<\s*(?:html|!doctype)/i.test(body)) return false;
  return body
    .split(/\r?\n/)
    .some((line) => /^[A-Za-z_][A-Za-z0-9_]*\s*=\s*\S/.test(line.trim()));
}
