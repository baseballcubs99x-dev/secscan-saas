import assert from "node:assert/strict";
import { test } from "node:test";
import {
  tryTakeCheckoutSlot,
  tryTakeDeepenSlot,
  tryTakeRescanSlot,
  tryTakeScanSlot,
  visitorKey,
} from "./rateLimit";

// Next.js's ambient types declare NODE_ENV readonly; env is otherwise an
// ordinary mutable object at runtime, so cast past that for this test only.
const env = process.env as Record<string, string | undefined>;

function withLimit(limit: number, run: () => void) {
  const original = env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN;
  try {
    env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN = String(limit);
    run();
  } finally {
    if (original === undefined) delete env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN;
    else env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN = original;
  }
}

test("visitorKey reads the first address in X-Forwarded-For", () => {
  const request = new Request("http://localhost/api/scan", {
    headers: { "x-forwarded-for": "203.0.113.5, 10.0.0.1" },
  });
  assert.equal(visitorKey(request), "203.0.113.5");
});

test("visitorKey falls back to a shared key with no header", () => {
  const request = new Request("http://localhost/api/scan");
  assert.equal(visitorKey(request), "unknown");
});

test("allows a burst up to the limit, then blocks", () => {
  withLimit(3, () => {
    const key = `burst-${Math.random()}`;
    const now = 1_000_000;
    assert.equal(tryTakeScanSlot(key, now), 0);
    assert.equal(tryTakeScanSlot(key, now), 0);
    assert.equal(tryTakeScanSlot(key, now), 0);
    const wait = tryTakeScanSlot(key, now);
    assert.ok(wait > 0, "a 4th request in the same instant should be blocked");
  });
});

test("a slot frees up after the window passes", () => {
  withLimit(1, () => {
    const key = `window-${Math.random()}`;
    const now = 2_000_000;
    assert.equal(tryTakeScanSlot(key, now), 0);
    assert.ok(tryTakeScanSlot(key, now + 100) > 0, "still within the window");
    assert.equal(tryTakeScanSlot(key, now + 60_001), 0, "the window has passed");
  });
});

test("different visitors don't share a budget", () => {
  withLimit(1, () => {
    const now = 3_000_000;
    const a = `visitor-a-${Math.random()}`;
    const b = `visitor-b-${Math.random()}`;
    assert.equal(tryTakeScanSlot(a, now), 0);
    assert.equal(tryTakeScanSlot(b, now), 0, "a different visitor has their own slot");
  });
});

test("an invalid env value falls back to the default of 5", () => {
  withLimit(0, () => {
    const key = `invalid-${Math.random()}`;
    const now = 4_000_000;
    for (let i = 0; i < 5; i++) {
      assert.equal(tryTakeScanSlot(key, now), 0, `request ${i + 1} of the default 5 should pass`);
    }
    assert.ok(tryTakeScanSlot(key, now) > 0);
  });
});

function withEnv(name: string, value: string, run: () => void) {
  const env = process.env as Record<string, string | undefined>;
  const original = env[name];
  try {
    env[name] = value;
    run();
  } finally {
    if (original === undefined) delete env[name];
    else env[name] = original;
  }
}

test("checkout, deepen and rescan each have their own bucket, independent of /api/scan", () => {
  const now = 5_000_000;
  const key = `shared-key-${Math.random()}`;

  // Exhaust the scan bucket for this key...
  withEnv("SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN", "1", () => {
    assert.equal(tryTakeScanSlot(key, now), 0);
    assert.ok(tryTakeScanSlot(key, now) > 0, "scan bucket is now exhausted");
  });

  // ...and the other routes, using the *same* visitor key, are unaffected.
  assert.equal(tryTakeCheckoutSlot(key, now), 0, "checkout has its own budget");
  assert.equal(tryTakeDeepenSlot(key, now), 0, "deepen has its own budget");
  assert.equal(tryTakeRescanSlot(key, now), 0, "rescan has its own budget");
});

test("checkout defaults to 10 requests/minute, moderate enough for a retried payment", () => {
  const key = `checkout-default-${Math.random()}`;
  const now = 6_000_000;
  for (let i = 0; i < 10; i++) {
    assert.equal(tryTakeCheckoutSlot(key, now), 0, `request ${i + 1} of 10 should pass`);
  }
  assert.ok(tryTakeCheckoutSlot(key, now) > 0, "an 11th request in the same minute is blocked");
});

test("deepen defaults to 1 request per 10 minutes, strict because each call is a real 5-minute scan", () => {
  withEnv("DEEPEN_MAX_REQUESTS_PER_VISITOR_PER_10MIN", "", () => {
    const key = `deepen-default-${Math.random()}`;
    const now = 7_000_000;
    assert.equal(tryTakeDeepenSlot(key, now), 0);
    assert.ok(tryTakeDeepenSlot(key, now) > 0, "a second deepen in the same window is blocked");
    assert.ok(
      tryTakeDeepenSlot(key, now + 9 * 60_000) > 0,
      "still blocked at 9 minutes, under the 10-minute window"
    );
    assert.equal(tryTakeDeepenSlot(key, now + 10 * 60_000 + 1), 0, "a slot frees up after 10 minutes");
  });
});

test("rescan defaults to 1 request per 10 minutes, the same strict budget as deepen", () => {
  withEnv("RESCAN_MAX_REQUESTS_PER_VISITOR_PER_10MIN", "", () => {
    const key = `rescan-default-${Math.random()}`;
    const now = 8_000_000;
    assert.equal(tryTakeRescanSlot(key, now), 0);
    assert.ok(tryTakeRescanSlot(key, now) > 0, "a second rescan in the same window is blocked");
  });
});

test("checkout, deepen and rescan limits are each independently tunable by env var", () => {
  withEnv("CHECKOUT_MAX_REQUESTS_PER_VISITOR_PER_MIN", "2", () => {
    const key = `checkout-tuned-${Math.random()}`;
    const now = 9_000_000;
    assert.equal(tryTakeCheckoutSlot(key, now), 0);
    assert.equal(tryTakeCheckoutSlot(key, now), 0);
    assert.ok(tryTakeCheckoutSlot(key, now) > 0, "a 3rd request exceeds the tuned limit of 2");
  });

  withEnv("DEEPEN_MAX_REQUESTS_PER_VISITOR_PER_10MIN", "2", () => {
    const key = `deepen-tuned-${Math.random()}`;
    const now = 9_500_000;
    assert.equal(tryTakeDeepenSlot(key, now), 0);
    assert.equal(tryTakeDeepenSlot(key, now), 0);
    assert.ok(tryTakeDeepenSlot(key, now) > 0, "a 3rd request exceeds the tuned limit of 2");
  });
});
