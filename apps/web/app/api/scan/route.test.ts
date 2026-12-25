import assert from "node:assert/strict";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { POST } from "./route";

const fakeRunScan = async () => ({ ...(mockReport as ScanReport), scannedAt: new Date().toISOString() });

function request(body: unknown): Request {
  return new Request("http://localhost/api/scan", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

test("missing url is rejected", async () => {
  const res = await POST(request({}));
  assert.equal(res.status, 400);
});

test("an invalid url is rejected", async () => {
  const res = await POST(request({ url: "not a url" }));
  assert.equal(res.status, 400);
});

test("a url with embedded credentials is rejected", async () => {
  const res = await POST(request({ url: "http://user:pass@example.com" }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error, /username and password/);
});

test("a successful scan saves and returns an id", async () => {
  const res = await POST(request({ url: "http://example.com" }), { runScan: fakeRunScan });
  const body = await res.json();

  assert.equal(res.status, 200);
  assert.equal(typeof body.id, "string");
});

test("when saveScan throws after a successful scan, logs it and returns 500", async () => {
  const loggedErrors: unknown[] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    loggedErrors.push(args);
  };
  try {
    const res = await POST(request({ url: "http://example.com" }), {
      runScan: fakeRunScan,
      saveScan: async () => {
        throw new Error("supabase is down");
      },
    });
    const body = await res.json();

    assert.equal(res.status, 500);
    assert.match(body.error, /couldn't save/i);
    assert.ok(loggedErrors.length > 0, "expected the failure to be logged somewhere");
  } finally {
    console.error = originalConsoleError;
  }
});
