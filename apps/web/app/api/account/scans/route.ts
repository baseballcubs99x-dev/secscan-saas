import { NextResponse } from "next/server";
import type { ScanReport } from "@secscan/shared/types";
import { getSupabaseAdmin, getUserIdFromRequest } from "../../../../lib/supabase";

export async function GET(request: Request) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 501 });
  }

  const { data, error } = await supabase
    .from("scans")
    .select("id, url, unlocked, created_at, report")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const scans = (data ?? []).map((row) => {
    const report = row.report as ScanReport;
    return {
      id: row.id,
      url: row.url,
      unlocked: row.unlocked,
      createdAt: row.created_at,
      totalFindings: report.summary.totalFindings,
      highestSeverity: report.summary.highestSeverity,
    };
  });

  return NextResponse.json({ scans });
}
