import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "./route";

// deepenScan itself (lib/deepenAccess.ts) is covered by deepenAccess.test.ts
// with full dependency injection; this file only covers what the route adds
// on top: the per-visitor rate limit, which must run — and block — before
// deepenScan does anything (sign-in check, scan lookup, the scan itself).

let visitorCounter = 0;
function nextVisitorIp(): string {
  visitorCounter += 1;
  return `198.51.100.${visitorCounter}`;
}

function request(ip: string): Request {
  return new Request("http://localhost/api/scan/some-id/deepen", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
  });
}

function withLimit(limit: number, run: () => Promise<void>): Promise<void> {
  const env = process.env as Record<string, string | undefined>;
  const original = env.DEEPEN_MAX_REQUESTS_PER_VISITOR_PER_10MIN;
  env.DEEPEN_MAX_REQUESTS_PER_VISITOR_PER_10MIN = String(limit);
  return run().finally(() => {
    if (original === undefined) delete env.DEEPEN_MAX_REQUESTS_PER_VISITOR_PER_10MIN;
    else env.DEEPEN_MAX_REQUESTS_PER_VISITOR_PER_10MIN = original;
  });
}

test("the first deepen request from a visitor passes the limiter (reaches deepenScan, which 401s with no sign-in)", async () => {
  await withLimit(1, async () => {
    const res = await POST(request(nextVisitorIp()), { params: { id: "some-id" } });
    assert.equal(res.status, 401, "blocked by deepenScan's own sign-in check, not the limiter");
  });
});

test("a visitor over the deepen rate limit gets a 429 before deepenScan runs at all", async () => {
  await withLimit(1, async () => {
    const ip = nextVisitorIp();
    const first = await POST(request(ip), { params: { id: "some-id" } });
    assert.equal(first.status, 401, "the first request reaches deepenScan");

    const second = await POST(request(ip), { params: { id: "some-id" } });
    const body = await second.json();
    assert.equal(second.status, 429);
    assert.match(body.error, /too many/i);
    assert.ok(second.headers.get("Retry-After"));
  });
});

test("different visitors don't share the deepen budget", async () => {
  await withLimit(1, async () => {
    const a = await POST(request(nextVisitorIp()), { params: { id: "some-id" } });
    const b = await POST(request(nextVisitorIp()), { params: { id: "some-id" } });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401, "a different visitor isn't blocked by the first one's slot");
  });
});
