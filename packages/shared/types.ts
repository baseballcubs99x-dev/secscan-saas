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
  title: string; // human-readable; paid-tier only - the free view shows severity and category counts, never a finding's title (see toTeaser and PR #22)
  /** Never the raw secret. Truncate/mask before this ever leaves the scanner. */
  detail: string;
  /** Copy-paste prompt the founder can feed back into Cursor/Lovable/etc. */
  fixPrompt: string;
  location?: string; // file/route/bundle where it was found
}

/** How much of the site a scan managed to read. */
export interface ScanCoverage {
  /** False when part of the pages below was skipped, so "no findings" isn't an all-clear. */
  complete: boolean;
  /** The page asked for plus the key pages it links to. Never the whole site. */
  pagesChecked: number;
  /** Same-origin script files those pages name, and how many were read in full. */
  scriptsFound: number;
  scriptsChecked: number;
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
  /** Missing on reports made before this field existed. */
  coverage?: ScanCoverage;
}

/** Free-tier view: counts + categories + coverage only, no detail/fixPrompt/location. */
export function toTeaser(report: ScanReport) {
  return {
    url: report.url,
    scannedAt: report.scannedAt,
    summary: report.summary,
    coverage: report.coverage,
  };
}
