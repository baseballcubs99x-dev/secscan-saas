import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpResponse, ScanContext } from "../context";
import { checkExposedFiles } from "./exposedFiles";

const ORIGIN = "https://app.test";

type Reply = Partial<HttpResponse> | Error;

function setup(reply: (path: string) => Reply, mode: ScanContext["mode"] = "active") {
  const requested: string[] = [];
  const response = (url: string, r: Partial<HttpResponse>): HttpResponse => ({
    url, status: 200, headers: {}, body: "", truncated: false, elapsedMs: 1, ...r,
  });
  const ctx: ScanContext = {
    target: new URL(ORIGIN),
    mode,
    page: response(`${ORIGIN}/`, { body: "<html></html>" }),
    bundles: [],
    http: async (url) => {
      const path = new URL(url).pathname;
      requested.push(path);
      const r = reply(path);
      if (r instanceof Error) throw r;
      return response(url, r);
    },
  };
  return { ctx, requested };
}

test("passive mode never probes anything", async () => {
  const { ctx, requested } = setup(() => ({ status: 404 }), "passive");
  assert.deepEqual(await checkExposedFiles(ctx), []);
  assert.deepEqual(requested, []);
});

test("reports a real .git/HEAD, with the ref: form", async () => {
  const { ctx } = setup((path) =>
    path === "/.git/HEAD" ? { body: "ref: refs/heads/main\n" } : { status: 404 },
  );
  const findings = await checkExposedFiles(ctx);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "exposed_git_directory");
  assert.equal(findings[0].category, "other");
});

test("reports a real .git/HEAD, with the detached-SHA form", async () => {
  const { ctx } = setup((path) =>
    path === "/.git/HEAD" ? { body: "a".repeat(40) + "\n" } : { status: 404 },
  );
  const findings = await checkExposedFiles(ctx);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "exposed_git_directory");
});

test("does not report a custom 404 page that answers everything with 200", async () => {
  const { ctx } = setup(() => ({ body: "<html><body>Not found</body></html>" }));
  assert.deepEqual(await checkExposedFiles(ctx), []);
});

test("does not report a real 404", async () => {
  const { ctx } = setup(() => ({ status: 404, body: "ref: refs/heads/main" }));
  assert.deepEqual(await checkExposedFiles(ctx), []);
});

test("reports a real .env file", async () => {
  const { ctx } = setup((path) =>
    path === "/.env" ? { body: "DATABASE_URL=postgres://user:pass@host/db\nSTRIPE_KEY=sk_live_abc\n" } : { status: 404 },
  );
  const findings = await checkExposedFiles(ctx);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "exposed_env_file");
  assert.equal(findings[0].category, "other");
});

test("does not report an HTML page served at /.env by a catch-all route", async () => {
  const { ctx } = setup((path) =>
    path === "/.env" ? { body: "<!DOCTYPE html><html>App shell</html>" } : { status: 404 },
  );
  assert.deepEqual(await checkExposedFiles(ctx), []);
});

test("can report both at once", async () => {
  const { ctx } = setup((path) => {
    if (path === "/.git/HEAD") return { body: "ref: refs/heads/main" };
    if (path === "/.env") return { body: "SECRET=1" };
    return { status: 404 };
  });
  const findings = await checkExposedFiles(ctx);
  assert.equal(findings.length, 2);
});

test("stops after a budget_exhausted error on the first probe", async () => {
  const { ScanHttpError } = await import("../context");
  const { ctx, requested } = setup((path) => {
    if (path === "/.git/HEAD") return new ScanHttpError("budget_exhausted", "out of budget");
    return { status: 404 };
  });
  assert.deepEqual(await checkExposedFiles(ctx), []);
  assert.deepEqual(requested, ["/.git/HEAD"]);
});

test("a non-budget error on one probe doesn't stop the other", async () => {
  const { ScanHttpError } = await import("../context");
  const { ctx } = setup((path) => {
    if (path === "/.git/HEAD") return new ScanHttpError("network", "boom");
    if (path === "/.env") return { body: "SECRET=1" };
    return { status: 404 };
  });
  const findings = await checkExposedFiles(ctx);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "exposed_env_file");
});
