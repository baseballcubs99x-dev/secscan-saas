import assert from "node:assert/strict";
import { test } from "node:test";
import { ScanHttpError } from "../context";
import type { HttpRequest, HttpResponse, ScanContext } from "../context";
import { checkCors } from "./cors";

const ORIGIN = "https://app.test";

type Reply = Partial<HttpResponse> | Error;

function setup(reply: (request?: HttpRequest) => Reply, mode: ScanContext["mode"] = "active") {
  const calls: HttpRequest[] = [];
  const response = (r: Partial<HttpResponse> = {}): HttpResponse => ({
    url: `${ORIGIN}/`, status: 200, headers: {}, body: "", truncated: false, elapsedMs: 1, ...r,
  });
  const ctx: ScanContext = {
    target: new URL(ORIGIN),
    mode,
    page: response(),
    bundles: [],
    http: async (_url, request) => {
      if (request) calls.push(request);
      const r = reply(request);
      if (r instanceof Error) throw r;
      return response(r);
    },
  };
  return { ctx, calls };
}

test("passive mode never probes anything", async () => {
  const { ctx, calls } = setup(() => ({}), "passive");
  assert.deepEqual(await checkCors(ctx), []);
  assert.deepEqual(calls, []);
});

test("sends a probe Origin header", async () => {
  const { ctx, calls } = setup(() => ({}));
  await checkCors(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers?.origin, "https://cors-probe.invalid");
});

test("reports when the probe origin is reflected with credentials allowed", async () => {
  const { ctx } = setup(() => ({
    headers: {
      "access-control-allow-origin": "https://cors-probe.invalid",
      "access-control-allow-credentials": "true",
    },
  }));
  const findings = await checkCors(ctx);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "reflected_cors_origin");
  assert.equal(findings[0].category, "other");
});

test("does not report a fixed allow-list origin, even with credentials allowed", async () => {
  const { ctx } = setup(() => ({
    headers: {
      "access-control-allow-origin": "https://real-frontend.test",
      "access-control-allow-credentials": "true",
    },
  }));
  assert.deepEqual(await checkCors(ctx), []);
});

test("does not report a wildcard origin without credentials", async () => {
  const { ctx } = setup(() => ({ headers: { "access-control-allow-origin": "*" } }));
  assert.deepEqual(await checkCors(ctx), []);
});

test("does not report reflection alone, without allow-credentials", async () => {
  const { ctx } = setup(() => ({
    headers: { "access-control-allow-origin": "https://cors-probe.invalid" },
  }));
  assert.deepEqual(await checkCors(ctx), []);
});

test("does not report reflection with allow-credentials false", async () => {
  const { ctx } = setup(() => ({
    headers: {
      "access-control-allow-origin": "https://cors-probe.invalid",
      "access-control-allow-credentials": "false",
    },
  }));
  assert.deepEqual(await checkCors(ctx), []);
});

test("no CORS headers at all: no finding", async () => {
  const { ctx } = setup(() => ({}));
  assert.deepEqual(await checkCors(ctx), []);
});

test("a request error doesn't throw", async () => {
  const { ctx } = setup(() => new ScanHttpError("network", "boom"));
  assert.deepEqual(await checkCors(ctx), []);
});

test("a budget_exhausted error doesn't throw", async () => {
  const { ctx } = setup(() => new ScanHttpError("budget_exhausted", "out of budget"));
  assert.deepEqual(await checkCors(ctx), []);
});

test("doesn't follow redirects, so the probe stays on the scanned site", async () => {
  const { ctx, calls } = setup(() => ({
    status: 302,
    headers: {
      "access-control-allow-origin": "https://cors-probe.invalid",
      "access-control-allow-credentials": "true",
    },
  }));
  assert.deepEqual(await checkCors(ctx), []);
  assert.equal(calls[0].followRedirects, false);
});
