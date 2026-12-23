import { NextResponse } from "next/server";
import { deepenScan } from "../../../../../lib/deepenAccess";
import { tryTakeDeepenSlot, visitorKey } from "../../../../../lib/rateLimit";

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
  const waitMs = tryTakeDeepenSlot(visitorKey(request));
  if (waitMs > 0) {
    return NextResponse.json(
      { error: "Too many deeper scans from this address — wait a bit and try again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(waitMs / 1000)) } }
    );
  }

  const result = await deepenScan(request, params.id);
  if (result.status === 200) {
    return NextResponse.json({ report: result.report });
  }
  const { status, ...body } = result;
  return NextResponse.json(body, { status });
}
