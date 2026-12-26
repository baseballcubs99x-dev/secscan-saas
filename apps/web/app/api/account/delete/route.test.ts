import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "./route";

// getUserIdFromRequest (lib/supabase.ts) needs a configured admin client to
// verify a bearer token at all, so without Supabase configured every call
// here resolves to "not signed in" — the same fail-safe the account/scans
// and checkout routes rely on. Exercising the rest of this route (actually
// canceling a subscription, deleting scans, deleting the auth user) needs a
// real Supabase project and Stripe test keys, which this test suite doesn't
// have; it covers the auth gate that every other check sits behind.

function request(authHeader?: string): Request {
  return new Request("http://localhost/api/account/delete", {
    method: "POST",
    headers: authHeader ? { Authorization: authHeader } : {},
  });
}

test("without an Authorization header, returns 401 and does nothing", async () => {
  const res = await POST(request());
  const body = await res.json();
  assert.equal(res.status, 401);
  assert.match(body.error, /not signed in/i);
});

test("with a malformed Authorization header, returns 401", async () => {
  const res = await POST(request("not-a-bearer-token"));
  assert.equal(res.status, 401);
});

test("with a bearer token but no Supabase configured, fails closed (401) rather than deleting anything", async () => {
  const res = await POST(request("Bearer some-token"));
  assert.equal(res.status, 401);
});
