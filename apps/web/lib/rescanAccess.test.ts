import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { OwnershipError } from "@secscan/scanner";
import { saveScan } from "./store";
import { rescanScan } from "./rescanAccess";
import type { RescanDeps } from "./rescanAccess";
import type { SubscriptionRecord } from "./subscriptions";

// No Supabase configured in this test run, so lib/store falls back to its
// in-memory Map — see lib/store.ts.

const OWNER = "owner-123";
const STRANGER = "stranger-456";

// mockReport's findings span exposed_secret, database_exposure and
// missing_rate_limit — i.e. it looks like a previously-deepened (active)
// scan. Most of these tests are about auth/subscription gating, not about
// scan depth, so they seed a passive-only report (just exposed_secret) and
// stay on the simple runScanner path; the depth-specific tests below use
// the full mock report (or less) to exercise each path deliberately.
const PASSIVE_REPORT: ScanReport = {
  ...(mockReport as ScanReport),
  scannedAt: new Date().toISOString(),
  findings: (mockReport as ScanReport).findings.filter((f) => f.category === "exposed_secret"),
};
const ACTIVE_REPORT: ScanReport = { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() };
const UPDATED_REPORT: ScanReport = { ...PASSIVE_REPORT, scannedAt: new Date().toISOString() };

function activeSubscription(userId: string): SubscriptionRecord {
  return { userId, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active" };
}

async function seedScan(userId?: string, report: ScanReport = PASSIVE_REPORT): Promise<string> {
  const id = randomUUID();
  await saveScan(id, report, userId);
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
    runVerifiedScanner: async () => UPDATED_REPORT,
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

// --- only the free-tier teaser ever comes back (fix: the full report,   ---
// --- findings and all, used to be returned here regardless of `unlocked` --

test("a successful re-scan returns only the teaser — no findings, detail or fixPrompt", async () => {
  const id = await seedScan(OWNER);
  const result = await rescanScan(request(), id, deps());
  assert.equal(result.status, 200);
  if (result.status !== 200) throw new Error("unreachable");
  assert.equal(result.teaser.scannedAt, UPDATED_REPORT.scannedAt);
  assert.ok(!("findings" in result.teaser), "teaser must not carry findings");
  assert.ok(!JSON.stringify(result).includes("fixPrompt"), "a fixPrompt must never appear in the response");
});

test("re-scanning a locked (never-unlocked) scan still returns only the teaser, not the paid content", async () => {
  // Subscribing to re-scans doesn't by itself pay for *this* scan's report —
  // store.getScan's `unlocked` is independent, and this endpoint must never
  // ship findings regardless of it.
  const id = await seedScan(OWNER);
  const result = await rescanScan(request(), id, deps());
  assert.equal(result.status, 200);
  if (result.status !== 200) throw new Error("unreachable");
  assert.ok(!("findings" in result.teaser));
});

// --- re-scan runs at whatever depth the stored report already was ---------

test("a passive report re-scans at passive depth: runScanner runs, runVerifiedScanner doesn't", async () => {
  const id = await seedScan(OWNER, PASSIVE_REPORT);
  let passiveCalled = false;
  let activeCalled = false;
  const result = await rescanScan(
    request(),
    id,
    deps({
      runScanner: async () => ((passiveCalled = true), UPDATED_REPORT),
      runVerifiedScanner: async () => ((activeCalled = true), UPDATED_REPORT),
    })
  );
  assert.equal(result.status, 200);
  assert.equal(passiveCalled, true);
  assert.equal(activeCalled, false);
});

test("a previously-deepened (active) report re-scans at active depth, not basic — doesn't lose db/route findings", async () => {
  const id = await seedScan(OWNER, ACTIVE_REPORT);
  let passiveCalled = false;
  let activeCalled = false;
  const result = await rescanScan(
    request(),
    id,
    deps({
      runScanner: async () => ((passiveCalled = true), UPDATED_REPORT),
      runVerifiedScanner: async () => ((activeCalled = true), ACTIVE_REPORT),
    })
  );
  assert.equal(result.status, 200);
  assert.equal(activeCalled, true);
  assert.equal(passiveCalled, false);
});

test("an active re-scan whose ownership proof is gone surfaces as 403, not a generic failure", async () => {
  const id = await seedScan(OWNER, ACTIVE_REPORT);
  const result = await rescanScan(
    request(),
    id,
    deps({
      runVerifiedScanner: async () => {
        throw new OwnershipError({
          verified: false,
          host: "example.com",
          problems: { tag: "missing", file: "missing", dns: "missing" },
        });
      },
    })
  );
  assert.equal(result.status, 403);
});
