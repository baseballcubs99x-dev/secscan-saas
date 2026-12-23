import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { saveScan } from "../../../lib/store";
import { POST } from "./route";

// Next.js's ambient types declare NODE_ENV readonly; it's an ordinary
// mutable env var at runtime, so cast past that for this test only.
const env = process.env as Record<string, string | undefined>;

// No NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in this test run,
// so lib/store falls back to its in-memory Map — see lib/store.ts.

async function seedScan(): Promise<string> {
  const id = randomUUID();
  await saveScan(id, { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() });
  return id;
}

function request(id: string): Request {
  return new Request("http://localhost/api/checkout", {
    method: "POST",
    body: JSON.stringify({ id }),
  });
}

test("in production, with no STRIPE_SECRET_KEY, the report stays locked", async () => {
  const original = { NODE_ENV: env.NODE_ENV, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  try {
    delete env.STRIPE_SECRET_KEY;
    env.NODE_ENV = "production";

    const id = await seedScan();
    const res = await POST(request(id));
    const body = await res.json();

    assert.equal(res.status, 503);
    assert.match(body.error, /not configured|unable to unlock/i);
    assert.equal(body.devMode, undefined);
  } finally {
    restore(original);
  }
});

test("outside production, with no STRIPE_SECRET_KEY, dev mode still unlocks", async () => {
  const original = { NODE_ENV: env.NODE_ENV, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  try {
    delete env.STRIPE_SECRET_KEY;
    env.NODE_ENV = "development";

    const id = await seedScan();
    const res = await POST(request(id));
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.devMode, true);
    assert.equal(body.redirectUrl, `/scan/${id}`);
  } finally {
    restore(original);
  }
});

test("with NODE_ENV unset entirely, dev mode still unlocks (fails open only when explicitly non-production)", async () => {
  const original = { NODE_ENV: env.NODE_ENV, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  try {
    delete env.STRIPE_SECRET_KEY;
    delete env.NODE_ENV;

    const id = await seedScan();
    const res = await POST(request(id));
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.devMode, true);
  } finally {
    restore(original);
  }
});

test("with STRIPE_SECRET_KEY set but no STRIPE_PRICE_UNLOCK, fails clearly instead of calling Stripe", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_PRICE_UNLOCK: env.STRIPE_PRICE_UNLOCK };
  try {
    // A syntactically-valid-looking test key: no network call happens before
    // the price-id check, so this never actually reaches Stripe's API.
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    delete env.STRIPE_PRICE_UNLOCK;

    const id = await seedScan();
    const res = await POST(request(id));
    const body = await res.json();

    assert.equal(res.status, 500);
    assert.match(body.error, /STRIPE_PRICE_UNLOCK/);
  } finally {
    if (original.STRIPE_SECRET_KEY === undefined) delete env.STRIPE_SECRET_KEY;
    else env.STRIPE_SECRET_KEY = original.STRIPE_SECRET_KEY;
    if (original.STRIPE_PRICE_UNLOCK === undefined) delete env.STRIPE_PRICE_UNLOCK;
    else env.STRIPE_PRICE_UNLOCK = original.STRIPE_PRICE_UNLOCK;
  }
});

test("missing id is rejected before any lookup", async () => {
  const res = await POST(new Request("http://localhost/api/checkout", { method: "POST", body: "{}" }));
  assert.equal(res.status, 400);
});

test("when getScan throws (e.g. a DB error), logs it and returns 500", async () => {
  const loggedErrors: unknown[] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    loggedErrors.push(args);
  };
  try {
    const res = await POST(request("any-id"), {
      getScan: async () => {
        throw new Error("supabase is down");
      },
    });
    const body = await res.json();

    assert.equal(res.status, 500);
    assert.match(body.error, /couldn't look up/i);
    assert.ok(loggedErrors.length > 0, "expected the failure to be logged somewhere");
  } finally {
    console.error = originalConsoleError;
  }
});

function restore(original: { NODE_ENV: string | undefined; STRIPE_SECRET_KEY: string | undefined }) {
  if (original.NODE_ENV === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = original.NODE_ENV;
  if (original.STRIPE_SECRET_KEY === undefined) delete env.STRIPE_SECRET_KEY;
  else env.STRIPE_SECRET_KEY = original.STRIPE_SECRET_KEY;
}
