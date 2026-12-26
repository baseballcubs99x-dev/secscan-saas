import { NextResponse } from "next/server";
import { randomUUID, timingSafeEqual } from "crypto";
import type { ScanReport } from "@secscan/shared/types";
import { saveScan } from "../../../../lib/store";

/** Constant-time string compare: a naive `!==` leaks the secret one byte at a time via response timing. */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * Answers the open question on apps/funnel's PR #1: how the funnel saves a
 * scan it already ran, so its outreach email can link to /scan/<id>.
 *
 * This is a separate, auth-gated route rather than extending the public
 * /api/scan — that one is meant for an anonymous founder submitting their
 * own URL from the landing page. This one lets a trusted internal service
 * (the funnel) register a report it already computed, without a browser
 * or a second re-scan of the same URL.
 *
 * Auth: a shared secret header, not a public endpoint. Set
 * FUNNEL_INTERNAL_SECRET to the same value in both apps/web and
 * apps/funnel's .env.
 */
export async function POST(request: Request) {
  const secret = process.env.FUNNEL_INTERNAL_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "FUNNEL_INTERNAL_SECRET not configured on apps/web" },
      { status: 501 }
    );
  }
  const provided = request.headers.get("x-internal-secret");
  if (!provided || !safeEqual(provided, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const report = body?.report as ScanReport | undefined;

  if (!report || typeof report.url !== "string" || !Array.isArray(report.findings)) {
    return NextResponse.json({ error: "Missing or invalid report" }, { status: 400 });
  }

  const id = randomUUID();
  await saveScan(id, report);

  return NextResponse.json({ id, reportLink: `/scan/${id}` });
}
