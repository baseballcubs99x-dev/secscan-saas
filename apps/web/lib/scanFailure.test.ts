import assert from "node:assert/strict";
import { test } from "node:test";
import { scanFailure } from "./scanFailure";

test("a known failure code maps to its own message/status without logging", async () => {
  const original = console.error;
  let logged = false;
  console.error = () => {
    logged = true;
  };
  try {
    const result = await scanFailure({ code: "timeout" });
    assert.equal(result.status, 422);
    assert.match(result.message, /took too long/);
    assert.equal(logged, false);
  } finally {
    console.error = original;
  }
});

test("an unexpected error is logged and gets the generic message/500", async () => {
  const calls: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };
  try {
    const result = await scanFailure(new Error("scanner exploded"));
    assert.equal(result.status, 500);
    assert.match(result.message, /couldn't scan/i);
    assert.equal(calls.length, 1);
  } finally {
    console.error = original;
  }
});
