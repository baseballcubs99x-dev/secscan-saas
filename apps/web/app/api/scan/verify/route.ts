import { NextResponse } from "next/server";
import { ownershipInstructions } from "@secscan/scanner";
import { getUserIdFromRequest } from "../../../../lib/supabase";

/**
 * What a signed-in customer needs to publish to prove they control a site,
 * before it can get an active (deeper) scan. See apps/scanner/src/ownership.ts.
 */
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
    const instructions = ownershipInstructions({ url, accountId: userId });
    return NextResponse.json(instructions);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
