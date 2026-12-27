import assert from "node:assert/strict";
import { test } from "node:test";
import { GET } from "./route";

// No NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in this test run,
// so getUserFromRequest can't verify any token — see lib/supabase.ts.

function request(authHeader?: string): Request {
  return new Request("http://localhost/api/admin/metrics", {
    headers: authHeader ? { Authorization: authHeader } : {},
  });
}

test("with no Authorization header, 401 (not signed in)", async () => {
  const res = await GET(request());
  const body = await res.json();

  assert.equal(res.status, 401);
  assert.match(body.error, /not signed in/i);
});

test("with a bearer token but no Supabase configured to verify it, still 401 — never falls through to the data", async () => {
  const res = await GET(request("Bearer some-token"));
  const body = await res.json();

  assert.equal(res.status, 401);
  assert.match(body.error, /not signed in/i);
});
