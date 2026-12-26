import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { runScan } from "@secscan/scanner";
import { tryTakeScanSlot, visitorKey } from "../../../lib/rateLimit";
import { scanFailure } from "../../../lib/scanFailure";
import { saveScan } from "../../../lib/store";
import { getUserIdFromRequest } from "../../../lib/supabase";

// A scan can take about 15 seconds, longer than some hosts allow by default.
export const maxDuration = 60;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const url = body?.url;

  const waitMs = tryTakeScanSlot(visitorKey(request));
  if (waitMs > 0) {
    return NextResponse.json(
      { error: "You've started a lot of scans. Wait a minute, then try again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(waitMs / 1000)) } }
    );
  }

  if (!url || typeof url !== "string") {
    return NextResponse.json({ error: "Missing url" }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  }

  if (parsed.username || parsed.password) {
    return NextResponse.json(
      { error: "Remove the username and password from the link." },
      { status: 400 }
    );
  }

  let report;
  try {
    // Passive by default: it only reads what any visitor's browser would.
    report = await runScan(parsed.toString());
  } catch (error) {
    const { message, status } = scanFailure(error);
    return NextResponse.json({ error: message }, { status });
  }

  const id = randomUUID();
  // Tagging with the signed-in user (if any) is optional — scanning never
  // requires an account; this just lets /account show it in history later.
  const userId = await getUserIdFromRequest(request);
  await saveScan(id, report, userId);

  return NextResponse.json({ id });
}
