import { execSync } from "node:child_process";

/**
 * apps/scanner refuses to scan loopback/private addresses (SSRF guard —
 * see apps/scanner/src/http.ts's isPublicAddress), so these tests can't
 * point runScan() at a server on localhost. Instead they scan a fixture
 * file (e2e/fixtures/leaky-site.html) committed to this repo and fetched
 * from raw.githubusercontent.com, pinned to the commit under test: a real,
 * public, stable URL with no external service dependency and no secret
 * that isn't already public in this repo.
 *
 * In CI, GITHUB_SHA is the commit being tested. Locally, fall back to the
 * current HEAD — pushed, since raw.githubusercontent.com only serves
 * committed content.
 */
export function leakySiteUrl(): string {
  const sha = process.env.GITHUB_SHA ?? execSync("git rev-parse HEAD").toString().trim();
  const repo = process.env.GITHUB_REPOSITORY ?? "baseballcubs99x-dev/secscan-saas";
  return `https://raw.githubusercontent.com/${repo}/${sha}/apps/web/e2e/fixtures/leaky-site.html`;
}

/** What scanning e2e/fixtures/leaky-site.html must produce — asserted once, here, so every test that depends on it fails with one clear message instead of a confusing downstream mismatch. */
export const LEAKY_SITE_FINDING = {
  totalFindings: 1,
  highestSeverity: "high",
  category: "exposed_secret",
  title: "AWS access key ID exposed in client bundle",
  secretFragment: "AKIAZQ3MKJ7VD2LH4YRW",
};
