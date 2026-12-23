import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Finding } from "@secscan/shared/types";
import type { Check, RawFinding, ScanContext } from "./context";
import { scan } from "./engine";
import { runScan } from "./index";
import { DomainLimiter } from "./http";
import { html, js, local, redirectTo, serve } from "./testSupport";
import type { Routes } from "./testSupport";

const raw = (subject: string): RawFinding => ({ kind: "generic_secret", category: "exposed_secret", subject, detail: "ab****" });
const finds = (subject: string): Check => async () => [raw(subject)];
const fails: Check = async () => {
  throw new Error("planted-detail");
};
const score = (found: RawFinding[]): Finding[] =>
  found.map((f, i) => ({ id: `${f.subject}:${i}`, category: f.category, severity: i ? "low" : "high", title: f.subject, detail: f.detail, fixPrompt: "" }));

test("runScan can't be pointed at this machine, whatever is passed", async (t) => {
  const server = await serve(t, { "*": html("secret") });
  const sneaky = { allowAddresses: ["127.0.0.1"], http: { allowAddresses: ["127.0.0.1"] } } as object;
  for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
    await assert.rejects(runScan(`http://${host}:${server.port}/`, sneaky), { code: "blocked_address" });
  }
  assert.deepEqual(server.requests, []);
});

test("bad addresses and unreachable sites reject instead of reporting nothing", async (t) => {
  await assert.rejects(runScan("not a url"), /valid web address/);
  await assert.rejects(runScan("file:///etc/passwd"), /Only http and https/);
  await assert.rejects(runScan("https://user:planted@site.test/"), (error: Error) => !error.message.includes("planted"));

  const http = local();
  await assert.rejects(scan("http://nowhere.invalid/", { http }), { code: "network" });
  await assert.rejects(scan("http://site.test:1/", { http }), { code: "network" });
  const closed = await serve(t, { "/robots.txt": "User-agent: *\nDisallow: /" });
  await assert.rejects(scan(`http://site.test:${closed.port}/`, { http }), { code: "robots_disallowed" });
});

test("one failing check doesn't lose the others, and its error isn't logged", async (t) => {
  const warnings: string[] = [];
  t.mock.method(console, "warn", (line: string) => warnings.push(line));
  const server = await serve(t, { "/": html("hi") });
  const url = `http://site.test:${server.port}/`;
  const report = await scan(url, { http: local(), score, checks: [["one", finds("a")], ["two", fails], ["three", finds("b")]] });

  assert.equal(report.url, url);
  assert.deepEqual(report.findings.map((f) => f.title), ["a", "b"]);
  assert.equal(report.summary.totalFindings, 2);
  assert.equal(report.summary.categoryCounts.exposed_secret, 2);
  assert.equal(report.summary.highestSeverity, "high");
  assert.equal(warnings.length, 1);
  assert.equal(report.coverage?.complete, false);
  assert.match(warnings[0], /two check failed/);
  assert.doesNotMatch(warnings[0], /planted-detail/);
});

test("the report says whether the whole site was read", async (t) => {
  t.mock.method(console, "warn", () => {});
  const names = Array.from({ length: 13 }, (_, i) => `/s${i}.js`);
  const server = await serve(t, {
    "/": html(names.map((name) => `<script src="${name}"></script>`).join("")),
    ...Object.fromEntries(names.map((name) => [name, js("ok()")])),
  });
  const coverageAt = async (limit: number) => {
    const http = { ...local(), limiter: new DomainLimiter(() => limit) };
    return (await scan(`http://site.test:${server.port}/`, { http })).coverage;
  };
  assert.deepEqual(await coverageAt(10), { complete: false, pagesChecked: 1, scriptsFound: 13, scriptsChecked: 8 });
  assert.deepEqual(await coverageAt(30), { complete: true, pagesChecked: 1, scriptsFound: 13, scriptsChecked: 13 });
});

test("rejects when no check could run", async (t) => {
  t.mock.method(console, "warn", () => {});
  const server = await serve(t, { "/": html("hi") });
  await assert.rejects(scan(`http://site.test:${server.port}/`, { http: local(), checks: [["one", fails]] }), /every check failed/);
});

test("the mode reaches the checks and defaults to passive", async (t) => {
  const server = await serve(t, { "/": html("hi") });
  const seen: string[] = [];
  const spy: Check = async (ctx: ScanContext) => {
    seen.push(ctx.mode);
    return [];
  };
  for (const mode of [undefined, "active", "nonsense" as "active"] as const) {
    await scan(`http://site.test:${server.port}/`, { mode, http: local(), checks: [["spy", spy]] });
  }
  assert.deepEqual(seen, ["passive", "active", "passive"]);
});

