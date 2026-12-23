import type { ScanReport } from "@secscan/shared/types";

/**
 * Dev-only in-memory store so the scan flow is demoable without Supabase
 * wired up yet. TODO(Jake): replace with a `scans` table in Supabase —
 * same shape (id -> { report, unlocked }) — once auth/accounts are in.
 *
 * NOTE: this resets whenever the dev server restarts. That's fine for now.
 */

interface ScanRecord {
  report: ScanReport;
  unlocked: boolean;
}

// Next.js dev mode can compile API routes and pages as separate module
// instances; stash the Map on `globalThis` so both see the same data.
const globalForStore = globalThis as unknown as { __secscanScans?: Map<string, ScanRecord> };
const scans = globalForStore.__secscanScans ?? new Map<string, ScanRecord>();
globalForStore.__secscanScans = scans;

export function saveScan(id: string, report: ScanReport): void {
  scans.set(id, { report, unlocked: false });
}

export function getScan(id: string): ScanRecord | undefined {
  return scans.get(id);
}

export function unlockScan(id: string): boolean {
  const record = scans.get(id);
  if (!record) return false;
  record.unlocked = true;
  return true;
}
