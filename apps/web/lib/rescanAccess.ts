import type { ScanReport } from "@secscan/shared/types";
import { runScan } from "@secscan/scanner";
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
}

export type RescanResult =
  | { status: 200; report: ScanReport }
  | { status: 401 | 402 | 403 | 404 | 422 | 429 | 500; error: string };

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

  let report: ScanReport;
  try {
    report = await runScanner(record.report.url);
  } catch (error) {
    const { message, status } = scanFailure(error);
    return { status: status as 422 | 429 | 500, error: message };
  }

  const updated = await updateReport(id, report);
  if (!updated) {
    return { status: 500, error: "Saving the new report failed" };
  }

  return { status: 200, report };
}
