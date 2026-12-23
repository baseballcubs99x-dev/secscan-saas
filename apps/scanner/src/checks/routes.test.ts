import assert from "node:assert/strict";
import { test } from "node:test";
import { ScanHttpError } from "../context";
import type { HttpRequest, HttpResponse, ScanContext } from "../context";
import { checkRoutes, MAX_ROUTE_REQUESTS } from "./routes";

const ORIGIN = "https://app.test";

type Reply = Partial<HttpResponse> | Error;
const json = (value: unknown, extra: Partial<HttpResponse> = {}): Reply => ({
  body: JSON.stringify(value),
  headers: { "content-type": "application/json" },
  ...extra,
});
const USERS = [
  { id: 1, email: "ada@private.test", plan: "gold-plan" },
  { id: 2, email: "bob@private.test", plan: "free-plan" },
];

function setup(script: string, reply: (path: string) => Reply = () => json(USERS), extra: Partial<ScanContext> = {}) {
  const calls: { url: string; request?: HttpRequest }[] = [];
  const response = (url: string, r: Partial<HttpResponse>): HttpResponse => ({
    url, status: 200, headers: {}, body: "", truncated: false, elapsedMs: 1, ...r,
  });
  const ctx: ScanContext = {
    target: new URL(ORIGIN),
    mode: "active",
    page: response(`${ORIGIN}/`, { body: "<html></html>" }),
    bundles: [{ url: `${ORIGIN}/app.js`, body: script }],
    http: async (url, request) => {
      calls.push({ url, request });
      const r = reply(new URL(url).pathname);
      if (r instanceof Error) throw r;
      return response(url, r);
    },
    ...extra,
  };
  return { ctx, calls, paths: () => calls.map((c) => c.url.replace(ORIGIN, "")) };
}

/** Which paths a script leads to, when every route is protected. */
async function requested(script: string, extra?: Partial<ScanContext>) {
  const s = setup(script, () => ({ status: 401 }), extra);
  await checkRoutes(s.ctx);
  return s.paths();
}

test("reports an open route by shape, never by value", async () => {
  const { ctx, calls } = setup('fetch("/api/users")');
  const findings = await checkRoutes(ctx);
  assert.equal(findings.length, 1);
  const [f] = findings;
  assert.equal(f.kind, "unauthenticated_route");
  assert.equal(f.category, "missing_auth");
  assert.equal(f.subject, "/api/users");
  assert.match(f.detail, /list of 2 items with the fields id, email, plan/);
  assert.match(f.detail, /without a login/);
  assert.match(f.detail, /meant to be public/);
  assert.doesNotMatch(JSON.stringify(findings), /ada|bob|private\.test|gold|free-plan/);
  assert.deepEqual(calls, [{ url: `${ORIGIN}/api/users`, request: { method: "GET" } }]);
});

test("passive mode makes no requests", async () => {
  const { ctx, calls } = setup('fetch("/api/users")', undefined, { mode: "passive" });
  assert.deepEqual(await checkRoutes(ctx), []);
  assert.equal(calls.length, 0);
});

test("protected routes and HTML fallbacks are not reported", async () => {
  const replies: Reply[] = [
    json(USERS, { status: 401 }),
    json(USERS, { status: 403 }),
    json(USERS, { status: 201 }),
    { body: "<!doctype html><html><body>[1,2] {\"id\":1}</body></html>" },
    { body: "" },
    { body: "[not json" },
  ];
  for (const reply of replies) {
    const { ctx, calls } = setup('fetch("/api/users")', () => reply);
    assert.deepEqual(await checkRoutes(ctx), []);
    assert.equal(calls.length, 1);
  }
});

