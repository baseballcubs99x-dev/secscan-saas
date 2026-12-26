import { NextResponse } from "next/server";
import { getSupabaseAdmin, getUserFromRequest } from "../../../../lib/supabase";
import { countByWindow, estimateRevenueUsd, isAdminEmail, type AdminMetrics, type RecentError } from "../../../../lib/admin";

const RECENT_ERRORS_LIMIT = 20;
// Supabase's admin.listUsers() pages; this is enough to get a true count at
// the user volumes this product is at today. Revisit (sum across pages)
// once signups regularly exceed it.
const MAX_USERS_PER_PAGE = 1000;

export async function GET(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  if (!isAdminEmail(user.email)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 501 });
  }

  const [scansResult, subscriptionsResult, usersResult] = await Promise.all([
    supabase.from("scans").select("created_at, unlocked"),
    supabase.from("subscriptions").select("status"),
    supabase.auth.admin.listUsers({ page: 1, perPage: MAX_USERS_PER_PAGE }),
  ]);

  if (scansResult.error) {
    return NextResponse.json({ error: scansResult.error.message }, { status: 500 });
  }
  if (subscriptionsResult.error) {
    return NextResponse.json({ error: subscriptionsResult.error.message }, { status: 500 });
  }
  if (usersResult.error) {
    return NextResponse.json({ error: usersResult.error.message }, { status: 500 });
  }

  const scanRows = scansResult.data ?? [];
  const unlockedReportsCount = scanRows.filter((row) => row.unlocked).length;
  const activeSubscriptionsCount = (subscriptionsResult.data ?? []).filter((row) => row.status === "active").length;

  // supabase/migrations/0008_error_log.sql (PR #34) hasn't landed on every
  // environment yet — fail soft so the rest of the dashboard still loads.
  let recentErrors: RecentError[] = [];
  let errorLogAvailable = true;
  const errorLogResult = await supabase
    .from("error_log")
    .select("id, source, message, created_at")
    .order("created_at", { ascending: false })
    .limit(RECENT_ERRORS_LIMIT);
  if (errorLogResult.error) {
    errorLogAvailable = false;
  } else {
    recentErrors = (errorLogResult.data ?? []).map((row) => ({
      id: row.id,
      source: row.source,
      message: row.message,
      createdAt: row.created_at,
    }));
  }

  const metrics: AdminMetrics = {
    scans: countByWindow(scanRows.map((row) => row.created_at)),
    signups: countByWindow(usersResult.data.users.map((u) => u.created_at)),
    revenue: estimateRevenueUsd(unlockedReportsCount, activeSubscriptionsCount),
    recentErrors,
    errorLogAvailable,
  };

  return NextResponse.json(metrics);
}
