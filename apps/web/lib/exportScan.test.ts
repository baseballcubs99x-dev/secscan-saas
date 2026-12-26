import assert from "node:assert/strict";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { shapeExportedScan } from "./exportScan";

const report = mockReport as ScanReport;
const ME = "user-1";

function row(extra: { unlocked: boolean; verified_by: string | null }) {
  return { id: "scan-1", url: report.url, created_at: "2026-12-23T00:00:00.000Z", report, ...extra };
}

for (const [name, extra] of [
  ["not paid for", { unlocked: false, verified_by: null }],
  ["verified but not paid for", { unlocked: false, verified_by: ME }],
  ["paid for, but nobody proved they own the site", { unlocked: true, verified_by: null }],
  ["paid for, but a different account proved it", { unlocked: true, verified_by: "user-2" }],
] as const) {
  test(`${name}: the export has no finding titles, details or fix prompts`, () => {
    assert.ok(report.findings.length > 0, "fixture must have findings for this test to mean anything");
    const shaped = shapeExportedScan(row(extra), ME);
    const text = JSON.stringify(shaped);
    for (const finding of report.findings) {
      assert.ok(!text.includes(finding.title));
      assert.ok(!text.includes(finding.detail));
      assert.ok(!text.includes(finding.fixPrompt));
    }
    assert.equal((shaped.report as { findings?: unknown }).findings, undefined);
  });
}

test("paid for, and this account proved it owns the site: the full report", () => {
  assert.deepEqual(shapeExportedScan(row({ unlocked: true, verified_by: ME }), ME).report, report);
});
