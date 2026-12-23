import type { ScanReport } from "@secscan/shared/types";
import type { ScanMode } from "./context";
import { scan } from "./engine";
import * as ownership from "./ownership";
import type { OwnershipInstructions, OwnershipRequest, OwnershipResult } from "./ownership";

export type { ScanMode } from "./context";
export { OwnershipError } from "./ownership";
export type { OwnershipInstructions, OwnershipRequest, OwnershipResult } from "./ownership";

export interface ScanOptions {
  /** Default "passive". Use "active" only for a site whose owner has opted in: customers go through runVerifiedScan. */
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

// The wrappers below keep the test-only settings out of the package.

/** What a customer publishes to prove a site is theirs. */
export function ownershipInstructions({ url, accountId }: OwnershipRequest): OwnershipInstructions {
  return ownership.ownershipInstructions({ url, accountId });
}

/** Whether the proof is in place now, and if not, why. */
export async function verifyOwnership({ url, accountId }: OwnershipRequest): Promise<OwnershipResult> {
  return ownership.verifyOwnership({ url, accountId });
}

/** The active scan for customers: checks the proof every time, and rejects with an OwnershipError without it. */
export async function runVerifiedScan({ url, accountId }: OwnershipRequest): Promise<ScanReport> {
  return ownership.runVerifiedScan({ url, accountId });
}
