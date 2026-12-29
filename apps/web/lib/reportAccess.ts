import type { ScanReport } from "@secscan/shared/types";
import { verifyOwnership } from "@secscan/scanner";
import type { OwnershipResult } from "@secscan/scanner";
import { reportMissedReport } from "./missedReportAlert";
import { getScan, recordOwnershipVerified } from "./store";
import { getUserIdFromRequest } from "./supabase";

/**
 * Gate on the full report (findings' `detail` and `fixPrompt`), separate
 * from `unlocked` (payment). Paying proves nothing about who you are —
 * without this, anyone who pays $29 for *any* site's scan sees its exposed
 * keys and secrets. Seeing the full report needs both: paid, and the
 * caller proven to control the scanned site (the same tag/file/DNS proof
 * apps/scanner's `verifyOwnership` already uses to gate an active scan —
 * see apps/scanner/src/ownership.ts).
 *
 * Verified once, remembered after (`verifiedBy` on the scan record) — a
 * customer shouldn't have to keep the proof live on their site forever
 * just to keep viewing a report they already unlocked both ways. That
 * memory is scoped to the account that earned it: it's compared against
 * the *current* caller below, not treated as "verified for anyone who
 * asks" — a bare verified/not-verified flag would let any other signed-in
 * caller who requests this same scan id through once anyone had verified
 * it once.
 */
export type ReportAccessResult =
  | { status: 401; error: string }
  | { status: 404; error: string }
  | { status: 402; error: string }
  | { status: 403; error: string; host: string; problems: Extract<OwnershipResult, { verified: false }>["problems"] }
  | { status: 500; error: string }
  | { status: 200; report: ScanReport };

export interface ReportAccessDeps {
  getUserId?: (request: Request) => Promise<string | undefined>;
  getScanById?: (
    id: string,
  ) => Promise<{ report: ScanReport; unlocked: boolean; verifiedBy?: string } | undefined>;
  verifyOwnership?: typeof verifyOwnership;
  recordOwnershipVerified?: (id: string, userId: string) => Promise<boolean>;
}

/** Resolves what a caller may see of a scan's full report. Never throws. */
export async function getUnlockedReport(
  request: Request,
  scanId: string,
  deps: ReportAccessDeps = {},
): Promise<ReportAccessResult> {
  const resolveUserId = deps.getUserId ?? getUserIdFromRequest;
  const resolveScan = deps.getScanById ?? getScan;
  const verify = deps.verifyOwnership ?? verifyOwnership;
  const remember = deps.recordOwnershipVerified ?? recordOwnershipVerified;

  const userId = await resolveUserId(request);
  if (!userId) {
    return { status: 401, error: "Sign in to verify you own this site and view your report." };
  }

  const record = await resolveScan(scanId);
  if (!record) {
    return { status: 404, error: "Scan not found" };
  }
  if (!record.unlocked) {
    return { status: 402, error: "Unlock this report first." };
  }
  // Must be *this* caller who verified, not merely "someone did" — a scan
  // another account verified stays gated for anyone else.
  if (record.verifiedBy === userId) {
    return { status: 200, report: record.report };
  }

  // The url comes from the scan record, never from the caller — otherwise a
  // signed-in attacker could claim ownership of a host unrelated to this scan.
  let result: OwnershipResult;
  try {
    result = await verify({ url: record.report.url, accountId: userId });
  } catch (error) {
    // Misconfiguration (e.g. SCANNER_OWNERSHIP_SECRET unset) or a bad stored
    // url — never let this escape as an unhandled throw: a customer who
    // already paid would be stuck on "checking your access" forever.
    await reportMissedReport("reportAccess", error, { problem: "ownership-check-broken", scanId });
    return { status: 500, error: "Couldn't check site ownership right now. Try again in a minute." };
  }

  if (!result.verified) {
    return {
      status: 403,
      error: `Ownership of ${result.host} isn't proven yet, so this report stays hidden.`,
      host: result.host,
      problems: result.problems,
    };
  }

  await remember(scanId, userId);
  return { status: 200, report: record.report };
}