test("trivial JSON is not reported", async () => {
  const bodies: unknown[] = [
    null, true, 7, "hello", [], {}, [{}], [null],
    { status: "ok" },
    { status: "ok", uptime: 12.5, checks: { db: "up", redis: { status: "connected", latency: 3 } } },
    { version: "1.2.3", name: "api", environment: "production" },
    { user: null, expires: "2027-01-01" },
    { session: null }, { data: { session: null, user: null }, error: null },
    { authenticated: false, role: "guest" },
    { error: "Unauthorized" }, { error: { code: "x", info: "sign in" }, data: { a: 1 } },
    { success: false, info: "sign in" }, { message: "Not authenticated" }, { detail: "nope" },
    { data: { errors: [{ info: "sign in" }] } },
    { users: [], total: 0, page: 1 }, { data: [], count: 0 },
    { theme: "dark", locale: "en", features: { beta: true, name: "x" } },
    { config: { siteUrl: "https://app.test", publishableKey: "x", darkMode: true } },
    { openapi: "3.0.0", paths: { "/x": { get: 1 } } },
  ];
  for (const body of bodies) {
    const { ctx } = setup('fetch("/api/users")', () => json(body));
    assert.deepEqual(await checkRoutes(ctx), [], JSON.stringify(body));
  }
});

test("data inside envelopes is reported with its own shape", async () => {
  const detail = async (body: unknown, extra?: Partial<HttpResponse>) => {
    const { ctx } = setup('fetch("/api/users")', () => json(body, extra));
    return (await checkRoutes(ctx))[0]?.detail ?? "";
  };
  assert.match(await detail({ data: { users: USERS }, total: 2, error: null }), /list of 2 items with the fields id, email, plan/);
  assert.match(await detail({ success: true, user: { id: 5, email: "ada@private.test" } }), /object with the fields id, email/);
  assert.match(await detail([1, 2, 3]), /list of 3 items\./);
});

test("map keys that could be data are counted, not named", async () => {
  const body = {
    "ada@private.test": { plan: "gold" },
    bob: { plan: "free" },
    u_8f3k2: "x9",
    label: "y",
  };
  const { ctx } = setup('fetch("/api/users")', () => json(body));
  const [f] = await checkRoutes(ctx);
  assert.match(f.detail, /object with the fields label and 3 more/);
  assert.doesNotMatch(f.detail, /ada|bob|8f3k2|gold/);
});

test("a list cut at the size cap is still recognised", async () => {
  const full = JSON.stringify({ users: [...USERS, { id: 3, email: "a \"b\", {[c", plan: "z" }] });
  for (let cut = full.indexOf("},") + 1; cut < full.length; cut++) {
    const { ctx } = setup('fetch("/api/users")', () => ({ body: full.slice(0, cut), truncated: true }));
    const [f] = await checkRoutes(ctx);
    assert.match(f?.detail ?? "", /at least [123] items? with the fields id, email, plan/, `cut at ${cut}`);
  }
});

test("hostile nesting does not crash the check", async () => {
  const { ctx } = setup('fetch("/api/users")', () => ({ body: "[".repeat(50_000) + "1" + "]".repeat(50_000) }));
  assert.deepEqual(await checkRoutes(ctx), []);
});

test("finds paths in the page, scripts, escaped JSON and absolute URLs", async () => {
  const page: HttpResponse = {
    url: `${ORIGIN}/`, status: 200, headers: {}, truncated: false, elapsedMs: 1,
    body: '<a href="/api/a">x</a><script>push("{\\"u\\":\\"/api/b\\"}")</script>',
  };
  assert.deepEqual(
    await requested(`x="https:\\/\\/app.test\\/api\\/c";y='/api/d?page='+n;z=\`/api/e?q=\${q}\`;fetch("/api/a")`, { page }),
    ["/api/a", "/api/b", "/api/c", "/api/d", "/api/e"],
  );
});

test("skips other origins, unresolved paths and non-routes", async () => {
  const scripts = [
    'fetch("https://other.test/api/users")',
    'fetch("//other.test/api/users")',
    'fetch("http://app.test/api/users")',
    "fetch(`/api/users/${id}`)",
    "fetch(`/api/users/${f(\"x\")}`)",
    'fetch("/api/users/"+id)',
    'fetch("/api/users/".concat(id))',
    'fetch(base+"/api/users")',
    'fetch("".concat(base,"/api/users"))',
    "fetch(`${base}/api/users`)",
    'r="/api/users/:id"', 'r="/api/users/[id]"', 'r="/api/(.*)"', 'r="/api/users/{id}"',
    'p.startsWith("/api/users")',
    `fetch("/api/${"/".repeat(100_000)}x")`,
    'fetch("/api/")', 'fetch("/api/../users")', 'fetch("/apiary/users")',
    `fetch("/api/files/${"a1b2".repeat(8)}")`,
  ];
  for (const script of scripts) assert.deepEqual(await requested(script), [], script);
});

