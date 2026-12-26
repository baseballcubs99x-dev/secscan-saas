import { toTeaser, type ScanReport } from "@secscan/shared/types";

interface ScanRow {
  id: string;
  url: string;
  unlocked: boolean;
  verified_by: string | null;
  created_at: string;
  report: unknown;
}

/**
 * Shapes one scan row for the account's data export. The full findings follow
 * the same rule as the report page (lib/reportAccess.ts): paid for, and this
 * account proved it controls the site. Otherwise the export would let anyone
 * who pays read another site's exposed keys. Any other scan gets the same
 * teaser the scan page shows.
 */
export function shapeExportedScan(row: ScanRow, userId: string) {
  const report = row.report as ScanReport;
  return {
    id: row.id,
    url: row.url,
    unlocked: row.unlocked,
    createdAt: row.created_at,
    report: row.unlocked && row.verified_by === userId ? report : toTeaser(report),
  };
}
