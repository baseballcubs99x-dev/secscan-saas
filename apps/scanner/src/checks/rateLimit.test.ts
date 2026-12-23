import assert from "node:assert/strict";
import { test } from "node:test";
import { ScanHttpError } from "../context";
import type { HttpRequest, HttpResponse, ScanContext, ScanHttpErrorCode } from "../context";
import { checkRateLimit } from "./rateLimit";

const ORIGIN = "https://shop.test";
const JSON_TYPE = { "content-type": "application/json" };

type Answer = Partial<HttpResponse> | Error;

/** What a login handler says to an empty request. */
const rejects: Answer = { status: 400, body: '{"error":"Email and password are required"}' };

function setup(options: {
  page?: string;
  pageUrl?: string;
  bundle?: string;
  mode?: ScanContext["mode"];
  answer?: (attempt: number) => Answer;
}) {
  const calls: { url: string; request?: HttpRequest }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const base = { status: 200, headers: JSON_TYPE, body: "", truncated: false, elapsedMs: 100 };

  const ctx: ScanContext = {
    target: new URL(ORIGIN),
    mode: options.mode ?? "active",
    page: { ...base, url: options.pageUrl ?? `${ORIGIN}/`, body: options.page ?? "" },
    bundles: [{ url: `${ORIGIN}/app.js`, body: options.bundle ?? "" }],
    http: async (url, request) => {
      calls.push({ url, request });
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      const answer = (options.answer ?? (() => rejects))(calls.length);
      if (answer instanceof Error) throw answer;
      return { ...base, url, ...answer };
    },
  };
  return { ctx, calls, maxInFlight: () => maxInFlight };
}

const LOGIN_BUNDLE = 'fetch("/api/login",{method:"POST"})';

test("reports a login route that never throttles, claiming only what was seen", async () => {
  const { ctx, calls, maxInFlight } = setup({ bundle: LOGIN_BUNDLE });
  const findings = await checkRateLimit(ctx);

  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "no_rate_limit");
  assert.equal(findings[0].category, "missing_rate_limit");
  assert.equal(findings[0].subject, "/api/login");
  assert.equal(findings[0].location, `${ORIGIN}/api/login`);
  assert.match(findings[0].detail, /^5 requests in a row were not slowed or blocked\./);
  assert.doesNotMatch(findings[0].detail, /no (?:rate )?limit|unlimited/i);

  assert.equal(calls.length, 5);
  assert.equal(maxInFlight(), 1, "requests must not overlap");
  for (const { request } of calls) {
    assert.equal(request?.method, "POST");
    assert.equal(request?.body, "{}");
    assert.deepEqual(Object.keys(request?.headers ?? {}).sort(), ["accept", "content-type"]);
  }
});

test("passive mode makes no requests", async () => {
  const { ctx, calls } = setup({ bundle: LOGIN_BUNDLE, mode: "passive" });
  assert.deepEqual(await checkRateLimit(ctx), []);
  assert.equal(calls.length, 0);
});

const signs: Record<string, Answer> = {
  "429": { status: 429 },
  "Retry-After": { ...rejects, headers: { ...JSON_TYPE, "retry-after": "30" } },
  "exhausted x-ratelimit-remaining": { ...rejects, headers: { ...JSON_TYPE, "x-ratelimit-remaining": "0" } },
  "exhausted RateLimit": { ...rejects, headers: { ...JSON_TYPE, ratelimit: '"default";r=0;t=30' } },
  "a limit that is not used up yet": { ...rejects, headers: { ...JSON_TYPE, "x-ratelimit-remaining": "95" } },
  slowdown: { ...rejects, elapsedMs: 900 },
  "5xx": { status: 503 },
  "HTML challenge page": { status: 403, headers: { "content-type": "text/html" }, body: "<title>Just a moment...</title>" },
  "challenge header": { ...rejects, headers: { ...JSON_TYPE, "cf-mitigated": "challenge" } },
  "captcha demand": { status: 400, body: '{"error":"Captcha required"}' },
  "lockout message": { status: 400, body: '{"error":"Too many login attempts"}' },
};
for (const [name, answer] of Object.entries(signs)) {
  test(`stops at the first sign of throttling: ${name}`, async () => {
    const { ctx, calls } = setup({ bundle: LOGIN_BUNDLE, answer: (n) => (n === 3 ? answer : rejects) });
    assert.deepEqual(await checkRateLimit(ctx), []);
    assert.equal(calls.length, 3);
  });
}

test("throttling on the fifth request still means no finding", async () => {
  const { ctx, calls } = setup({ bundle: LOGIN_BUNDLE, answer: (n) => (n === 5 ? { status: 429 } : rejects) });
  assert.deepEqual(await checkRateLimit(ctx), []);
  assert.equal(calls.length, 5);
});

test("a slow first answer and small jitter are not a slowdown", async () => {
  const times = [1500, 100, 180, 90, 250];
  const { ctx } = setup({ bundle: LOGIN_BUNDLE, answer: (n) => ({ ...rejects, elapsedMs: times[n - 1] }) });
  assert.equal((await checkRateLimit(ctx)).length, 1);
});

