import assert from "node:assert/strict";
import { test } from "node:test";
import { isProductionEnv } from "./env";

// Next.js's ambient types declare NODE_ENV readonly; it's an ordinary
// mutable env var at runtime, so cast past that for this test only.
const env = process.env as Record<string, string | undefined>;

test("isProductionEnv is true only when NODE_ENV is exactly 'production'", () => {
  const original = env.NODE_ENV;
  try {
    env.NODE_ENV = "production";
    assert.equal(isProductionEnv(), true);

    env.NODE_ENV = "development";
    assert.equal(isProductionEnv(), false);

    env.NODE_ENV = "test";
    assert.equal(isProductionEnv(), false);

    delete env.NODE_ENV;
    assert.equal(isProductionEnv(), false);
  } finally {
    if (original === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = original;
  }
});
