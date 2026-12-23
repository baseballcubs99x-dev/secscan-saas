import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpResponse, ScanContext } from "../context";
import { checkClickjacking } from "./clickjacking";

const ORIGIN = "https://app.test";

function setup(headers: Record<string, string>, mode: ScanContext["mode"] = "passive") {
  const page: HttpResponse = {
    url: `${ORIGIN}/`,
    status: 200,
    headers,
    body: "<html></html>",
    truncated: false,
    elapsedMs: 1,
  };
  const ctx: ScanContext = {
    target: new URL(ORIGIN),
    mode,
    page,
    bundles: [],
    http: async () => {
      throw new Error("checkClickjacking must never make a request");
    },
  };
  return ctx;
}

test("reports when neither header is sent", async () => {
  const findings = await checkClickjacking(setup({}));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "no_clickjacking_protection");
  assert.equal(findings[0].category, "other");
  assert.equal(findings[0].subject, `${ORIGIN}/`);
});

test("does not report when X-Frame-Options is sent", async () => {
  const findings = await checkClickjacking(setup({ "x-frame-options": "DENY" }));
  assert.deepEqual(findings, []);
});

test("does not report when CSP has frame-ancestors", async () => {
  const findings = await checkClickjacking(
    setup({ "content-security-policy": "default-src 'self'; frame-ancestors 'none'" }),
  );
  assert.deepEqual(findings, []);
});

test("a CSP with no frame-ancestors still reports", async () => {
  const findings = await checkClickjacking(setup({ "content-security-policy": "default-src 'self'" }));
  assert.equal(findings.length, 1);
});

test("frame-ancestors is matched as a directive, not a substring", async () => {
  const findings = await checkClickjacking(
    setup({ "content-security-policy": "default-src 'self' https://frame-ancestors-example.com" }),
  );
  assert.equal(findings.length, 1);
});

test("runs in passive mode and makes no request", async () => {
  await checkClickjacking(setup({}, "passive"));
});

test("runs in active mode too", async () => {
  const findings = await checkClickjacking(setup({}, "active"));
  assert.equal(findings.length, 1);
});
