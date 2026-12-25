import assert from "node:assert/strict";
import { test } from "node:test";
import { countByWindow, estimateRevenueUsd, isAdminEmail } from "./admin";

const env = process.env as Record<string, string | undefined>;

function withAdminEmail(value: string | undefined, fn: () => void) {
  const original = env.ADMIN_EMAIL;
  env.ADMIN_EMAIL = value;
  try {
    fn();
  } finally {
    env.ADMIN_EMAIL = original;
  }
}

test("isAdminEmail matches the configured email, case-insensitively", () => {
  withAdminEmail("jake@example.com", () => {
    assert.equal(isAdminEmail("jake@example.com"), true);
    assert.equal(isAdminEmail("Jake@Example.com"), true);
    assert.equal(isAdminEmail(" jake@example.com "), true);
  });
});

test("isAdminEmail rejects anyone else, including other signed-in users", () => {
  withAdminEmail("jake@example.com", () => {
    assert.equal(isAdminEmail("someone-else@example.com"), false);
    assert.equal(isAdminEmail(null), false);
    assert.equal(isAdminEmail(undefined), false);
  });
});

test("isAdminEmail is false when ADMIN_EMAIL isn't set — fails closed, not open", () => {
  withAdminEmail(undefined, () => {
    assert.equal(isAdminEmail("jake@example.com"), false);
    assert.equal(isAdminEmail(""), false);
  });
});

test("countByWindow buckets total / last24h / last7d correctly", () => {
  const now = new Date("2026-01-08T12:00:00Z");
  const values = [
    "2026-01-08T11:00:00Z", // 1h ago -> in both windows
    "2026-01-07T00:00:00Z", // 36h ago -> in 7d only
    "2025-12-20T00:00:00Z", // 19 days ago -> in neither
  ];

  const result = countByWindow(values, now);

  assert.deepEqual(result, { total: 3, last24h: 1, last7d: 2 });
});

test("countByWindow ignores unparseable timestamps instead of crashing", () => {
  const now = new Date("2026-01-08T12:00:00Z");
  const result = countByWindow(["not-a-date", "2026-01-08T11:00:00Z"], now);

  assert.equal(result.total, 2);
  assert.equal(result.last24h, 1);
});

test("countByWindow on an empty list", () => {
  assert.deepEqual(countByWindow([]), { total: 0, last24h: 0, last7d: 0 });
});

test("estimateRevenueUsd: unlocked reports at $29, active subscriptions at $19/mo, clearly labeled fields", () => {
  const result = estimateRevenueUsd(10, 4);

  assert.deepEqual(result, {
    unlockedReportsCount: 10,
    activeSubscriptionsCount: 4,
    estimateUsd: 10 * 29 + 4 * 19,
  });
});

test("estimateRevenueUsd with no revenue yet", () => {
  assert.equal(estimateRevenueUsd(0, 0).estimateUsd, 0);
});
