import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "./route";

// No url in the body, so a request that gets past the limit stops at 400 and
// never scans anything.
function request(ip: string): Request {
  return new Request("http://localhost/api/scan", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
    body: "{}",
  });
}

test("a visitor over the free scan limit gets a 429 that says when to retry; others aren't affected", async () => {
  const original = process.env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN;
  process.env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN = "2";
  try {
    assert.equal((await POST(request("203.0.113.1"))).status, 400);
    assert.equal((await POST(request("203.0.113.1"))).status, 400);

    const blocked = await POST(request("203.0.113.1"));
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("Retry-After")) > 0);
    assert.ok((await blocked.json()).error);

    assert.equal((await POST(request("203.0.113.2"))).status, 400, "another visitor has their own limit");
  } finally {
    if (original === undefined) delete process.env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN;
    else process.env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN = original;
  }
});
