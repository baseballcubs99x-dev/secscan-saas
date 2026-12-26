import type { Finding, FindingCategory, ScanReport, Severity } from "@secscan/shared/types";
import { checkExposedFiles } from "./checks/exposedFiles";
import { checkClickjacking } from "./checks/clickjacking";
import { checkCors } from "./checks/cors";
import { checkHsts } from "./checks/hsts";
import { checkInsecureCookies } from "./checks/insecureCookies";
import { checkMixedContent } from "./checks/mixedContent";
import { checkOpenRedirect } from "./checks/openRedirect";
import { checkRateLimit } from "./checks/rateLimit";
import { checkRoutes } from "./checks/routes";
import { checkSecrets } from "./checks/secrets";
import { checkSupabase } from "./checks/supabase";
import { collect } from "./collect";
import type { Check, RawFinding, ScanMode } from "./context";
import { budgetDomain, createHttpClient } from "./http";
import type { HttpClientOptions } from "./http";
import { scoreFindings } from "./scoring";

type NamedCheck = [name: string, check: Check];

const CHECKS: Record<ScanMode, NamedCheck[]> = {
  passive: [["secrets", checkSecrets]],
  active: [
    ["secrets", checkSecrets],
    ["supabase", checkSupabase],
    ["routes", checkRoutes],
    ["rateLimit", checkRateLimit],
    ["exposedFiles", checkExposedFiles],
    ["clickjacking", checkClickjacking],
    ["cors", checkCors],
    ["insecureCookies", checkInsecureCookies],
    ["hsts", checkHsts],
    ["openRedirect", checkOpenRedirect],
    ["mixedContent", checkMixedContent],
  ],
};

/** Not exported from the package: tests use it to reach local servers and swap parts out. */
export interface EngineOptions {
  mode?: ScanMode;
  http?: Omit<HttpClientOptions, "mode">;
  /** Refuse even a www redirect: proof of ownership covers one exact host. */
  exactHost?: boolean;
  checks?: NamedCheck[];
  score?: (raw: RawFinding[]) => Finding[];
}

export async function scan(url: string, options: EngineOptions = {}): Promise<ScanReport> {
  // Anything but an explicit "active" stays passive.
  const mode: ScanMode = options.mode === "active" ? "active" : "passive";
  const target = parseTarget(url);
  const http = createHttpClient({ ...options.http, mode });
  const { context, coverage } = await collect(target, mode, http);

  const finalUrl = new URL(context.page.url);
  const moved = options.exactHost
    ? finalUrl.host !== target.host
    : budgetDomain(finalUrl) !== budgetDomain(target);
  if (mode === "active" && moved) {
    // The owner's opt-in covers the site they named, not wherever it forwards to.
    throw new Error(
      `${target.hostname} redirects to ${finalUrl.hostname}. An active scan needs that address instead.`,
    );
  }
  if (!coverage.complete) {
    console.warn(
      `[secscan] ${target.hostname}: partial scan, ${coverage.scriptsChecked} of ${coverage.scriptsFound} scripts read in full`,
    );
  }

  // One at a time: the checks share the domain's budget, and rateLimit measures timing.
  const checks = options.checks ?? CHECKS[mode];
  const raw: RawFinding[] = [];
  let failed = 0;
  for (const [name, check] of checks) {
    try {
      raw.push(...(await check(context)));
    } catch {
      // The error itself stays out of the log: it could quote page content.
      failed++;
      console.warn(`[secscan] ${target.hostname}: the ${name} check failed`);
    }
  }
  if (failed === checks.length) {
    throw new Error(`Couldn't scan ${target.hostname}: every check failed.`);
  }

  const findings = (options.score ?? scoreFindings)(raw);
  return {
    url,
    scannedAt: new Date().toISOString(),
    findings,
    summary: summarize(findings),
    coverage: { ...coverage, complete: coverage.complete && failed === 0 },
  };
}

export function parseTarget(url: string): URL {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error("That isn't a valid web address. Use a full one, like https://example.com.");
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new Error("Only http and https addresses can be scanned.");
  }
  if (target.username || target.password) {
    throw new Error("Remove the username and password from the address: only public pages are scanned.");
  }
  return target;
}

function summarize(findings: Finding[]): ScanReport["summary"] {
  const categoryCounts: Record<FindingCategory, number> = {
    exposed_secret: 0,
    database_exposure: 0,
    missing_auth: 0,
    missing_rate_limit: 0,
    other: 0,
  };
  let highestSeverity: Severity | null = null;
  const order: Severity[] = ["low", "medium", "high", "critical"];

  for (const f of findings) {
    categoryCounts[f.category]++;
    if (!highestSeverity || order.indexOf(f.severity) > order.indexOf(highestSeverity)) {
      highestSeverity = f.severity;
    }
  }

  return {
    totalFindings: findings.length,
    categoryCounts,
    highestSeverity,
  };
}
