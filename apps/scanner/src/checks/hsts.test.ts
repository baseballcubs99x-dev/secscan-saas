import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpResponse, ScanContext } from "../context";
import { checkHsts } from "./hsts";

function setup(headers: Record<string, string>, url = "https://app.test/") {
  const page: HttpResponse = {
    url,
    status: 200,
    headers,
    body: "<html></html>",
    truncated: false,
    elapsedMs: 1,
  };
  const ctx: ScanContext = {
    target: new URL(url),
    mode: "passive",
    page,
    bundles: [],
    http: async () => {
      throw new Error("checkHsts must never make a request");
    },
  };
  return ctx;
}

test("reports when an https page sends no HSTS header at all", async () => {
  const findings = await checkHsts(setup({}));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "missing_hsts");
  assert.equal(findings[0].category, "other");
  assert.match(findings[0].detail, /no Strict-Transport-Security/);
});

test("does not report when max-age is a year", async () => {
  const findings = await checkHsts(setup({ "strict-transport-security": "max-age=31536000; includeSubDomains" }));
  assert.deepEqual(findings, []);
});

test("does not report at exactly one day", async () => {
  const findings = await checkHsts(setup({ "strict-transport-security": "max-age=86400" }));
  assert.deepEqual(findings, []);
});

test("reports a max-age under a day", async () => {
  const findings = await checkHsts(setup({ "strict-transport-security": "max-age=3600" }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].detail, /max-age=3600/);
});

test("reports max-age=0, which explicitly turns HSTS off", async () => {
  const findings = await checkHsts(setup({ "strict-transport-security": "max-age=0" }));
  assert.equal(findings.length, 1);
});

test("reports a header with no max-age directive at all", async () => {
  const findings = await checkHsts(setup({ "strict-transport-security": "includeSubDomains" }));
  assert.equal(findings.length, 1);
  assert.match(findings[0].detail, /no valid max-age/);
});

test("does not report an http-only site - that's a different, bigger problem", async () => {
  const findings = await checkHsts(setup({}, "http://app.test/"));
  assert.deepEqual(findings, []);
});

test("runs in both modes and makes no request", async () => {
  const ctx = setup({});
  await checkHsts({ ...ctx, mode: "passive" });
  await checkHsts({ ...ctx, mode: "active" });
});

test("does not report an address browsers only ever open over https", async () => {
  for (const url of ["https://my-shop.lovable.app/", "https://shop.dev/", "https://my-shop.pages.dev/"]) {
    assert.deepEqual(await checkHsts(setup({}, url)), [], url);
  }
  assert.equal((await checkHsts(setup({}, "https://app.example.com/"))).length, 1);
});
