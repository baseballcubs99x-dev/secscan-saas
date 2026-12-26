import assert from "node:assert/strict";
import { test } from "node:test";
import { releaseDeepenSlot, tryTakeDeepenSlot } from "../../../../../lib/rateLimit";
import { POST } from "./route";

function request(ip: string): Request {
  return new Request("http://localhost/api/scan/x/deepen", { method: "POST", headers: { "x-forwarded-for": ip } });
}

test("a request refused before any scan ran doesn't use up the visitor's slot", async () => {
  // Nobody is signed in here, so every call is refused.
  for (let i = 0; i < 3; i++) {
    const res = await POST(request("203.0.113.10"), { params: { id: "x" } });
    assert.equal(res.status, 401);
  }
});

test("a visitor whose deeper scan is running or just ran gets a 429", async () => {
  assert.equal(tryTakeDeepenSlot("203.0.113.11"), 0);
  const res = await POST(request("203.0.113.11"), { params: { id: "x" } });
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);

  releaseDeepenSlot("203.0.113.11");
  assert.equal((await POST(request("203.0.113.11"), { params: { id: "x" } })).status, 401);
});
