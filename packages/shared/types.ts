// Shared contract between apps/scanner, apps/web, and apps/funnel.
// Change this file in a PR everyone reviews — it's the integration point.

export type Severity = "critical" | "high" | "medium" | "low";

export type FindingCategory =
  | "exposed_secret" // API key / token found in client bundle
  | "database_exposure" // overly-permissive RLS / anon key read access
  | "missing_auth" // API route reachable without auth
  | "missing_rate_limit" // login/auth route with no throttling
  | "other";

export interface Finding {
  id: string; // stable id, e.g. "exposed_secret:openai:1"
  category: FindingCategory;
  severity: Severity;
  title: string; // human-readable, shown in free + paid tiers
  /** Never the raw secret. Truncate/mask before this ever leaves the scanner. */
  detail: string;
  /** Copy-paste prompt the founder can feed back into Cursor/Lovable/etc. */
  fixPrompt: string;
  location?: string; // file/route/bundle where it was found
}

export interface ScanReport {
  url: string;
  scannedAt: string; // ISO timestamp
  findings: Finding[];
  summary: {
    totalFindings: number;
    categoryCounts: Record<FindingCategory, number>;
    highestSeverity: Severity | null;
  };
}

/** Free-tier view: counts + categories only, no detail/fixPrompt/location. */
export function toTeaser(report: ScanReport) {
  return {
    url: report.url,
    scannedAt: report.scannedAt,
    summary: report.summary,
  };
}
