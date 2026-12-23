import { NextResponse } from "next/server";
import { verifyOwnership } from "@secscan/scanner";
import { getUserIdFromRequest } from "../../../../../lib/supabase";

// verifyOwnership's checkTag+checkFile make real network requests (with
// redirects), which can take ~45-50s worst case.
export const maxDuration = 60;

/** Checks now whether the proof is in place, and if not, why. */
export async function POST(request: Request) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Sign in to verify ownership of a site." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const url = body?.url;
  if (!url || typeof url !== "string") {
    return NextResponse.json({ error: "Missing url" }, { status: 400 });
  }

  try {
    const result = await verifyOwnership({ url, accountId: userId });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
