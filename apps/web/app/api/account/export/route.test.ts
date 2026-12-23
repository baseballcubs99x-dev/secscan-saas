import assert from "node:assert/strict";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { GET, shapeExportedScan } from "./route";

function request(authHeader?: string): Request {
  return new Request("http://localhost/api/account/export", {
    headers: authHeader ? { Authorization: authHeader } : {},
  });
}

test("without an Authorization header, returns 401", async () => {
  const res = await GET(request());
  const body = await res.json();
  assert.equal(res.status, 401);
  assert.match(body.error, /not signed in/i);
});

test("with a malformed Authorization header, returns 401", async () => {
  const res = await GET(request("not-a-bearer-token"));
  assert.equal(res.status, 401);
});

test("a locked scan's export never contains finding titles, details or fix prompts", () => {
  const report = mockReport as ScanReport;
  assert.ok(report.findings.length > 0, "fixture must have findings for this test to mean anything");

  const shaped = shapeExportedScan({
    id: "scan-1",
    url: report.url,
    unlocked: false,
    created_at: "2026-12-23T00:00:00.000Z",
    report,
  });

  const serialized = JSON.stringify(shaped);
  for (const finding of report.findings) {
    assert.ok(!serialized.includes(finding.title), `locked export leaked finding title "${finding.title}"`);
    assert.ok(!serialized.includes(finding.detail), `locked export leaked finding detail for "${finding.id}"`);
    assert.ok(
      !serialized.includes(finding.fixPrompt),
      `locked export leaked fixPrompt for "${finding.id}"`
    );
  }
  assert.equal((shaped.report as { findings?: unknown }).findings, undefined, "teaser must not carry findings at all");
});

test("an unlocked scan's export keeps the real report, findings included", () => {
  const report = mockReport as ScanReport;
  const shaped = shapeExportedScan({
    id: "scan-2",
    url: report.url,
    unlocked: true,
    created_at: "2026-12-23T00:00:00.000Z",
    report,
  });

  assert.deepEqual(shaped.report, report);
});
