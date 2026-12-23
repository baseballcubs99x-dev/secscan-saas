import { NextResponse } from "next/server";
import type { ScanReport } from "@secscan/shared/types";
import { getSupabaseAdmin, getUserIdFromRequest } from "../../../../lib/supabase";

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
    scans: (scans ?? []).map((row) => ({
      id: row.id,
      url: row.url,
      unlocked: row.unlocked,
      createdAt: row.created_at,
      report: row.report as ScanReport,
    })),
  });
}
