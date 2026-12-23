import type { ScanReport, Finding, FindingCategory, Severity } from "@secscan/shared/types";

/**
 * Entry point P1 (web) and P3 (funnel) import.
 * Keep this signature stable — it's the contract between all three apps.
 *
 * TODO(Jaden): wire in the real checks from ./checks/*. For now this
 * returns an empty report so the other two apps can build against a real
 * function call instead of a hardcoded mock file.
 */
export async function runScan(url: string): Promise<ScanReport> {
  const findings: Finding[] = [
    // TODO: await checkSecrets(url)
    // TODO: await checkSupabase(url)
    // TODO: await checkRoutes(url)
    // TODO: await checkRateLimit(url)
  ];

  return {
    url,
    scannedAt: new Date().toISOString(),
    findings,
    summary: summarize(findings),
  };
}

function summarize(findings: Finding[]) {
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
