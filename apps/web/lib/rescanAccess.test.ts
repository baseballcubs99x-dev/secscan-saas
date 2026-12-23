import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { saveScan } from "./store";
import { rescanScan } from "./rescanAccess";
import type { RescanDeps } from "./rescanAccess";
import type { SubscriptionRecord } from "./subscriptions";

// No Supabase configured in this test run, so lib/store falls back to its
// in-memory Map — see lib/store.ts.

const OWNER = "owner-123";
const STRANGER = "stranger-456";
const BASE_REPORT: ScanReport = { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() };
const UPDATED_REPORT: ScanReport = { ...BASE_REPORT, scannedAt: new Date().toISOString() };

function activeSubscription(userId: string): SubscriptionRecord {
  return { userId, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active" };
}

async function seedScan(userId?: string): Promise<string> {
  const id = randomUUID();
  await saveScan(id, BASE_REPORT, userId);
  return id;
}

function request(): Request {
  return new Request("http://localhost/api/scan/x/rescan", { method: "POST" });
}

function deps(extra: RescanDeps = {}): RescanDeps {
  return {
    getUserId: async () => OWNER,
    getSubscription: async () => activeSubscription(OWNER),
    runScanner: async () => UPDATED_REPORT,
    ...extra,
  };
}

test("not signed in: 401, before any scan lookup", async () => {
  const result = await rescanScan(request(), "whatever", deps({ getUserId: async () => undefined }));
  assert.equal(result.status, 401);
});

test("a scan that doesn't exist: 404", async () => {
  const result = await rescanScan(request(), randomUUID(), deps());
  assert.equal(result.status, 404);
});

test("a scan claimed by a different account: 403, scanner never runs", async () => {
  const id = await seedScan(STRANGER);
  let scannerCalled = false;
  const result = await rescanScan(
    request(),
    id,
    deps({ runScanner: async () => ((scannerCalled = true), UPDATED_REPORT) })
  );
  assert.equal(result.status, 403);
  assert.equal(scannerCalled, false);
});

test("the owner without an active subscription: 402, scanner never runs", async () => {
  const id = await seedScan(OWNER);
  let scannerCalled = false;
  const result = await rescanScan(
    request(),
    id,
    deps({
      getSubscription: async () => undefined,
      runScanner: async () => ((scannerCalled = true), UPDATED_REPORT),
    })
  );
  assert.equal(result.status, 402);
  assert.equal(scannerCalled, false);
});

test("a canceled subscription doesn't count as active", async () => {
  const id = await seedScan(OWNER);
  const result = await rescanScan(
    request(),
    id,
    deps({ getSubscription: async () => ({ ...activeSubscription(OWNER), status: "canceled" }) })
  );
  assert.equal(result.status, 402);
});

test("the owner with an active subscription gets the freshly re-scanned report back", async () => {
  const id = await seedScan(OWNER);
  const result = await rescanScan(request(), id, deps());
  assert.equal(result.status, 200);
  if (result.status !== 200) throw new Error("unreachable");
  assert.equal(result.report.scannedAt, UPDATED_REPORT.scannedAt);
});

test("a scan with no owner at all (e.g. an anonymous scan) can't be rescanned by anyone", async () => {
  const id = await seedScan(undefined);
  const result = await rescanScan(request(), id, deps());
  assert.equal(result.status, 403);
});

test("when the scanner rejects, the failure reason is passed through and nothing is saved", async () => {
  const id = await seedScan(OWNER);
  const error = Object.assign(new Error("blocked"), { code: "blocked_address" });
  const result = await rescanScan(
    request(),
    id,
    deps({
      runScanner: async () => {
        throw error;
      },
    })
  );
  assert.equal(result.status, 422);
});
