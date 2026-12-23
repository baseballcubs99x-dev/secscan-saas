import { runScan } from "@secscan/scanner";
import type { ScanReport } from "@secscan/shared/types";

/**
 * The only way the funnel scans a site. These owners haven't opted in, so the
 * mode is spelled out instead of relying on the scanner's default. Never pass
 * "active" here: it queries databases, API routes and logins.
 */
export function passiveScan(url: string): Promise<ScanReport> {
  return runScan(url, { mode: "passive" });
}
