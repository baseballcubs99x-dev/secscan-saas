import { NextResponse } from "next/server";
import { OwnershipError, runVerifiedScan } from "@secscan/scanner";
import { scanFailure } from "../../../../../lib/scanFailure";
import { getScan, updateScanReport } from "../../../../../lib/store";
import { getUserIdFromRequest } from "../../../../../lib/supabase";

// An active scan can take longer than a passive one.
export const maxDuration = 60;

/**
 * Upgrades an already-unlocked (paid) scan to an active one: it also probes
 * the site's database, API routes and logins, so it only runs once the
 * signed-in owner of this scan has proven they control the site (see
 * apps/scanner/src/ownership.ts via /api/scan/verify and /api/scan/verify/check).
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Sign in to run a deeper scan." }, { status: 401 });
  }

  const record = await getScan(params.id);
  if (!record) {
    return NextResponse.json({ error: "Scan not found" }, { status: 404 });
  }
  if (record.userId !== userId) {
    return NextResponse.json({ error: "This scan isn't on your account." }, { status: 403 });
  }
  if (!record.unlocked) {
    return NextResponse.json({ error: "Unlock the report before running a deeper scan." }, { status: 402 });
  }

  let report;
  try {
    report = await runVerifiedScan({ url: record.report.url, accountId: userId });
  } catch (error) {
    if (error instanceof OwnershipError) {
      return NextResponse.json(
        { error: error.message, problems: error.result.problems },
        { status: 403 }
      );
    }
    const { message, status } = scanFailure(error);
    return NextResponse.json({ error: message }, { status });
  }

  const updated = await updateScanReport(params.id, report);
  if (!updated) {
    return NextResponse.json({ error: "Could not save the deeper scan." }, { status: 500 });
  }

  return NextResponse.json({ report });
}
