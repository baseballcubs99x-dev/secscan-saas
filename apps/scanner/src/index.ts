import type { ScanReport } from "@secscan/shared/types";
import type { ScanMode } from "./context";
import { scan } from "./engine";

export type { ScanMode } from "./context";

export interface ScanOptions {
  /** Default "passive". Use "active" only for a site whose owner has opted in. */
  mode?: ScanMode;
}

/**
 * Entry point P1 (web) and P3 (funnel) import.
 * Keep this signature stable — it's the contract between all three apps.
 *
 * Rejects when the page can't be read. An empty report means nothing was found
 * in what was read: check `coverage.complete` before calling a site clean.
 */
export async function runScan(url: string, options: ScanOptions = {}): Promise<ScanReport> {
  // Only the mode is passed on: nothing else about the engine is adjustable from outside.
  return scan(url, { mode: options.mode });
}
