import assert from "node:assert/strict";
import { test } from "node:test";
import { ScanHttpError } from "../context";
import type { HttpRequest, HttpResponse, ScanContext, ScanMode } from "../context";
import { checkSupabase } from "./supabase";

// Every ref and key here is fake, and keys are joined at runtime so that no
// key-shaped string is committed.
const REF_A = "a".repeat(20);
const REF_B = "b".repeat(20);

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (role: string, ref: string, signature = "fake-signature") =>
  [b64({ alg: "HS256", typ: "JWT" }), b64({ iss: "supabase", ref, role }), signature].join(".");
const publishable = (fill: string) => ["sb", "publishable", fill.repeat(22), "fakefake"].join("_");
const secret = () => ["sb", "secret", "x".repeat(22), "fakefake"].join("_");
const projectUrl = (ref: string) => `https://${ref}.supabase.co`;
const client = (ref: string, key: string) => `createClient("${projectUrl(ref)}","${key}");`;

interface Call {
  url: URL;
  request: HttpRequest;
}
type Reply = Partial<HttpResponse> | ScanHttpError;

const rows = (n: number): Reply => ({
  status: n > 1 ? 206 : 200,
  headers: { "content-range": n > 0 ? `0-0/${n}` : "*/0" },
});
const MISSING: Reply = { status: 404 };
const DENIED: Reply = { status: 401 };

function setup(
  scripts: string[],
  reply: (table: string, call: Call) => Reply = () => rows(3),
  { mode = "active" as ScanMode, html = "" } = {},
) {
  const calls: Call[] = [];
  const response = (url: string, over: Partial<HttpResponse>): HttpResponse => ({
    url,
    status: 200,
    headers: {},
    body: "",
    truncated: false,
    elapsedMs: 1,
    ...over,
  });
  const ctx: ScanContext = {
    target: new URL("https://site.test/"),
    mode,
    page: response("https://site.test/", { body: html }),
    bundles: scripts.map((body, i) => ({ url: `https://site.test/${i}.js`, body })),
    http: async (url, request = {}) => {
      const call = { url: new URL(url), request };
      calls.push(call);
      const result = reply(call.url.pathname.split("/").pop() ?? "", call);
      if (result instanceof ScanHttpError) throw result;
      return response(url, result);
    },
  };
  return { ctx, calls };
}

test("reports a readable table with its count and never the key", async () => {
  const key = jwt("anon", REF_A);
  const { ctx, calls } = setup([client(REF_A, key)], (t) => (t === "users" ? rows(42) : MISSING));
  const findings = await checkSupabase(ctx);

  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "supabase_table_readable");
  assert.equal(findings[0].category, "database_exposure");
  assert.equal(findings[0].subject, "users");
  assert.match(findings[0].detail, /\b42 rows\b/);
  assert.equal(findings[0].location, "https://site.test/0.js");
  assert.ok(!JSON.stringify(findings).includes(key));
  assert.equal(calls.length, 3);
});

test("every request is a count-only HEAD to the project's REST endpoint", async () => {
  const key = jwt("anon", REF_A);
  const { ctx, calls } = setup([client(REF_A, key)]);
  await checkSupabase(ctx);

  assert.deepEqual(
    calls.map((c) => c.url.href),
    ["users", "profiles", "orders"].map((t) => `${projectUrl(REF_A)}/rest/v1/${t}?limit=1`),
  );
  for (const { request } of calls) {
    assert.equal(request.method, "HEAD");
    assert.equal(request.body, undefined);
    assert.deepEqual(request.headers, {
      apikey: key,
      prefer: "count=exact",
      authorization: `Bearer ${key}`,
    });
  }
});

test("a single row, answered with 200, is reported", async () => {
  const { ctx } = setup([client(REF_A, jwt("anon", REF_A))], (t) =>
    t === "orders" ? rows(1) : MISSING,
  );
  const findings = await checkSupabase(ctx);
  assert.deepEqual(findings.map((f) => f.subject), ["orders"]);
  assert.match(findings[0].detail, /\b1 row\b/);
});

test("passive mode makes no requests", async () => {
  const { ctx, calls } = setup([client(REF_A, jwt("anon", REF_A))], undefined, { mode: "passive" });
  assert.deepEqual(await checkSupabase(ctx), []);
  assert.equal(calls.length, 0);
});

const unreported: [string, Reply][] = [
  ["blocked with 401", DENIED],
  ["blocked with 403", { status: 403 }],
  ["empty", rows(0)],
  ["missing", MISSING],
  ["failing with 500", { status: 500 }],
  ["answered without a count", { status: 200, headers: { "content-range": "0-0/*" } }],
  ["answered without Content-Range", { status: 200 }],
  ["denied despite a count", { status: 401, headers: { "content-range": "0-0/5" } }],
  ["answered by another host", { ...rows(5), url: "https://elsewhere.test/" }],
];
for (const [name, reply] of unreported) {
  test(`does not report a table that is ${name}`, async () => {
    const { ctx, calls } = setup([client(REF_A, jwt("anon", REF_A))], () => reply);
    assert.deepEqual(await checkSupabase(ctx), []);
    assert.equal(calls.length, 3);
  });
}

test("never uses a service-role or secret key", async () => {
  const privileged = [jwt("service_role", REF_A), secret()];
  const only = setup(privileged.map((key) => client(REF_A, key)));
  assert.deepEqual(await checkSupabase(only.ctx), []);
  assert.equal(only.calls.length, 0);

  const anon = jwt("anon", REF_A);
  const mixed = setup([...privileged, anon].map((key) => client(REF_A, key)));
  assert.equal((await checkSupabase(mixed.ctx)).length, 3);
  assert.ok(mixed.calls.length > 0);
  for (const { request } of mixed.calls) assert.equal(request.headers?.apikey, anon);
});

