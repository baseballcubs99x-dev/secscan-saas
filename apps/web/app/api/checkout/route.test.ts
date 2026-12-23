import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type Stripe from "stripe";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { saveScan } from "../../../lib/store";
import { getSubscriptionForUser } from "../../../lib/subscriptions";
import type { SubscriptionRecord } from "../../../lib/subscriptions";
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

function monthlyRequest(): Request {
  return new Request("http://localhost/api/checkout", {
    method: "POST",
    body: JSON.stringify({ plan: "monthly" }),
  });
}

test("plan=monthly needs no scan id at all", async () => {
  const original = { NODE_ENV: env.NODE_ENV, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  try {
    delete env.STRIPE_SECRET_KEY;
    env.NODE_ENV = "development";

    const res = await POST(monthlyRequest(), { getUserId: async () => "user-123" });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.devMode, true);
    assert.equal(body.redirectUrl, "/account");
  } finally {
    restore(original);
  }
});

test("plan=monthly without sign-in is rejected before Stripe is ever touched", async () => {
  const res = await POST(monthlyRequest(), { getUserId: async () => undefined });
  const body = await res.json();
  assert.equal(res.status, 401);
  assert.match(body.error, /sign in/i);
});

test("plan=monthly in dev mode marks the signed-in user's subscription active", async () => {
  const original = { NODE_ENV: env.NODE_ENV, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  try {
    delete env.STRIPE_SECRET_KEY;
    env.NODE_ENV = "development";

    const res = await POST(monthlyRequest(), { getUserId: async () => "user-456" });
    assert.equal(res.status, 200);

    const subscription = await getSubscriptionForUser("user-456");
    assert.equal(subscription?.status, "active");
  } finally {
    restore(original);
  }
});

test("plan=monthly in production with no STRIPE_SECRET_KEY stays locked, same as plan=once", async () => {
  const original = { NODE_ENV: env.NODE_ENV, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  try {
    delete env.STRIPE_SECRET_KEY;
    env.NODE_ENV = "production";

    const res = await POST(monthlyRequest(), { getUserId: async () => "user-789" });
    const body = await res.json();

    assert.equal(res.status, 503);
    assert.equal(body.devMode, undefined);
  } finally {
    restore(original);
  }
});

function activeSubscription(userId: string): SubscriptionRecord {
  return { userId, stripeCustomerId: "cus_existing", stripeSubscriptionId: "sub_existing", status: "active" };
}

test("plan=monthly in dev mode with an already-active subscription is refused, not double-subscribed", async () => {
  const original = { NODE_ENV: env.NODE_ENV, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  try {
    delete env.STRIPE_SECRET_KEY;
    env.NODE_ENV = "development";

    const res = await POST(monthlyRequest(), {
      getUserId: async () => "user-already-subscribed",
      getSubscription: async () => activeSubscription("user-already-subscribed"),
    });
    const body = await res.json();

    assert.equal(res.status, 409);
    assert.match(body.error, /already have an active/i);
  } finally {
    restore(original);
  }
});

test("plan=monthly in dev mode with a past_due subscription is also refused — a failed-but-retrying payment isn't a free slot", async () => {
  const original = { NODE_ENV: env.NODE_ENV, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  try {
    delete env.STRIPE_SECRET_KEY;
    env.NODE_ENV = "development";

    const res = await POST(monthlyRequest(), {
      getUserId: async () => "user-past-due",
      getSubscription: async () => ({ ...activeSubscription("user-past-due"), status: "past_due" }),
    });
    const body = await res.json();

    assert.equal(res.status, 409);
    assert.match(body.error, /already have an active/i);
  } finally {
    restore(original);
  }
});

test("plan=monthly with Stripe configured and a past_due subscription redirects to the billing portal, not a second checkout", async () => {
  let checkoutCalled = false;
  const fakeStripe = {
    checkout: {
      sessions: {
        create: async () => {
          checkoutCalled = true;
          throw new Error("must not create a second checkout session");
        },
      },
    },
    billingPortal: {
      sessions: {
        create: async (args: Stripe.BillingPortal.SessionCreateParams) =>
          ({ url: `https://billing.stripe.com/fake-session-for-${args.customer}` }) as Stripe.BillingPortal.Session,
      },
    },
  } as unknown as Stripe;

  const res = await POST(monthlyRequest(), {
    getUserId: async () => "user-past-due-2",
    getSubscription: async () => ({ ...activeSubscription("user-past-due-2"), status: "past_due" }),
    getStripeClient: () => fakeStripe,
  });
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.url, "https://billing.stripe.com/fake-session-for-cus_existing");
  assert.equal(checkoutCalled, false);
});

test("plan=monthly with Stripe configured and an already-active subscription redirects to the billing portal instead of creating a second subscription", async () => {
  let checkoutCalled = false;
  let portalArgs: Stripe.BillingPortal.SessionCreateParams | undefined;
  const fakeStripe = {
    checkout: {
      sessions: {
        create: async () => {
          checkoutCalled = true;
          throw new Error("must not create a second checkout session");
        },
      },
    },
    billingPortal: {
      sessions: {
        create: async (args: Stripe.BillingPortal.SessionCreateParams) => {
          portalArgs = args;
          return { url: "https://billing.stripe.com/fake-session" } as Stripe.BillingPortal.Session;
        },
      },
    },
  } as unknown as Stripe;

  const res = await POST(monthlyRequest(), {
    getUserId: async () => "user-already-subscribed-2",
    getSubscription: async () => activeSubscription("user-already-subscribed-2"),
    getStripeClient: () => fakeStripe,
  });
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(body.url, "https://billing.stripe.com/fake-session");
  assert.equal(checkoutCalled, false);
  assert.equal(portalArgs?.customer, "cus_existing");
});

test("plan=monthly reusing a past subscription's Stripe customer id instead of minting a new one", async () => {
  const original = { STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY, STRIPE_PRICE_RESCAN: env.STRIPE_PRICE_RESCAN };
  try {
    env.STRIPE_SECRET_KEY = "sk_test_dummy";
    env.STRIPE_PRICE_RESCAN = "price_dummy";

    let sessionArgs: Stripe.Checkout.SessionCreateParams | undefined;
    const fakeStripe = {
      checkout: {
        sessions: {
          create: async (args: Stripe.Checkout.SessionCreateParams) => {
            sessionArgs = args;
            return { url: "https://checkout.stripe.com/fake-session" } as Stripe.Checkout.Session;
          },
        },
      },
    } as unknown as Stripe;

    const res = await POST(monthlyRequest(), {
      getUserId: async () => "user-resubscribing",
      // A cancelled subscription: not active, so checkout proceeds, but its
      // customer id is still on file and should be reused.
      getSubscription: async () => ({ ...activeSubscription("user-resubscribing"), status: "canceled" }),
      getStripeClient: () => fakeStripe,
    });
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.url, "https://checkout.stripe.com/fake-session");
    assert.equal(sessionArgs?.customer, "cus_existing");
  } finally {
    if (original.STRIPE_SECRET_KEY === undefined) delete env.STRIPE_SECRET_KEY;
    else env.STRIPE_SECRET_KEY = original.STRIPE_SECRET_KEY;
    if (original.STRIPE_PRICE_RESCAN === undefined) delete env.STRIPE_PRICE_RESCAN;
    else env.STRIPE_PRICE_RESCAN = original.STRIPE_PRICE_RESCAN;
  }
});

function restore(original: { NODE_ENV: string | undefined; STRIPE_SECRET_KEY: string | undefined }) {
  if (original.NODE_ENV === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = original.NODE_ENV;
  if (original.STRIPE_SECRET_KEY === undefined) delete env.STRIPE_SECRET_KEY;
  else env.STRIPE_SECRET_KEY = original.STRIPE_SECRET_KEY;
}
