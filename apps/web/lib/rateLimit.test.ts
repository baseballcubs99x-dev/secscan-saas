import assert from "node:assert/strict";
import { test } from "node:test";
import { tryTakeScanSlot, visitorKey } from "./rateLimit";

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
