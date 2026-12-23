import { NextResponse } from "next/server";
import { toTeaser, type ScanReport } from "@secscan/shared/types";
import { getSupabaseAdmin, getUserIdFromRequest } from "../../../../lib/supabase";

/**
 * Shapes one scan row for export. Paying $29 unlocks a scan's findings
 * (title, detail, fixPrompt) — exporting "your own data" must not be a free
 * side door around that paywall. A locked scan gets the same teaser the
 * scan page shows (summary only, see toTeaser in @secscan/shared/types);
 * only an unlocked scan's real report goes out.
 */
export function shapeExportedScan(row: { id: string; url: string; unlocked: boolean; created_at: string; report: unknown }) {
  const report = row.report as ScanReport;
  return {
    id: row.id,
    url: row.url,
    unlocked: row.unlocked,
    createdAt: row.created_at,
    report: row.unlocked ? report : toTeaser(report),
  };
}

/** Lets a signed-in user download their own account info + scan history as JSON. */
export async function GET(request: Request) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 501 });
  }

  const [{ data: user, error: userError }, { data: scans, error: scansError }] = await Promise.all([
    supabase.auth.admin.getUserById(userId),
    supabase
      .from("scans")
      .select("id, url, unlocked, created_at, report")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
  ]);

  if (userError) {
    return NextResponse.json({ error: userError.message }, { status: 500 });
  }
  if (scansError) {
    return NextResponse.json({ error: scansError.message }, { status: 500 });
  }

  return NextResponse.json({
    account: {
      id: userId,
      email: user?.user?.email ?? null,
      createdAt: user?.user?.created_at ?? null,
    },
    scans: (scans ?? []).map(shapeExportedScan),
  });
}