test("skips routes where a GET might do something", async () => {
  const names = [
    "auth/logout", "auth/log-out", "auth/signOut", "users/delete", "deleteUser", "deleteuser", "webhook",
    "webhooks/stripe", "stripe-webhook", "cron/daily", "send-email", "sendEmail", "checkout", "unsubscribe",
    "auth/callback/google", "run", "jobs/start", "revalidate", "generate-image", "reset-password", "user/new",
    "%64elete", "users?action=delete",
  ];
  for (const name of names) assert.deepEqual(await requested(`fetch("/api/${name}")`), [], name);
});

test("skips routes only ever called with another method", async () => {
  const writes = [
    'fetch("/api/orders",{headers:{a:"b"},method:"POST"})',
    'fetch("/api/orders",{method:m})',
    'axios.post("/api/orders",x)',
    'request({method:"PUT",url:"/api/orders"})',
    '<form action="/api/orders" method="post">',
    '<form method="post" action="/api/orders">',
  ];
  for (const script of writes) assert.deepEqual(await requested(script), [], script);
  assert.deepEqual(await requested(`${writes[0]};fetch("/api/orders")`), ["/api/orders"]);
  assert.deepEqual(await requested('fetch("/api/orders",{method:"GET"})'), ["/api/orders"]);
  assert.deepEqual(await requested('fetch("/api/orders");fetch("/x",{method:"POST"})'), ["/api/orders"]);
});

test("asks a fixed number of routes once each, sensitive names first", async () => {
  const names = ["health", "posts", "tags", "orders", "users", "admin/stats", "faq", "users", "users/"];
  const paths = await requested(names.map((n) => `fetch("/api/${n}")`).join(";"));
  assert.deepEqual(await requested('fetch("/api/subscribers")'), ["/api/subscribers"]);
  assert.equal(paths.length, MAX_ROUTE_REQUESTS);
  assert.deepEqual(paths, ["/api/admin/stats", "/api/users", "/api/orders", "/api/posts", "/api/tags"]);
});

const THREE = 'fetch("/api/admin");fetch("/api/users");fetch("/api/orders")';

test("stops on 429 or a spent budget and keeps what is confirmed", async () => {
  for (const stop of [{ status: 429 }, new ScanHttpError("budget_exhausted", "limit")]) {
    const s = setup(THREE, (path) => (path === "/api/users" ? stop : json(USERS)));
    assert.deepEqual((await checkRoutes(s.ctx)).map((f) => f.subject), ["/api/admin"]);
    assert.deepEqual(s.paths(), ["/api/admin", "/api/users"]);
  }
});

test("carries on after a route that is refused or fails", async () => {
  for (const code of ["timeout", "network", "robots_disallowed", "blocked_address"] as const) {
    const s = setup(THREE, (path) => (path === "/api/admin" ? new ScanHttpError(code, "x") : json(USERS)));
    assert.deepEqual((await checkRoutes(s.ctx)).map((f) => f.subject), ["/api/users", "/api/orders"]);
  }
});

test("ignores an answer from another origin", async () => {
  const { ctx } = setup('fetch("/api/users")', () => json(USERS, { url: "https://other.test/api/users" }));
  assert.deepEqual(await checkRoutes(ctx), []);
});

test("follows the page to www, but not to another site", async () => {
  const at = (url: string) => {
    const s = setup('fetch("/api/users")');
    s.ctx.page.url = url;
    return s;
  };
  const www = at("https://www.app.test/");
  assert.equal((await checkRoutes(www.ctx)).length, 1);
  assert.equal(www.calls[0].url, "https://www.app.test/api/users");
  const other = at("https://other.test/");
  assert.deepEqual(await checkRoutes(other.ctx), []);
  assert.equal(other.calls.length, 0);
});
