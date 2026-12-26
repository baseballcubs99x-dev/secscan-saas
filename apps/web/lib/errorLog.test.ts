import assert from "node:assert/strict";
import { test } from "node:test";
import { logError } from "./errorLog";

// No NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in this test run,
// so getSupabaseAdmin() returns null and logError falls back to console.error
// — see lib/supabase.ts.

test("without Supabase configured, falls back to console.error and never throws", async () => {
  const calls: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };
  try {
    await logError("test-source", new Error("boom"), { scanId: "abc" });
  } finally {
    console.error = original;
  }

  assert.equal(calls.length, 1);
  assert.match(String(calls[0][0]), /\[test-source\]/);
  assert.equal(calls[0][1], "boom");
});

test("accepts a non-Error value without throwing", async () => {
  const original = console.error;
  console.error = () => {};
  try {
    await assert.doesNotReject(() => logError("test-source", "a plain string failure"));
  } finally {
    console.error = original;
  }
});
