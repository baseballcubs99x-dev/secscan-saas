import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

// Next.js's ambient types declare NODE_ENV readonly; it's an ordinary
// mutable env var at runtime.
const env = process.env as Record<string, string | undefined>;

function policyIn(nodeEnv: string): string {
  const original = env.NODE_ENV;
  env.NODE_ENV = nodeEnv;
  try {
    const response = middleware(new NextRequest("http://localhost/"));
    return response.headers.get("Content-Security-Policy") ?? "";
  } finally {
    if (original === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = original;
  }
}

test("only local development allows eval", () => {
  assert.match(policyIn("development"), /'unsafe-eval'/);
  assert.match(policyIn("production"), /script-src 'self' 'nonce-/);
  assert.doesNotMatch(policyIn("production"), /unsafe-eval/);
});

test("every response gets its own nonce", () => {
  assert.notEqual(policyIn("production"), policyIn("production"));
});
