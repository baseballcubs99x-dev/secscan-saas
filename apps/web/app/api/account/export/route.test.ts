import assert from "node:assert/strict";
import { test } from "node:test";
import { GET } from "./route";

function request(authHeader?: string): Request {
  return new Request("http://localhost/api/account/export", {
    headers: authHeader ? { Authorization: authHeader } : {},
  });
}

test("without an Authorization header, returns 401", async () => {
  const res = await GET(request());
  const body = await res.json();
  assert.equal(res.status, 401);
  assert.match(body.error, /not signed in/i);
});

test("with a malformed Authorization header, returns 401", async () => {
  const res = await GET(request("not-a-bearer-token"));
  assert.equal(res.status, 401);
});
