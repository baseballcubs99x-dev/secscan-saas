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
      .select("report, unlocked, user_id")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`getScan failed: ${error.message}`);
    if (!data) return undefined;
    return {
      report: data.report as ScanReport,
      unlocked: data.unlocked as boolean,
      userId: (data.user_id as string | null) ?? undefined,
    };
  }
  return memoryScans.get(id);
}

/** Replaces a scan's stored report, e.g. after a manual re-scan picks up changes on the site. */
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
