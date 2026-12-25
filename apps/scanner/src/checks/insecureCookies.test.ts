import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpResponse, ScanContext } from "../context";
import { checkInsecureCookies } from "./insecureCookies";

const ORIGIN = "https://app.test";

function setup(options: {
  setCookie?: string;
  url?: string;
  extraSetCookie?: string;
}) {
  const page: HttpResponse = {
    url: options.url ?? `${ORIGIN}/`,
    status: 200,
    headers: options.setCookie ? { "set-cookie": options.setCookie } : {},
    body: "<html></html>",
    truncated: false,
    elapsedMs: 1,
  };
  const ctx: ScanContext = {
    target: new URL(ORIGIN),
    mode: "passive",
    page,
    extraPages: options.extraSetCookie
      ? [{ ...page, url: `${ORIGIN}/login`, headers: { "set-cookie": options.extraSetCookie } }]
      : [],
    bundles: [],
    http: async () => {
      throw new Error("checkInsecureCookies must never make a request");
    },
  };
  return ctx;
}

test("reports a session cookie missing HttpOnly as insecure_session_cookie", async () => {
  const findings = await checkInsecureCookies(setup({ setCookie: "session_id=abc123; Secure; Path=/" }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "insecure_session_cookie");
  assert.equal(findings[0].category, "other");
  assert.equal(findings[0].subject, "session_id");
  assert.match(findings[0].detail, /HttpOnly/);
});

test("reports an auth cookie missing Secure on an https page", async () => {
  const findings = await checkInsecureCookies(setup({ setCookie: "auth_token=abc; HttpOnly; Path=/" }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "insecure_session_cookie");
  assert.match(findings[0].detail, /Secure/);
});

test("does not flag Secure on a plain http page", async () => {
  const findings = await checkInsecureCookies(
    setup({ setCookie: "auth_token=abc; HttpOnly; SameSite=Lax", url: "http://app.test/" }),
  );
  assert.deepEqual(findings, []);
});

test("a fully-attributed session cookie is a true negative", async () => {
  const findings = await checkInsecureCookies(
    setup({ setCookie: "session_id=abc123; Secure; HttpOnly; SameSite=Lax; Path=/" }),
  );
  assert.deepEqual(findings, []);
});

test("an analytics cookie missing SameSite only is a low-grade cookie_missing_attributes finding", async () => {
  const findings = await checkInsecureCookies(setup({ setCookie: "_ga=GA1.2.123; Secure; HttpOnly; Path=/" }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "cookie_missing_attributes");
  assert.equal(findings[0].subject, "_ga");
  assert.match(findings[0].detail, /SameSite/);
});

test("a session cookie missing only SameSite is the lower-severity kind too", async () => {
  const findings = await checkInsecureCookies(setup({ setCookie: "session_id=abc; Secure; HttpOnly" }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "cookie_missing_attributes");
});

test("a fully-attributed, non-auth cookie is a true negative", async () => {
  const findings = await checkInsecureCookies(setup({ setCookie: "theme=dark; Secure; HttpOnly; SameSite=Strict" }));
  assert.deepEqual(findings, []);
});

test("no Set-Cookie header at all is a true negative", async () => {
  const findings = await checkInsecureCookies(setup({}));
  assert.deepEqual(findings, []);
});

test("splits several Set-Cookie values joined by the engine, Expires comma included", async () => {
  const header =
    "session_id=abc; Expires=Wed, 09 Jun 2027 10:18:14 GMT; Path=/, _ga=GA1.2.123; Secure; HttpOnly; SameSite=Lax";
  const findings = await checkInsecureCookies(setup({ setCookie: header }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "insecure_session_cookie");
  assert.equal(findings[0].subject, "session_id");
  assert.match(findings[0].detail, /HttpOnly and SameSite/);
});

test("reads cookies from an extra page too, and de-dupes a cookie seen on both", async () => {
  const findings = await checkInsecureCookies(
    setup({ setCookie: "session_id=abc; Secure; HttpOnly; SameSite=Lax", extraSetCookie: "session_id=abc; Secure; HttpOnly; SameSite=Lax" }),
  );
  assert.deepEqual(findings, []);
});

test("a cookie seen only on an extra page is still checked", async () => {
  const findings = await checkInsecureCookies(setup({ extraSetCookie: "auth=xyz" }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "insecure_session_cookie");
  assert.equal(findings[0].location, `${ORIGIN}/login`);
});

test("runs in passive mode and makes no request", async () => {
  await checkInsecureCookies(setup({ setCookie: "auth=xyz" }));
});
