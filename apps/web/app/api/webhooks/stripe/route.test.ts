import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import Stripe from "stripe";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { getScan, saveScan } from "../../../../lib/store";
import { POST } from "./route";

// Next.js's ambient types declare NODE_ENV readonly; it's an ordinary
// mutable env var at runtime, so cast past that for this test only.
const env = process.env as Record<string, string | undefined>;
const WEBHOOK_SECRET = "whsec_test_secret";

async function seedScan(): Promise<string> {
  const id = randomUUID();
  await saveScan(id, { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() });
  return id;
}

function signedRequest(body: string, secret = WEBHOOK_SECRET): Request {
  // Pure local HMAC, no network call: safe to use in a unit test with a
  // throwaway key.
  const header = Stripe.webhooks.generateTestHeaderString({ payload: body, secret });
  return new Request("http://localhost/api/webhooks/stripe", {
    method: "POST",
    body,
    headers: { "stripe-signature": header },
  });
}

test("without STRIPE_WEBHOOK_SECRET / STRIPE_SECRET_KEY, returns 501", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    delete env.STRIPE_SECRET_KEY;
    delete env.STRIPE_WEBHOOK_SECRET;
    const res = await POST(new Request("http://localhost/api/webhooks/stripe", { method: "POST", body: "{}" }));
    assert.equal(res.status, 501);
  } finally {
    restore(original);
  }
});

test("without a stripe-signature header, returns 400", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const res = await POST(new Request("http://localhost/api/webhooks/stripe", { method: "POST", body: "{}" }));
    assert.equal(res.status, 400);
  } finally {
    restore(original);
  }
});

test("with a signature from the wrong secret, returns 400 and doesn't unlock", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const id = await seedScan();
    const body = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { metadata: { scanId: id } } },
    });

    const res = await POST(signedRequest(body, "whsec_a_different_secret"));
    assert.equal(res.status, 400);

    const record = await getScan(id);
    assert.equal(record?.unlocked, false);
  } finally {
    restore(original);
  }
});

test("a valid checkout.session.completed event unlocks the scan it names", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const id = await seedScan();
    const body = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { metadata: { scanId: id } } },
    });

    const res = await POST(signedRequest(body));
    const json = await res.json();

    assert.equal(res.status, 200);
    assert.equal(json.received, true);
    const record = await getScan(id);
    assert.equal(record?.unlocked, true);
  } finally {
    restore(original);
  }
});

test("checkout.session.completed with payment_status 'unpaid' does not unlock (delayed payment methods settle later)", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const id = await seedScan();
    const body = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { metadata: { scanId: id }, payment_status: "unpaid" } },
    });

    const res = await POST(signedRequest(body));
    assert.equal(res.status, 200);

    const record = await getScan(id);
    assert.equal(record?.unlocked, false);
  } finally {
    restore(original);
  }
});

test("checkout.session.async_payment_succeeded unlocks once a delayed payment clears", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const id = await seedScan();
    const body = JSON.stringify({
      type: "checkout.session.async_payment_succeeded",
      data: { object: { metadata: { scanId: id }, payment_status: "paid" } },
    });

    const res = await POST(signedRequest(body));
    assert.equal(res.status, 200);

    const record = await getScan(id);
    assert.equal(record?.unlocked, true);
  } finally {
    restore(original);
  }
});

test("when unlockScan can't find the scan, returns 500 so Stripe retries instead of swallowing it", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const body = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { metadata: { scanId: randomUUID() }, payment_status: "paid" } },
    });

    const res = await POST(signedRequest(body));
    assert.equal(res.status, 500);
  } finally {
    restore(original);
  }
});

test("an unrelated event type is accepted but doesn't unlock anything", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const id = await seedScan();
    const body = JSON.stringify({ type: "customer.created", data: { object: {} } });

    const res = await POST(signedRequest(body));
    assert.equal(res.status, 200);

    const record = await getScan(id);
    assert.equal(record?.unlocked, false);
  } finally {
    restore(original);
  }
});

test("when unlockScan throws (e.g. a DB error), logs it and returns 500 so Stripe retries", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  const loggedErrors: unknown[] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    loggedErrors.push(args);
  };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const id = await seedScan();
    const body = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { metadata: { scanId: id }, payment_status: "paid" } },
    });

    const res = await POST(signedRequest(body), {
      unlockScan: async () => {
        throw new Error("supabase is down");
      },
    });
    const json = await res.json();

    assert.equal(res.status, 500);
    assert.match(json.error, /unlockScan/);
    assert.ok(loggedErrors.length > 0, "expected the failure to be logged somewhere");

    const record = await getScan(id);
    assert.equal(record?.unlocked, false);
  } finally {
    console.error = originalConsoleError;
    restore(original);
  }
});

function restore(original: { STRIPE_SECRET_KEY: string | undefined; STRIPE_WEBHOOK_SECRET: string | undefined }) {
  if (original.STRIPE_SECRET_KEY === undefined) delete env.STRIPE_SECRET_KEY;
  else env.STRIPE_SECRET_KEY = original.STRIPE_SECRET_KEY;
  if (original.STRIPE_WEBHOOK_SECRET === undefined) delete env.STRIPE_WEBHOOK_SECRET;
  else env.STRIPE_WEBHOOK_SECRET = original.STRIPE_WEBHOOK_SECRET;
}
