import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "./route";

// rescanScan itself (lib/rescanAccess.ts) has its own dependency-injected
// tests; this file only covers what the route adds on top: the per-visitor
// rate limit, which must run — and block — before rescanScan does anything
// (sign-in check, scan lookup, the subscription check, the re-scan itself).
//
// The limit is as strict as deepen's, not scan's: rescanScan re-runs at
// whatever depth the stored report already was, so a re-scan of a
// previously-deepened report is itself a real ~5-minute active scan, not
// the cheap passive case the route's own comment describes.

let visitorCounter = 0;
function nextVisitorIp(): string {
  visitorCounter += 1;
  return `198.51.100.${100 + visitorCounter}`;
}

function request(ip: string): Request {
  return new Request("http://localhost/api/scan/some-id/rescan", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
  });
}

function withLimit(limit: number, run: () => Promise<void>): Promise<void> {
  const env = process.env as Record<string, string | undefined>;
  const original = env.RESCAN_MAX_REQUESTS_PER_VISITOR_PER_10MIN;
  env.RESCAN_MAX_REQUESTS_PER_VISITOR_PER_10MIN = String(limit);
  return run().finally(() => {
    if (original === undefined) delete env.RESCAN_MAX_REQUESTS_PER_VISITOR_PER_10MIN;
    else env.RESCAN_MAX_REQUESTS_PER_VISITOR_PER_10MIN = original;
  });
}

test("the first re-scan request from a visitor passes the limiter (reaches rescanScan, which 401s with no sign-in)", async () => {
  await withLimit(1, async () => {
    const res = await POST(request(nextVisitorIp()), { params: { id: "some-id" } });
    assert.equal(res.status, 401, "blocked by rescanScan's own sign-in check, not the limiter");
  });
});

test("a visitor over the rescan rate limit gets a 429 before rescanScan runs at all", async () => {
  await withLimit(1, async () => {
    const ip = nextVisitorIp();
    const first = await POST(request(ip), { params: { id: "some-id" } });
    assert.equal(first.status, 401, "the first request reaches rescanScan");

    const second = await POST(request(ip), { params: { id: "some-id" } });
    const body = await second.json();
    assert.equal(second.status, 429);
    assert.match(body.error, /too many/i);
    assert.ok(second.headers.get("Retry-After"));
  });
});

test("different visitors don't share the rescan budget", async () => {
  await withLimit(1, async () => {
    const a = await POST(request(nextVisitorIp()), { params: { id: "some-id" } });
    const b = await POST(request(nextVisitorIp()), { params: { id: "some-id" } });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401, "a different visitor isn't blocked by the first one's slot");
  });
});
