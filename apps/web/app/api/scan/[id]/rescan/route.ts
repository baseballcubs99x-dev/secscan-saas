import { NextResponse } from "next/server";
import { rescanScan } from "../../../../../lib/rescanAccess";

// A passive re-scan takes about as long as the initial scan
// (app/api/scan/route.ts) — same budget.
export const maxDuration = 60;

/**
 * Manual "re-scan now": re-reads the same site and replaces the stored
 * report, for a subscriber checking whether something they fixed (or
 * something new) shows up. Gated the same way the account page's scan
 * history already is — signed in, and it has to be your own scan — plus
 * an active re-scan subscription, since this is the feature it pays for.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const result = await rescanScan(request, params.id);
  if (result.status === 200) {
    return NextResponse.json({ report: result.report });
  }
  const { status, ...body } = result;
  return NextResponse.json(body, { status });
}
