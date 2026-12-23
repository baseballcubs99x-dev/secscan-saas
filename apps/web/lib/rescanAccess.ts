import type { FindingCategory, ScanReport } from "@secscan/shared/types";
import { toTeaser } from "@secscan/shared/types";
import { OwnershipError, runScan, runVerifiedScan } from "@secscan/scanner";
import { scanFailure } from "./scanFailure";
import { getScan, updateScanReport } from "./store";
import { getUserIdFromRequest } from "./supabase";
import { getSubscriptionForUser, isSubscriptionActive } from "./subscriptions";

export interface RescanDeps {
  getUserId?: (request: Request) => Promise<string | undefined>;
  getScanRecord?: typeof getScan;
  getSubscription?: typeof getSubscriptionForUser;
  updateReport?: typeof updateScanReport;
  runScanner?: (url: string) => Promise<ScanReport>;
  runVerifiedScanner?: (args: { url: string; accountId: string }) => Promise<ScanReport>;
}

export type RescanResult =
  // Only the free-tier teaser (counts, categories, coverage — see
  // @secscan/shared/types' toTeaser) ever comes back from this endpoint.
  // The full findings, with their detail and fixPrompt, are only ever
  // served by the scan page itself, which gates them on `unlocked` — this
  // endpoint must never hand them to the browser for a report nobody paid
  // to unlock, subscription or not.
  | { status: 200; teaser: ReturnType<typeof toTeaser> }
  | { status: 401 | 402 | 403 | 404 | 422 | 429 | 500; error: string };

/** Findings only an active scan's checks produce (apps/scanner/src/engine.ts's CHECKS.active). */
const ACTIVE_ONLY_CATEGORIES: FindingCategory[] = ["database_exposure", "missing_auth", "missing_rate_limit"];

/**
 * Whether the stored report already came from an active (ownership-verified)
 * scan, not the passive default — ScanReport carries no explicit mode field
 * (it's part of the three-app shared contract in packages/shared/types.ts,
 * so adding one needs everyone's review), so this infers it from which
 * check categories are present. A clean active scan with none of these
 * findings would be misread as passive and re-scanned at passive depth —
 * a known gap, flagged for a real depth field once that's worth the
 * shared-contract change.
 */
function wasActiveScan(report: ScanReport): boolean {
  return report.findings.some((finding) => ACTIVE_ONLY_CATEGORIES.includes(finding.category));
}

/**
 * The manual "re-scan now" button's logic (see
 * app/api/scan/[id]/rescan/route.ts), pulled out so tests can inject fakes
 * for auth, storage and the scanner itself instead of needing a real
 * Supabase project or making a real HTTP request to the scanned site —
 * same shape as lib/deepenAccess.ts's DeepenDeps.
 */
export async function rescanScan(request: Request, id: string, deps: RescanDeps = {}): Promise<RescanResult> {
  const getUserId = deps.getUserId ?? getUserIdFromRequest;
  const getScanRecord = deps.getScanRecord ?? getScan;
  const getSubscription = deps.getSubscription ?? getSubscriptionForUser;
  const updateReport = deps.updateReport ?? updateScanReport;
  const runScanner = deps.runScanner ?? runScan;
  const runVerifiedScanner = deps.runVerifiedScanner ?? runVerifiedScan;

  const userId = await getUserId(request);
  if (!userId) {
    return { status: 401, error: "Not signed in" };
  }

  const record = await getScanRecord(id);
  if (!record) {
    return { status: 404, error: "Scan not found" };
  }
  if (record.userId !== userId) {
    return { status: 403, error: "This isn't your scan" };
  }

  const subscription = await getSubscription(userId);
  if (!isSubscriptionActive(subscription)) {
    return { status: 402, error: "Re-scanning needs an active $19/mo re-scan subscription" };
  }

  // Re-run at whatever depth the existing report already was: overwriting a
  // deepened (active, ownership-verified) report with a basic passive one
  // would silently throw away the database/route findings the customer
  // proved ownership to get.
  const needsActiveScan = wasActiveScan(record.report);

  let report: ScanReport;
  try {
    report = needsActiveScan
      ? await runVerifiedScanner({ url: record.report.url, accountId: userId })
      : await runScanner(record.report.url);
  } catch (error) {
    if (error instanceof OwnershipError) {
      return { status: 403, error: error.message };
    }
    const { message, status } = scanFailure(error);
    return { status: status as 422 | 429 | 500, error: message };
  }

  const updated = await updateReport(id, report);
  if (!updated) {
    return { status: 500, error: "Saving the new report failed" };
  }

  return { status: 200, teaser: toTeaser(report) };
}