test("a publishable key goes in the apikey header only", async () => {
  const key = publishable("p");
  const { ctx, calls } = setup([client(REF_A, key)]);
  assert.equal((await checkSupabase(ctx)).length, 3);
  for (const { request } of calls) {
    assert.deepEqual(request.headers, { apikey: key, prefer: "count=exact" });
  }
});

test("matches each key to its own project", async () => {
  // JWTs are matched by ref, even when written beside the other project's URL.
  const keyA = jwt("anon", REF_A);
  const keyB = jwt("anon", REF_B);
  const { ctx, calls } = setup([client(REF_A, keyB) + client(REF_B, keyA)]);
  const findings = await checkSupabase(ctx);

  assert.equal(findings.length, 6);
  assert.equal(findings.filter((f) => f.detail.includes(REF_B)).length, 3);
  for (const { url, request } of calls) {
    assert.equal(request.headers?.apikey, url.hostname.startsWith(REF_A) ? keyA : keyB);
  }
});

test("matches publishable keys to the closest project URL", async () => {
  const keyA = publishable("p");
  const keyB = publishable("q");
  const { ctx, calls } = setup([client(REF_A, keyA) + " ".repeat(200) + client(REF_B, keyB)]);
  await checkSupabase(ctx);
  assert.equal(calls.length, 6);
  for (const { url, request } of calls) {
    assert.equal(request.headers?.apikey, url.hostname.startsWith(REF_A) ? keyA : keyB);
  }
});

test("a publishable key without a URL beside it needs a single project", async () => {
  const one = setup([publishable("p"), `u="${projectUrl(REF_A)}"`]);
  assert.equal((await checkSupabase(one.ctx)).length, 3);

  const two = setup([publishable("p"), `u="${projectUrl(REF_A)}"`, `u="${projectUrl(REF_B)}"`]);
  await checkSupabase(two.ctx);
  assert.equal(two.calls.length, 0);
});

test("finds a URL and key in the page, with JSON-escaped slashes", async () => {
  const html = `<script>{"url":"https:\\/\\/${REF_A}.supabase.co","k":"${jwt("anon", REF_A)}"}</script>`;
  const { ctx } = setup([], undefined, { html });
  assert.equal((await checkSupabase(ctx)).length, 3);
});

test("only probes https://<ref>.supabase.co", async () => {
  const key = jwt("anon", REF_A);
  const hosts = [
    `http://${REF_A}.supabase.co`,
    `https://${REF_A}.supabase.co.evil.test`,
    `https://${REF_A}.supabase.co@evil.test`,
    `https://${REF_A}.supabase.com`,
    `https://${REF_A}.supabase.co:8443`,
    "https://short.supabase.co",
  ];
  const { ctx, calls } = setup([
    ...hosts.map((host) => `createClient("${host}","${key}")`),
    client(REF_B, jwt("anon", "evil.test/")),
    ["eyJhbGciOi", "eyJub3QganNvbg", "not-a-real-token"].join("."),
  ]);
  assert.deepEqual(await checkSupabase(ctx), []);
  assert.equal(calls.length, 0);
});

const stops: [string, Reply][] = [
  ["429", { status: 429 }],
  ["budget_exhausted", new ScanHttpError("budget_exhausted", "limit")],
];
for (const [name, reply] of stops) {
  test(`stops on ${name} and keeps what is confirmed`, async () => {
    const scripts = [client(REF_A, jwt("anon", REF_A)), client(REF_B, jwt("anon", REF_B))];
    const { ctx, calls } = setup(scripts, (t) => (t === "users" ? rows(7) : reply));
    assert.deepEqual((await checkSupabase(ctx)).map((f) => f.subject), ["users"]);
    assert.equal(calls.length, 2);
  });
}

test("one failed request does not end the check", async () => {
  const { ctx } = setup([client(REF_A, jwt("anon", REF_A))], (t) =>
    t === "users" ? new ScanHttpError("timeout", "slow") : rows(2),
  );
  assert.deepEqual((await checkSupabase(ctx)).map((f) => f.subject), ["profiles", "orders"]);
});

test("tries the next key only when the first is refused for every table", async () => {
  const oldKey = jwt("anon", REF_A);
  const newKey = publishable("p");
  const scripts = [client(REF_A, oldKey) + client(REF_A, newKey)];

  const disabled = setup(scripts, (_t, { request }) =>
    request.headers?.apikey === oldKey ? DENIED : rows(2),
  );
  assert.equal((await checkSupabase(disabled.ctx)).length, 3);
  assert.equal(disabled.calls.length, 6);

  const working = setup(scripts);
  assert.equal((await checkSupabase(working.ctx)).length, 3);
  assert.equal(working.calls.length, 3);
});

test("limits how many projects one page can make it probe", async () => {
  const refs = Array.from({ length: 12 }, (_, i) => `c${String(i).padStart(19, "0")}`);
  const { ctx, calls } = setup(refs.map((ref) => client(ref, jwt("anon", ref))));
  await checkSupabase(ctx);
  assert.equal(calls.length, 15);
});

test("stays fast on a script stuffed with keys and URLs", async () => {
  const { ctx } = setup([
    client(REF_A, publishable("p")).repeat(20_000),
    "eyJ".repeat(500_000),
    `${"eyJabcdefgh.".repeat(100_000)}`,
  ]);
  const start = performance.now();
  assert.equal((await checkSupabase(ctx)).length, 3);
  assert.ok(performance.now() - start < 2_000);
});
