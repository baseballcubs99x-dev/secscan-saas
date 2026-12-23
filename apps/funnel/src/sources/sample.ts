import type { ScanReport } from "@secscan/shared/types";
import mockReport from "@secscan/shared/mock-report.json";
import type { Launch } from "./productHunt";

/** Made-up launches for the dry run. Each one exercises a different path. */
export const sampleLaunches: Launch[] = [
  { name: "Example Launch", url: "https://example-launch.app", contactEmail: "founder@example.com" },
  { name: "Same Founder, New App", url: "https://second-app.example", contactEmail: "Founder@example.com" },
  { name: "No Contact Listed", url: "https://no-contact.example" },
  { name: "Clean App", url: "https://clean.example", contactEmail: "clean@example.com" },
  { name: "Another Launch", url: "https://another-launch.example", contactEmail: "maker@example.net" },
];

/** Stands in for runScan(): the shared mock report, or an empty one for the clean app. */
export async function sampleScan(url: string): Promise<ScanReport> {
  const report = structuredClone(mockReport) as ScanReport;
  report.url = url;
  if (url === "https://clean.example") {
    report.findings = [];
    report.summary = {
      totalFindings: 0,
      categoryCounts: {
        exposed_secret: 0,
        database_exposure: 0,
        missing_auth: 0,
        missing_rate_limit: 0,
        other: 0,
      },
      highestSeverity: null,
    };
  }
  return report;
}
