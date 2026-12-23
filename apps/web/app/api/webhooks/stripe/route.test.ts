import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import Stripe from "stripe";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { getScan, saveScan } from "../../../../lib/store";
import { getSubscriptionForUser } from "../../../../lib/subscriptions";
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

// These tests simulate in-order delivery: Stripe's canonical current state
// (what route.ts now fetches via retrieveSubscription, see the out-of-order
// test below) matches whatever this event's own payload says.
function retrieveMatchingEvent(body: string) {
  const object = JSON.parse(body).data.object;
  return async (_stripe: Stripe, _id: string) => object as Stripe.Subscription;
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

test("customer.subscription.created marks the user's subscription active", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const body = JSON.stringify({
      type: "customer.subscription.created",
      data: {
        object: {
          id: "sub_abc",
          customer: "cus_abc",
          status: "active",
          metadata: { userId: "user-sub-1" },
        },
      },
    });

    const res = await POST(signedRequest(body), { retrieveSubscription: retrieveMatchingEvent(body) });
    assert.equal(res.status, 200);

    const subscription = await getSubscriptionForUser("user-sub-1");
    assert.equal(subscription?.status, "active");
    assert.equal(subscription?.stripeCustomerId, "cus_abc");
  } finally {
    restore(original);
  }
});

test("customer.subscription.updated to past_due replaces the same row rather than adding one", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const created = JSON.stringify({
      type: "customer.subscription.created",
      data: { object: { id: "sub_xyz", customer: "cus_xyz", status: "active", metadata: { userId: "user-sub-2" } } },
    });
    await POST(signedRequest(created), { retrieveSubscription: retrieveMatchingEvent(created) });

    const updated = JSON.stringify({
      type: "customer.subscription.updated",
      data: { object: { id: "sub_xyz", customer: "cus_xyz", status: "past_due", metadata: { userId: "user-sub-2" } } },
    });
    const res = await POST(signedRequest(updated), { retrieveSubscription: retrieveMatchingEvent(updated) });
    assert.equal(res.status, 200);

    const subscription = await getSubscriptionForUser("user-sub-2");
    assert.equal(subscription?.status, "past_due");
  } finally {
    restore(original);
  }
});

test("customer.subscription.deleted cancels the subscription", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const created = JSON.stringify({
      type: "customer.subscription.created",
      data: { object: { id: "sub_del", customer: "cus_del", status: "active", metadata: { userId: "user-sub-3" } } },
    });
    await POST(signedRequest(created), { retrieveSubscription: retrieveMatchingEvent(created) });

    const deleted = JSON.stringify({
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_del", customer: "cus_del", status: "canceled", metadata: { userId: "user-sub-3" } } },
    });
    const res = await POST(signedRequest(deleted), { retrieveSubscription: retrieveMatchingEvent(deleted) });
    assert.equal(res.status, 200);

    const subscription = await getSubscriptionForUser("user-sub-3");
    assert.equal(subscription?.status, "canceled");
  } finally {
    restore(original);
  }
});

test("a subscription event with no userId metadata is accepted but recorded nowhere", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const body = JSON.stringify({
      type: "customer.subscription.created",
      data: { object: { id: "sub_no_meta", customer: "cus_no_meta", status: "active", metadata: {} } },
    });

    const res = await POST(signedRequest(body));
    assert.equal(res.status, 200);
    // No assertion possible on "nowhere" beyond not throwing — there's no
    // userId to look it up by, which is the point of this test.
  } finally {
    restore(original);
  }
});

test("a late, out-of-order 'created' event doesn't reactivate a subscription Stripe already cancelled", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;

    // The event's own payload claims "active" — e.g. redelivered, or just
    // slow to arrive — but Stripe's current canonical record (what
    // retrieveSubscription fetches) already shows it cancelled.
    const body = JSON.stringify({
      type: "customer.subscription.created",
      data: { object: { id: "sub_late", customer: "cus_late", status: "active", metadata: { userId: "user-sub-late" } } },
    });

    const res = await POST(signedRequest(body), {
      retrieveSubscription: async () =>
        ({
          id: "sub_late",
          customer: "cus_late",
          status: "canceled",
          metadata: { userId: "user-sub-late" },
        }) as unknown as Stripe.Subscription,
    });
    assert.equal(res.status, 200);

    const subscription = await getSubscriptionForUser("user-sub-late");
    assert.equal(subscription?.status, "canceled");
  } finally {
    restore(original);
  }
});

test("when retrieving the current subscription fails, the event's own object is used as a fallback", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;

    const body = JSON.stringify({
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_fallback", customer: "cus_fallback", status: "canceled", metadata: { userId: "user-sub-fallback" } } },
    });

    const res = await POST(signedRequest(body), {
      retrieveSubscription: async () => {
        throw new Error("network error reaching Stripe");
      },
    });
    assert.equal(res.status, 200);

    const subscription = await getSubscriptionForUser("user-sub-fallback");
    assert.equal(subscription?.status, "canceled");
  } finally {
    restore(original);
  }
});

function restore(original: { STRIPE_SECRET_KEY: string | undefined; STRIPE_WEBHOOK_SECRET: string | undefined }) {
  if (original.STRIPE_SECRET_KEY === undefined) delete env.STRIPE_SECRET_KEY;
  else env.STRIPE_SECRET_KEY = original.STRIPE_SECRET_KEY;
  if (original.STRIPE_WEBHOOK_SECRET === undefined) delete env.STRIPE_WEBHOOK_SECRET;
  else env.STRIPE_WEBHOOK_SECRET = original.STRIPE_WEBHOOK_SECRET;
}
