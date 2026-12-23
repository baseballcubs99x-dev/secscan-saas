import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import type { ScanReport } from "@secscan/shared/types";
import mockReport from "@secscan/shared/mock-report.json";
import { saveScan } from "../../../lib/store";
import { getUserIdFromRequest } from "../../../lib/supabase";

// TODO(Jake, once Jaden's checks land): swap this for
//   import { runScan } from "@secscan/scanner";
//   const report = await runScan(url);
// Same ScanReport shape either way — nothing else on this route changes.
async function fakeScan(url: string): Promise<ScanReport> {
  return {
    ...(mockReport as ScanReport),
    url,
    scannedAt: new Date().toISOString(),
  };
}

export async function POST(request: Request) {
  const { url } = await request.json();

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

  const report = await fakeScan(parsed.toString());
  const id = randomUUID();
  // Tagging with the signed-in user (if any) is optional — scanning never
  // requires an account; this just lets /account show it in history later.
  const userId = await getUserIdFromRequest(request);
  await saveScan(id, report, userId);

  return NextResponse.json({ id });
}
