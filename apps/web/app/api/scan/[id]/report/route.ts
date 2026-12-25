import { NextResponse } from "next/server";
import { getUnlockedReport } from "../../../../../lib/reportAccess";

// getUnlockedReport can call verifyOwnership's checkTag+checkFile, whose
// network requests (with redirects) can take ~45-50s worst case.
export const maxDuration = 60;

/**
 * The paid report's `detail` and `fixPrompt` — gated on ownership, not just
 * payment. See lib/reportAccess.ts for why. Called by the scan results page
 * once a payment has unlocked a scan, with the signed-in caller's Supabase
 * access token as a Bearer header (see app/scan/[id]/FullReport.tsx).
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const result = await getUnlockedReport(request, params.id);
  if (result.status === 200) {
    return NextResponse.json({ report: result.report });
  }
  const { status, ...body } = result;
  return NextResponse.json(body, { status });
}