const notEvidence: Record<string, Answer> = {
  "404": { status: 404, body: '{"error":"Not found"}' },
  "405": { status: 405, body: '{"error":"Method not allowed"}' },
  "HTML fallback": { status: 200, headers: { "content-type": "text/html" }, body: "<!doctype html><p>Login error</p>" },
  "HTML without a content type": { status: 200, headers: {}, body: "<!doctype html><p>Login error</p>" },
  redirect: { ...rejects, url: `${ORIGIN}/` },
  "bare 401 from middleware": { status: 401, body: '{"error":"Unauthorized"}' },
  "CSRF rejection": { status: 400, body: '{"error":"Invalid CSRF token"}' },
  "gateway key missing": { status: 401, body: '{"message":"No API key found, login denied"}' },
  "200 that is not a rejection": { status: 200, body: '{"ok":true}' },
  "400 plain text with no hint of a login": { status: 400, headers: { "content-type": "text/plain" }, body: "Bad Request" },
};
for (const [name, answer] of Object.entries(notEvidence)) {
  test(`not evidence, stops after one request: ${name}`, async () => {
    const { ctx, calls } = setup({ bundle: LOGIN_BUNDLE, answer: () => answer });
    assert.deepEqual(await checkRateLimit(ctx), []);
    assert.equal(calls.length, 1);
  });
}

const handlers: Record<string, Answer> = {
  "401 invalid credentials": { status: 401, body: '{"error":"Invalid credentials"}' },
  "422 validation error": { status: 422, body: '{"detail":[{"loc":["body","username"],"msg":"field required"}]}' },
  "generic 400 JSON": { status: 400, body: '{"error":"Bad request"}' },
  "200 with an error": { status: 200, body: '{"success":false,"message":"Wrong password"}' },
};
for (const [name, answer] of Object.entries(handlers)) {
  test(`counts as a login handler: ${name}`, async () => {
    const { ctx } = setup({ bundle: LOGIN_BUNDLE, answer: () => answer });
    assert.equal((await checkRateLimit(ctx)).length, 1);
  });
}

const codes: ScanHttpErrorCode[] = ["budget_exhausted", "robots_disallowed", "timeout", "network", "blocked_address"];
for (const code of codes) {
  test(`no finding when the client refuses or fails: ${code}`, async () => {
    const { ctx, calls } = setup({
      bundle: LOGIN_BUNDLE,
      answer: (n) => (n === 4 ? new ScanHttpError(code, "stub") : rejects),
    });
    assert.deepEqual(await checkRateLimit(ctx), []);
    assert.equal(calls.length, 4);
  });
}

test("never requests excluded or unrelated routes", async () => {
  const paths = [
    "/signup", "/api/auth/sign-up", "/api/register", "/api/auth/register/login", "/login/reset", "/api/password-reset",
    "/forgot-password/login", "/api/auth/magic-link", "/magic/login", "/api/auth/signin/email", "/api/login/otp",
    "/api/otp/login", "/login/one-time-code", "/one-time/login", "/passwordless/login", "/api/auth/logout",
    "/api/auth/signOut", "/logout", "/api/auth/callback/login", "/oauth/login", "/api/auth/session", "/api/auth/verify",
    "/api/login-history", "/blog/how-to-login-safely", "/login.js", "/assets/login.css", "/api/users",
    "/:tenant/login", "/${id}/login", `/${"a1".repeat(30)}/login`,
    "https://other.test/api/login", "//other.test/login", "http://shop.test/login",
  ];
  const { ctx, calls } = setup({
    bundle: paths.map((p) => JSON.stringify(p)).join(","),
    page: paths.map((p) => `<a href="${p}">x</a>`).join(""),
  });
  assert.deepEqual(await checkRateLimit(ctx), []);
  assert.deepEqual(calls, []);
});

test("makes no requests when no login route is referenced", async () => {
  const { ctx, calls } = setup({ page: "<p>Login</p>", bundle: 'fetch("/api/products")' });
  assert.deepEqual(await checkRateLimit(ctx), []);
  assert.equal(calls.length, 0);
});

test("tests only the best of several routes", async () => {
  const { ctx, calls } = setup({
    page: '<a href="/login">Log in</a>',
    bundle: '["/signin","/api/login","/api/auth/login","/api/auth/signup"]',
    answer: () => ({ status: 404 }),
  });
  await checkRateLimit(ctx);
  assert.deepEqual(calls.map((c) => c.url), [`${ORIGIN}/api/auth/login`]);
});

const forms: Record<string, [{ page?: string; bundle?: string; pageUrl?: string }, string]> = {
  "relative form action": [{ page: '<form method=post action="login">' }, "/login"],
  "unquoted attribute": [{ page: "<a href=/login>Log in</a>" }, "/login"],
  "camel case": [{ bundle: "post('/api/auth/signIn')" }, "/api/auth/signIn"],
  "underscore": [{ bundle: '"/users/sign_in"' }, "/users/sign_in"],
  "extension": [{ page: '<form action="/wp-login.php">' }, "/wp-login.php"],
  "query dropped": [{ page: '<a href="/login?next=/cart#top">' }, "/login"],
  "absolute, user info dropped": [{ bundle: '"https://a:b@shop.test/api/login"' }, "/api/login"],
  "JSON-escaped slashes": [{ bundle: String.raw`{"url":"\/api\/login"}` }, "/api/login"],
  "JSON inside a script string": [{ page: String.raw`push("{\"href\":\"/login\"}")` }, "/login"],
};
for (const [name, [options, path]] of Object.entries(forms)) {
  test(`finds a login route: ${name}`, async () => {
    const { ctx, calls } = setup({ ...options, answer: () => ({ status: 404 }) });
    await checkRateLimit(ctx);
    assert.deepEqual(calls.map((c) => c.url), [`${ORIGIN}${path}`]);
  });
}

test("follows the target to its www host but not to another site", async () => {
  const www = setup({ pageUrl: "https://www.shop.test/", bundle: LOGIN_BUNDLE, answer: () => ({ status: 404 }) });
  await checkRateLimit(www.ctx);
  assert.deepEqual(www.calls.map((c) => c.url), ["https://www.shop.test/api/login"]);

  const other = setup({ pageUrl: "https://other.test/", bundle: LOGIN_BUNDLE });
  assert.deepEqual(await checkRateLimit(other.ctx), []);
  assert.equal(other.calls.length, 0);
});
