import { NextResponse } from "next/server";
import { getScan, recordOwnershipVerified } from "../../../../lib/store";
import { getUserIdFromRequest } from "../../../../lib/supabase";

/**
 * Test-only stand-in for proving site ownership (apps/scanner's
 * verifyOwnership: a DNS record, a file or a meta tag on the scanned site).
 * An e2e test can't publish that proof on a fixture URL it doesn't control
 * (see e2e/scanTarget.ts), so this calls the same recordOwnershipVerified()
 * that lib/reportAccess.ts calls once a real verifyOwnership succeeds —
 * the same boundary the project's unit tests already stub, just reached
 * over HTTP so a real browser session can drive it.
 *
 * Refuses to do anything unless E2E_TEST_MODE=1, which only the e2e test
 * run ever sets — never production, never ordinary local dev. The
 * NODE_ENV check is defense-in-depth: a single misconfigured env var
 * should never be enough to open this bypass in a real deployment.
 */
export async function POST(request: Request) {
  if (process.env.E2E_TEST_MODE !== "1" || process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const userId = await getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const scanId = body?.scanId;
  if (!scanId || typeof scanId !== "string") {
    return NextResponse.json({ error: "Missing scanId" }, { status: 400 });
  }

  const record = await getScan(scanId);
  if (!record) {
    return NextResponse.json({ error: "Scan not found" }, { status: 404 });
  }
  if (!record.unlocked) {
    return NextResponse.json({ error: "Unlock this report first" }, { status: 402 });
  }

  const ok = await recordOwnershipVerified(scanId, userId);
  return NextResponse.json({ verified: ok });
}
