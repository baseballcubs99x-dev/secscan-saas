import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { getScan, saveScan, unlockScan, recordOwnershipVerified } from "./store";
import { getUnlockedReport } from "./reportAccess";
import type { ReportAccessDeps } from "./reportAccess";

// No NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in this test run,
// so lib/store falls back to its in-memory Map — see lib/store.ts.

const OWNER = "owner-123";
const STRANGER = "stranger-456";

async function seedScan(opts: { unlocked: boolean; verifiedBy?: string } = { unlocked: true }): Promise<string> {
  const id = randomUUID();
  await saveScan(id, { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() });
  if (opts.unlocked) {
    const ok = await unlockScan(id);
    assert.ok(ok, "seed scan must unlock");
  }
  if (opts.verifiedBy) {
    const ok = await recordOwnershipVerified(id, opts.verifiedBy);
    assert.ok(ok, "seed scan must record who verified it");
  }
  return id;
}

function request(): Request {
  return new Request("http://localhost/api/scan/x/report", { method: "POST" });
}

function depsFor(userId: string | undefined, verified: boolean): ReportAccessDeps {
  return {
    getUserId: async () => userId,
    verifyOwnership: async ({ accountId, url }) =>
      verified
        ? { verified: true, host: new URL(url).hostname, method: "tag" }
        : {
            verified: false,
            host: new URL(url).hostname,
            problems: { tag: `${accountId} hasn't added the tag`, file: "no file", dns: "no record" },
          },
  };
}

test("not signed in: 401, even for a paid scan", async () => {
  const id = await seedScan({ unlocked: true });
  const result = await getUnlockedReport(request(), id, depsFor(undefined, true));
  assert.equal(result.status, 401);
});

test("signed in, but the scan was never paid for: 402, ownership is never even checked", async () => {
  const id = await seedScan({ unlocked: false });
  let checked = false;
  const result = await getUnlockedReport(request(), id, {
    getUserId: async () => OWNER,
    verifyOwnership: async () => {
      checked = true;
      return { verified: true, host: "example.com", method: "tag" };
    },
  });
  assert.equal(result.status, 402);
  assert.equal(checked, false, "payment is checked before we ever call verifyOwnership");
});

test("paid but ownership unverified: the stranger who paid cannot see detail or fixPrompt", async () => {
  const id = await seedScan({ unlocked: true });
  const result = await getUnlockedReport(request(), id, depsFor(STRANGER, false));
  assert.equal(result.status, 403);
  if (result.status !== 403) throw new Error("unreachable");
  assert.match(result.error, /isn't proven/);
  assert.ok(result.problems.tag && result.problems.file && result.problems.dns);
  assert.ok(!("report" in result));
});

test("paid and ownership verified: the real owner sees the full report, and it's remembered", async () => {
  const id = await seedScan({ unlocked: true });
  let remembered: { scanId: string; userId: string } | undefined;
  const result = await getUnlockedReport(request(), id, {
    ...depsFor(OWNER, true),
    recordOwnershipVerified: async (scanId, userId) => {
      remembered = { scanId, userId };
      return true;
    },
  });
  assert.equal(result.status, 200);
  if (result.status !== 200) throw new Error("unreachable");
  for (const finding of result.report.findings) {
    assert.ok(finding.detail);
    assert.ok(finding.fixPrompt);
  }
  assert.deepEqual(remembered, { scanId: id, userId: OWNER }, "a successful verification must be persisted against the verifying account");
});

test("once verified, later views by the same account skip verifyOwnership entirely — removing the proof doesn't revoke access", async () => {
  const id = await seedScan({ unlocked: true, verifiedBy: OWNER });
  let checked = false;
  const result = await getUnlockedReport(request(), id, {
    getUserId: async () => OWNER,
    verifyOwnership: async () => {
      checked = true;
      // Simulates the owner having taken the tag/file/DNS record down since.
      return { verified: false, host: "example-launch.app", problems: { tag: "", file: "", dns: "" } };
    },
  });
  assert.equal(result.status, 200);
  assert.equal(checked, false, "a remembered verification is never re-checked live");
});

test("a stranger retries after someone else verifies: still 403, never 200", async () => {
  // Repro: stranger opens (403) -> owner proves (200) -> same stranger
  // retries. verifiedBy is bound to OWNER, so a bare "was this ever
  // verified" check must not let STRANGER through on retry.
  const id = await seedScan({ unlocked: true, verifiedBy: OWNER });
  let checked = false;
  const result = await getUnlockedReport(request(), id, {
    getUserId: async () => STRANGER,
    verifyOwnership: async ({ url }) => {
      checked = true;
      return {
        verified: false,
        host: new URL(url).hostname,
        problems: { tag: `${STRANGER} hasn't added the tag`, file: "no file", dns: "no record" },
      };
    },
  });
  assert.equal(result.status, 403);
  if (result.status !== 403) throw new Error("unreachable");
  assert.ok(!("report" in result));
  assert.equal(checked, true, "a different caller is re-checked live, not waved through on someone else's record");
});

test("a misconfigured ownership check (e.g. SCANNER_OWNERSHIP_SECRET unset) fails clearly, never throws", async () => {
  const id = await seedScan({ unlocked: true });
  const result = await getUnlockedReport(request(), id, {
    getUserId: async () => OWNER,
    verifyOwnership: async () => {
      throw new Error("Set SCANNER_OWNERSHIP_SECRET to at least 32 random characters.");
    },
  });
  assert.equal(result.status, 500);
  if (result.status !== 500) throw new Error("unreachable");
  assert.ok(result.error);
});

test("verifyOwnership is asked about the scan's own url, never one the caller supplies", async () => {
  const id = await seedScan({ unlocked: true });
  const seen: string[] = [];
  await getUnlockedReport(request(), id, {
    getUserId: async () => OWNER,
    verifyOwnership: async ({ url }) => {
      seen.push(url);
      return { verified: true, host: new URL(url).hostname, method: "tag" };
    },
    recordOwnershipVerified: async () => true,
  });
  assert.deepEqual(seen, [(mockReport as ScanReport).url]);
});

test("unknown scan id: 404, before any ownership check", async () => {
  let checked = false;
  const result = await getUnlockedReport(request(), randomUUID(), {
    getUserId: async () => OWNER,
    verifyOwnership: async () => {
      checked = true;
      return { verified: true, host: "example.com", method: "tag" };
    },
  });
  assert.equal(result.status, 404);
  assert.equal(checked, false);
});

test("proving ownership adds a scan made before signing in to that account's history", async () => {
  const id = await seedScan({ unlocked: true });
  assert.equal((await getScan(id))?.userId, undefined);

  await getUnlockedReport(request(), id, depsFor(STRANGER, false));
  assert.equal((await getScan(id))?.userId, undefined, "opening the report without proof doesn't claim it");

  assert.equal((await getUnlockedReport(request(), id, depsFor(OWNER, true))).status, 200);
  assert.equal((await getScan(id))?.userId, OWNER);
});

test("proving ownership never takes a scan out of another account's history", async () => {
  const id = randomUUID();
  await saveScan(id, { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() }, STRANGER);
  await unlockScan(id);
  assert.equal((await getUnlockedReport(request(), id, depsFor(OWNER, true))).status, 200);
  assert.equal((await getScan(id))?.userId, STRANGER);
});
