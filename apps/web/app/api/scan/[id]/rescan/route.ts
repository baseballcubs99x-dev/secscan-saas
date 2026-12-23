import { NextResponse } from "next/server";
import { rescanScan } from "../../../../../lib/rescanAccess";
import { tryTakeRescanSlot, visitorKey } from "../../../../../lib/rateLimit";

// Next's route config must be a static export, so this can't branch on
// whether a given re-scan will run passive or active (see
// rescanAccess.ts's depth-preserving fix) — use the active budget
// unconditionally, same as PR #18's /deepen route, since an active re-scan
// can take much longer than a passive one (up to the active DEADLINE_MS in
// apps/scanner/src/http.ts, 5 minutes). A lower value here would have the
// platform kill the function long before the scanner itself gives up.
export const maxDuration = 300;

/**
 * Manual "re-scan now": re-reads the same site and replaces the stored
 * report, for a subscriber checking whether something they fixed (or
 * something new) shows up. Gated the same way the account page's scan
 * history already is — signed in, and it has to be your own scan — plus
 * an active re-scan subscription, since this is the feature it pays for.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const waitMs = tryTakeRescanSlot(visitorKey(request));
  if (waitMs > 0) {
    return NextResponse.json(
      { error: "Too many re-scans from this address — wait a bit and try again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(waitMs / 1000)) } }
    );
  }

  const result = await rescanScan(request, params.id);
  if (result.status === 200) {
    return NextResponse.json({ teaser: result.teaser });
  }
  const { status, ...body } = result;
  return NextResponse.json(body, { status });
}
