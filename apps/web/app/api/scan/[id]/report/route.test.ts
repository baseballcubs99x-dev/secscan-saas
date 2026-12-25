import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { saveScan, unlockScan } from "../../../../../lib/store";
import { POST } from "./route";

// No Supabase configured in this test run, so getUserIdFromRequest always
// resolves to undefined (no Authorization header is ever actually valid) —
// this route's own job is to turn that into the right status code and
// shape; lib/reportAccess.test.ts covers the gating logic itself.

function request(): Request {
  return new Request("http://localhost/api/scan/x/report", { method: "POST" });
}

test("with no way to identify the caller, the route refuses with 401, not a dead end", async () => {
  const id = randomUUID();
  await saveScan(id, { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() });
  await unlockScan(id);

  const res = await POST(request(), { params: { id } });
  const body = await res.json();

  assert.equal(res.status, 401);
  assert.ok(body.error);
  assert.ok(!("report" in body), "a 401 must never carry the report");
});
