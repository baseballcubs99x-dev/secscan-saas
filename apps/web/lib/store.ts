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
  // The account id that proved ownership, not just whether *anyone* did —
  // see lib/reportAccess.ts, which compares this to the current caller.
  verifiedBy?: string;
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
  memoryScans.set(id, { report, unlocked: false, userId });
}

export async function getScan(id: string): Promise<ScanRecord | undefined> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("scans")
      .select("report, unlocked, user_id, verified_by")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`getScan failed: ${error.message}`);
    if (!data) return undefined;
    return {
      report: data.report as ScanReport,
      unlocked: data.unlocked as boolean,
      userId: (data.user_id as string | null) ?? undefined,
      verifiedBy: (data.verified_by as string | null) ?? undefined,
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
 * Remembers *which account* proved this scan's site ownership, so that
 * account doesn't need to keep the tag/file/DNS proof live forever to keep
 * seeing their own report — see lib/reportAccess.ts, which calls this once
 * verifyOwnership first succeeds and compares `verifiedBy` to the caller
 * on every later request, rather than treating "verified at all" as
 * verified for everyone.
 *
 * Also puts the scan in that account's history if it isn't in anyone's yet:
 * most people scan and pay before they have an account, and would otherwise
 * see "No scans yet" right after buying a report.
 */
export async function recordOwnershipVerified(id: string, userId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error, count } = await supabase
      .from("scans")
      .update({ verified_by: userId }, { count: "exact" })
      .eq("id", id);
    if (error) throw new Error(`recordOwnershipVerified failed: ${error.message}`);
    const { error: claimError } = await supabase
      .from("scans")
      .update({ user_id: userId })
      .eq("id", id)
      .is("user_id", null);
    // Only the history is affected, so don't keep them from their report.
    if (claimError) console.error("[store] couldn't add the scan to the account:", claimError.message);
    return (count ?? 0) > 0;
  }
  const record = memoryScans.get(id);
  if (!record) return false;
  record.verifiedBy = userId;
  record.userId ??= userId;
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
