import assert from "node:assert/strict";
import { test } from "node:test";
import { practise } from "./practice";

test("a full scan finds every hole in the leaky practice site", async () => {
  const { refusedWithoutProof, report, missed, falseAlarms } = await practise("leaky");
  assert.equal(refusedWithoutProof, true, "no full scan before ownership is proven");
  assert.deepEqual(missed, []);
  assert.deepEqual(falseAlarms, []);
  assert.equal(report.coverage?.complete, true);
});

test("a full scan of the fixed practice site finds nothing", async () => {
  const { refusedWithoutProof, report, requests } = await practise("fixed");
  assert.equal(refusedWithoutProof, true);
  assert.deepEqual(report.findings, []);
  assert.equal(report.coverage?.complete, true);
  // Finding nothing only counts if every check had something to look at.
  for (const seen of [
    "GET /app.js",
    "GET /api/customers",
    "POST /api/auth/login",
    "GET /.git/HEAD",
    "GET /.env",
    "HEAD /rest/v1/users?limit=1",
  ]) {
    assert.ok(requests.includes(seen), `the scan sent ${seen}`);
  }
});