test("an active scan doesn't follow a redirect to someone else's site", async (t) => {
  const other = await serve(t, { "/": html("other") });
  const server = await serve(t, { "/": redirectTo(`http://other.test:${other.port}/`) });
  const url = `http://site.test:${server.port}/`;
  let ran = 0;
  const checks: [string, Check][] = [["spy", async () => (ran++, [])]];
  await assert.rejects(scan(url, { mode: "active", http: local(), checks }), /redirects to other\.test/);
  assert.equal(ran, 0);
  await scan(url, { http: local(), checks });
  assert.equal(ran, 1);
});

// --------------------------------------------- end to end, with real checks

// Joined at runtime so no key-shaped string is ever committed. All made up.
const FAKE_STRIPE = ["sk", "live", "51Fak3T3stOnlyQw7Rz9Lm2Xv4Bn8"].join("_");
const FAKE_AWS = ["AK", "IA", "FAK3T3STQZ7WX2LM"].join("").toUpperCase();

function fixtureSite(): Routes {
  return {
    "/robots.txt": "User-agent: *\nDisallow: /admin",
    "/": html(`<!doctype html><title>Launch</title>
      <script>window.config = { aws: "${FAKE_AWS}" }</script>
      <script type="module" src="/assets/index-a1b2.js"></script>`),
    "/assets/index-a1b2.js": js(`
      const stripe = "${FAKE_STRIPE}";
      fetch("/api/users"); fetch("/api/private");
      fetch("/api/auth/login", { method: "POST", body: "{}" });`),
    "/api/users": { headers: { "content-type": "application/json" }, body: JSON.stringify([{ id: 1, email: "ada@site.test" }, { id: 2, email: "bob@site.test" }]) },
    "/api/private": { status: 401, headers: { "content-type": "application/json" }, body: `{"error":"sign in"}` },
    "/api/auth/login": { status: 401, headers: { "content-type": "application/json" }, body: `{"error":"wrong password"}` },
  };
}

/** Skips only while a file is still the placeholder from the base branch, never because a check found nothing. */
function placeholders(...files: string[]): string | false {
  const left = files.filter((file) => /\/\*\* ?(\n \* )?TODO/.test(readFileSync(new URL(file, import.meta.url), "utf8")));
  return left.length > 0 && `still a placeholder: ${left.join(", ")}`;
}

test("end to end, passive: finds the planted keys and never repeats them",
  { skip: placeholders("checks/secrets.ts", "scoring.ts") },
  async (t) => {
    const server = await serve(t, fixtureSite());
    const report = await scan(`http://fixture.test:${server.port}/`, { http: local() });
    assert.ok(report.summary.categoryCounts.exposed_secret >= 2);
    assert.equal(report.summary.totalFindings, report.findings.length);
    const text = JSON.stringify(report);
    for (const key of [FAKE_STRIPE, FAKE_AWS]) assert.ok(!text.includes(key), "a raw key reached the report");
    assert.deepEqual(server.requests.sort(), ["GET /", "GET /assets/index-a1b2.js", "GET /robots.txt"]);
  });

test("end to end, active: also reports the open route and the unlimited login",
  { skip: placeholders("checks/secrets.ts", "checks/supabase.ts", "checks/routes.ts", "checks/rateLimit.ts", "scoring.ts") },
  async (t) => {
    const server = await serve(t, fixtureSite());
    const report = await scan(`http://fixture.test:${server.port}/`, { mode: "active", http: local() });
    assert.ok(report.summary.categoryCounts.exposed_secret >= 2);
    assert.ok(report.summary.categoryCounts.missing_auth >= 1);
    assert.ok(report.summary.categoryCounts.missing_rate_limit >= 1);
    assert.doesNotMatch(JSON.stringify(report), /ada@site\.test/);
  });

test("end to end, wiring: the fixture's scripts reach the check in both modes", async (t) => {
  const server = await serve(t, fixtureSite());
  for (const mode of ["passive", "active"] as const) {
    let text = "";
    const reads: Check = async (ctx) => {
      text = ctx.bundles.map((bundle) => bundle.body).join("\n");
      return [];
    };
    await scan(`http://fixture.test:${server.port}/`, { mode, http: local(), checks: [["reads", reads]] });
    assert.ok(text.includes(FAKE_STRIPE) && text.includes(FAKE_AWS));
  }
});

test("end to end: a key only on a linked page is found, and located there", async (t) => {
  const server = await serve(t, {
    "/": html(`<a href="/checkout">Buy</a>`),
    "/checkout": html(`<form action="login"></form><script>const k = "${FAKE_STRIPE}"</script>`),
  });
  const report = await scan(`http://fixture.test:${server.port}/`, { http: local() });
  const secrets = report.findings.filter((f) => f.category === "exposed_secret");
  assert.equal(secrets.length, 1);
  assert.match(secrets[0].location ?? "", /\/checkout#inline-1$/);
  assert.doesNotMatch(secrets[0].detail, /other place/);
});
