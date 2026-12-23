import type { ScanReport } from "@secscan/shared/types";
import { getSupabaseAdmin } from "./supabase";

/**
 * Scan persistence. Uses Supabase (see supabase/migrations/0001_init.sql
 * for the schema) when NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 * are set; otherwise falls back to an in-memory Map so the app still runs
 * for local dev before Supabase is configured.
 */

interface ScanRecord {
  report: ScanReport;
  unlocked: boolean;
  userId?: string;
  ownershipVerified: boolean;
  ownershipVerifiedBy?: string;
}

// --- in-memory fallback -----------------------------------------------
// Next.js dev mode can compile API routes and pages as separate module
// instances; stash the Map on `globalThis` so both see the same data.
const globalForStore = globalThis as unknown as { __secscanScans?: Map<string, ScanRecord> };
const memoryScans = globalForStore.__secscanScans ?? new Map<string, ScanRecord>();
globalForStore.__secscanScans = memoryScans;

// --- public API ---------------------------------------------------------

export async function saveScan(id: string, report: ScanReport, userId?: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase
      .from("scans")
      .insert({ id, url: report.url, report, unlocked: false, user_id: userId ?? null });
    if (error) throw new Error(`saveScan failed: ${error.message}`);
    return;
  }
  memoryScans.set(id, { report, unlocked: false, userId, ownershipVerified: false });
}

export async function getScan(id: string): Promise<ScanRecord | undefined> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("scans")
      .select("report, unlocked, user_id, ownership_verified, ownership_verified_by")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`getScan failed: ${error.message}`);
    if (!data) return undefined;
    return {
      report: data.report as ScanReport,
      unlocked: data.unlocked as boolean,
      userId: (data.user_id as string | null) ?? undefined,
      ownershipVerified: Boolean(data.ownership_verified),
      ownershipVerifiedBy: (data.ownership_verified_by as string | null) ?? undefined,
    };
  }
  return memoryScans.get(id);
}

/** Replaces a scan's report, e.g. after upgrading a passive scan to an active one. */
export async function updateScanReport(id: string, report: ScanReport): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error, count } = await supabase
      .from("scans")
      .update({ report }, { count: "exact" })
      .eq("id", id);
    if (error) throw new Error(`updateScanReport failed: ${error.message}`);
    return (count ?? 0) > 0;
  }
  const record = memoryScans.get(id);
  if (!record) return false;
  record.report = report;
  return true;
}

/**
 * Remembers that this scan's site ownership has been proven, so a customer
 * doesn't need to keep the tag/file/DNS proof live forever to keep seeing
 * their own report — see lib/reportAccess.ts, which calls this once
 * verifyOwnership first succeeds and skips re-checking after.
 *
 * Records *who* verified (`userId`) so the skip-re-check fast path only
 * applies to that same account — a scan's ownership is proven by a person,
 * not by the scan row itself, so a different signed-in account must still
 * pass a real check.
 */
export async function markOwnershipVerified(id: string, userId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error, count } = await supabase
      .from("scans")
      .update({ ownership_verified: true, ownership_verified_by: userId }, { count: "exact" })
      .eq("id", id);
    if (error) throw new Error(`markOwnershipVerified failed: ${error.message}`);
    return (count ?? 0) > 0;
  }
  const record = memoryScans.get(id);
  if (!record) return false;
  record.ownershipVerified = true;
  record.ownershipVerifiedBy = userId;
  return true;
}

export async function unlockScan(id: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error, count } = await supabase
      .from("scans")
      .update({ unlocked: true }, { count: "exact" })
      .eq("id", id);
    if (error) throw new Error(`unlockScan failed: ${error.message}`);
    return (count ?? 0) > 0;
  }
  const record = memoryScans.get(id);
  if (!record) return false;
  record.unlocked = true;
  return true;
}
