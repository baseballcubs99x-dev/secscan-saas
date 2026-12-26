import type { ScanReport } from "@secscan/shared/types";
import { OwnershipError, runVerifiedScan } from "@secscan/scanner";
import type { OwnershipResult } from "@secscan/scanner";
import { scanFailure } from "./scanFailure";
import { getScan, updateScanReport } from "./store";
import { getUserIdFromRequest } from "./supabase";

export type DeepenResult =
  | { status: 401; error: string }
  | { status: 404; error: string }
  | { status: 403; error: string; problems?: Extract<OwnershipResult, { verified: false }>["problems"] }
  | { status: 402; error: string }
  | { status: 500; error: string }
  | { status: 422 | 429; error: string }
  | { status: 200; report: ScanReport };

export interface DeepenDeps {
  getUserId?: (request: Request) => Promise<string | undefined>;
  getScanById?: (id: string) => Promise<{ report: ScanReport; unlocked: boolean; userId?: string } | undefined>;
  runVerifiedScan?: typeof runVerifiedScan;
  updateScanReport?: (id: string, report: ScanReport) => Promise<boolean>;
}

/**
 * Upgrades an already-unlocked (paid) scan to an active one. Requires
 * signing in, the scan not being claimed by a *different* account, having
 * paid, and proof of ownership — in that order.
 *
 * A scan with no `userId` at all is unclaimed, not "owned by nobody": a
 * cold-outreach scan (apps/funnel, via /api/internal/import-scan) never has
 * one, since the founder it's for hasn't signed in yet when it's created.
 * The account check only blocks a *different* account's scan (`userId` set
 * and not this caller's) — the real gate for a deeper scan is proving
 * ownership of the site below, not who happened to run the first one.
 */
export async function deepenScan(request: Request, scanId: string, deps: DeepenDeps = {}): Promise<DeepenResult> {
  const resolveUserId = deps.getUserId ?? getUserIdFromRequest;
  const resolveScan = deps.getScanById ?? getScan;
  const verify = deps.runVerifiedScan ?? runVerifiedScan;
  const saveReport = deps.updateScanReport ?? updateScanReport;

  const userId = await resolveUserId(request);
  if (!userId) {
    return { status: 401, error: "Sign in to run a deeper scan." };
  }

  const record = await resolveScan(scanId);
  if (!record) {
    return { status: 404, error: "Scan not found" };
  }
  if (record.userId !== undefined && record.userId !== userId) {
    return { status: 403, error: "This scan isn't on your account." };
  }
  if (!record.unlocked) {
    return { status: 402, error: "Unlock the report before running a deeper scan." };
  }

  let report: ScanReport;
  try {
    report = await verify({ url: record.report.url, accountId: userId });
  } catch (error) {
    if (error instanceof OwnershipError) {
      return { status: 403, error: error.message, problems: error.result.problems };
    }
    const { message, status } = await scanFailure(error);
    return { status, error: message } as DeepenResult;
  }

  const updated = await saveReport(scanId, report);
  if (!updated) {
    return { status: 500, error: "Could not save the deeper scan." };
  }

  return { status: 200, report };
}
