import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { HttpResponse, ScanContext } from "../context";
import { createHttpClient } from "../http";
import { local } from "../testSupport";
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

const envFile = (body: string, type = "text/plain") =>
  setup((path) =>
    path === "/.env" ? { body, headers: { "content-type": type } } : { status: 404 },
  ).ctx;

test("reads the forms a real .env file takes", async () => {
  for (const body of [
    "# settings\n\nexport DB_URL=postgres://u:p@h/db\r\nNODE_ENV=production\n",
    'PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nabc def\n-----END PRIVATE KEY-----"\nPORT=3000\n',
    "VITE_STRIPE_SECRET=abc\n",
    "A_TOKEN=abc\n".repeat(20_000),
  ]) {
    assert.equal((await checkExposedFiles(envFile(body))).length, 1, body.slice(0, 40));
  }
});

test("does not report ordinary content that has an x = 1 line in it", async () => {
  assert.deepEqual(await checkExposedFiles(envFile("const a = 1;\nstatus = start()\n")), []);
  assert.deepEqual(await checkExposedFiles(envFile("status = start()\n", "text/javascript")), []);
  assert.deepEqual(await checkExposedFiles(envFile("<div>\n<script>\nx = 1\n</script>")), []);
});

test("does not report a file with only public settings or placeholders", async () => {
  assert.deepEqual(await checkExposedFiles(envFile("NODE_ENV=production\nVITE_SITE_NAME=Shop\n")), []);
  assert.deepEqual(await checkExposedFiles(envFile("API_KEY=your-key-here\nDB_URL=\n")), []);
});

test("never sends a probe to a site the scanned one redirects to", async () => {
  const strangerSaw: string[] = [];
  const listen = (handler: http.RequestListener) =>
    new Promise<http.Server>((ready) => {
      const server = http.createServer(handler).listen(0, "127.0.0.1", () => ready(server));
    });
  const port = (server: http.Server) => (server.address() as AddressInfo).port;
  const stranger = await listen((request, response) => {
    strangerSaw.push(request.url!);
    response.end(request.url === "/.env" ? "SECRET=1" : "ref: refs/heads/main");
  });
  const site = await listen((request, response) => {
    response.writeHead(302, { location: `http://stranger.test:${port(stranger)}${request.url}` }).end();
  });
  try {
    const url = `http://mine.test:${port(site)}/`;
    const { ctx } = setup(() => ({}));
    const findings = await checkExposedFiles({
      ...ctx,
      target: new URL(url),
      page: { ...ctx.page, url },
      http: createHttpClient({ ...local(), mode: "active" }),
    });
    assert.deepEqual(findings, []);
    assert.deepEqual(strangerSaw.filter((path) => path !== "/robots.txt"), []);
  } finally {
    for (const server of [site, stranger]) {
      server.closeAllConnections();
      server.close();
    }
  }
});
