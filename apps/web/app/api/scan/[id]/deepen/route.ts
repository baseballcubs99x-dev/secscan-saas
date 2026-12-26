import { NextResponse } from "next/server";
import { deepenScan } from "../../../../../lib/deepenAccess";
import { releaseDeepenSlot, tryTakeDeepenSlot, visitorKey } from "../../../../../lib/rateLimit";

// An active scan can take much longer than a passive one — up to the
// active DEADLINE_MS in apps/scanner/src/http.ts (5 minutes). A lower
// maxDuration here would have the platform kill the function long before
// the scanner itself gives up, turning a slow-but-working scan into a
// silent, truncated failure.
export const maxDuration = 300;

/**
 * Upgrades an already-unlocked (paid) scan to an active one: it also probes
 * the site's database, API routes and logins, so it only runs once the
 * signed-in owner of this scan has proven they control the site (see
 * apps/scanner/src/ownership.ts via /api/scan/verify and /api/scan/verify/check).
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const visitor = visitorKey(request);
  const waitMs = tryTakeDeepenSlot(visitor);
  if (waitMs > 0) {
    return NextResponse.json(
      { error: "You can run one deeper scan every 10 minutes. Try again soon." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(waitMs / 1000)) } }
    );
  }

  const result = await deepenScan(request, params.id);
  // Refused before any scan ran (not signed in, not paid, ownership not proven
  // yet), so it doesn't count. Otherwise an owner who fixes their proof would
  // have to wait 10 minutes to try again.
  if ([401, 402, 403, 404].includes(result.status)) releaseDeepenSlot(visitor);
  if (result.status === 200) {
    return NextResponse.json({ report: result.report });
  }
  const { status, ...body } = result;
  return NextResponse.json(body, { status });
}
