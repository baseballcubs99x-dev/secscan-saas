import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { runScan } from "@secscan/scanner";
import { tryTakeScanSlot, visitorKey } from "../../../lib/rateLimit";
import { scanFailure } from "../../../lib/scanFailure";
import { saveScan } from "../../../lib/store";
import { getUserIdFromRequest } from "../../../lib/supabase";
import { logError } from "../../../lib/errorLog";

// A scan can take about 15 seconds, longer than some hosts allow by default.
export const maxDuration = 60;

export interface ScanDeps {
  runScan?: typeof runScan;
  saveScan?: (id: string, report: Awaited<ReturnType<typeof runScan>>, userId?: string) => Promise<void>;
}

export async function POST(request: Request, deps: ScanDeps = {}) {
  const runScanFn = deps.runScan ?? runScan;
  const saveScanFn = deps.saveScan ?? saveScan;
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
    report = await runScanFn(parsed.toString());
  } catch (error) {
    const { message, status } = await scanFailure(error);
    return NextResponse.json({ error: message }, { status });
  }

  const id = randomUUID();
  // Tagging with the signed-in user (if any) is optional — scanning never
  // requires an account; this just lets /account show it in history later.
  const userId = await getUserIdFromRequest(request);
  try {
    await saveScanFn(id, report, userId);
  } catch (error) {
    // The scan itself succeeded but the result never made it to storage —
    // the visitor gets nothing to look at, so this needs to be seen.
    await logError("scan", error, { scanId: id });
    return NextResponse.json({ error: "We scanned that site but couldn't save the report. Try again." }, { status: 500 });
  }

  return NextResponse.json({ id });
}
