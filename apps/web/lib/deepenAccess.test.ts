import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { OwnershipError } from "@secscan/scanner";
import { saveScan, unlockScan } from "./store";
import { deepenScan } from "./deepenAccess";
import type { DeepenDeps } from "./deepenAccess";

// No Supabase configured in this test run, so lib/store falls back to its
// in-memory Map — see lib/store.ts.

const OWNER = "owner-123";
const STRANGER = "stranger-456";
const ACTIVE_REPORT: ScanReport = { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() };

async function seedScan(opts: { unlocked: boolean; userId?: string }): Promise<string> {
  const id = randomUUID();
  await saveScan(id, { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() }, opts.userId);
  if (opts.unlocked) {
    const ok = await unlockScan(id);
    assert.ok(ok, "seed scan must unlock");
  }
  return id;
}

function request(): Request {
  return new Request("http://localhost/api/scan/x/deepen", { method: "POST" });
}

function verifiedDeps(extra: DeepenDeps = {}): DeepenDeps {
  return { runVerifiedScan: async () => ACTIVE_REPORT, ...extra };
}

test("an outreach-sourced scan (no userId at all) can be deepened by its signed-in owner", async () => {
  // This is exactly how apps/web/app/api/internal/import-scan/route.ts saves
  // a scan the funnel already ran for a cold-email founder: saveScan(id,
  // report) with no third argument, so userId is undefined, not "nobody's".
  const id = await seedScan({ unlocked: true, userId: undefined });
  const result = await deepenScan(request(), id, verifiedDeps({ getUserId: async () => OWNER }));
  assert.equal(result.status, 200);
});

test("a scan claimed by one account still can't be deepened by a different one", async () => {
  const id = await seedScan({ unlocked: true, userId: OWNER });
  const result = await deepenScan(request(), id, verifiedDeps({ getUserId: async () => STRANGER }));
  assert.equal(result.status, 403);
  if (result.status !== 403) throw new Error("unreachable");
  assert.match(result.error, /isn't on your account/);
});

test("the same account that created the scan can still deepen it", async () => {
  const id = await seedScan({ unlocked: true, userId: OWNER });
  const result = await deepenScan(request(), id, verifiedDeps({ getUserId: async () => OWNER }));
  assert.equal(result.status, 200);
});

test("not signed in: 401, before any scan lookup", async () => {
  const id = await seedScan({ unlocked: true, userId: undefined });
  let looked = false;
  const result = await deepenScan(request(), id, {
    getUserId: async () => undefined,
    getScanById: async () => {
      looked = true;
      return undefined;
    },
  });
  assert.equal(result.status, 401);
  assert.equal(looked, false);
});

test("unclaimed but unpaid: 402, ownership is never even checked", async () => {
  const id = await seedScan({ unlocked: false, userId: undefined });
  let checked = false;
  const result = await deepenScan(request(), id, {
    getUserId: async () => OWNER,
    runVerifiedScan: async () => {
      checked = true;
      return ACTIVE_REPORT;
    },
  });
  assert.equal(result.status, 402);
  assert.equal(checked, false);
});

test("unclaimed, paid, but ownership unproven: 403 with the problems, not a dead end", async () => {
  const id = await seedScan({ unlocked: true, userId: undefined });
  const result = await deepenScan(request(), id, {
    getUserId: async () => STRANGER,
    runVerifiedScan: async () => {
      throw new OwnershipError({
        verified: false,
        host: "example-launch.app",
        problems: { tag: "no tag", file: "no file", dns: "no record" },
      });
    },
  });
  assert.equal(result.status, 403);
  if (result.status !== 403) throw new Error("unreachable");
  assert.ok(result.problems);
});
