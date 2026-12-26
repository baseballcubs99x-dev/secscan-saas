import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bundle, HttpResponse, ScanContext } from "../context";
import { checkOpenRedirect } from "./openRedirect";

const ORIGIN = "https://app.test";

function setup(options: { body?: string; bundle?: string }) {
  const page: HttpResponse = {
    url: `${ORIGIN}/`,
    status: 200,
    headers: {},
    body: options.body ?? "<html></html>",
    truncated: false,
    elapsedMs: 1,
  };
  const bundles: Bundle[] = options.bundle ? [{ url: `${ORIGIN}/app.js`, body: options.bundle }] : [];
  const ctx: ScanContext = {
    target: new URL(ORIGIN),
    mode: "passive",
    page,
    bundles,
    http: async () => {
      throw new Error("checkOpenRedirect must never make a request");
    },
  };
  return ctx;
}

test("reports an inline read handed straight to location.href", async () => {
  const findings = await checkOpenRedirect(
    setup({ bundle: "window.location.href = new URLSearchParams(window.location.search).get('redirect');" }),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "open_redirect_pattern");
  assert.equal(findings[0].category, "other");
  assert.equal(findings[0].subject, "?redirect=");
});

test("reports a declared variable passed to location.replace", async () => {
  const findings = await checkOpenRedirect(
    setup({ bundle: "var target = params.get('return_to'); location.replace(target);" }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].detail, /return_to/);
  assert.match(findings[0].detail, /location\.replace/);
});

test("reports location.assign driven by a next param", async () => {
  const findings = await checkOpenRedirect(
    setup({ bundle: "const next = searchParams.get('next'); window.location.assign(next);" }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].detail, /next/);
});

test("reports window.open driven by a url param", async () => {
  const findings = await checkOpenRedirect(
    setup({ bundle: "const u = new URLSearchParams(location.search).get('url'); window.open(u);" }),
  );
  assert.equal(findings.length, 1);
  assert.match(findings[0].detail, /window\.open/);
});

test("does not report when the value is checked with startsWith first", async () => {
  const findings = await checkOpenRedirect(
    setup({
      bundle:
        "const redirect = new URLSearchParams(location.search).get('redirect'); " +
        "if (redirect && redirect.startsWith('/')) { window.location.href = redirect; }",
    }),
  );
  assert.deepEqual(findings, []);
});

test("does not report when the value is only reachable through a derived, checked URL object", async () => {
  const findings = await checkOpenRedirect(
    setup({
      bundle:
        "const next = params.get('next'); const dest = new URL(next, location.origin); " +
        "if (dest.origin === location.origin) location.href = dest.href;",
    }),
  );
  assert.deepEqual(findings, []);
});

test("does not report a param that isn't redirect-shaped", async () => {
  const findings = await checkOpenRedirect(
    setup({ bundle: "const theme = new URLSearchParams(location.search).get('theme'); location.href = theme;" }),
  );
  assert.deepEqual(findings, []);
});

test("does not report a redirect-shaped param that is never used as a sink", async () => {
  const findings = await checkOpenRedirect(
    setup({ bundle: "const redirect = new URLSearchParams(location.search).get('redirect'); console.log(redirect);" }),
  );
  assert.deepEqual(findings, []);
});

test("does not report a hardcoded navigation with no param read nearby", async () => {
  const findings = await checkOpenRedirect(setup({ bundle: "window.location.href = '/dashboard';" }));
  assert.deepEqual(findings, []);
});

test("checks the page's own HTML, not only bundles", async () => {
  const findings = await checkOpenRedirect(
    setup({ body: "<script>location.href = new URLSearchParams(location.search).get('redirect');</script>" }),
  );
  assert.equal(findings.length, 1);
});

test("de-dupes the same param found again in the same source", async () => {
  const findings = await checkOpenRedirect(
    setup({
      bundle:
        "function go(){ location.href = new URLSearchParams(location.search).get('redirect'); } " +
        "function go2(){ location.href = new URLSearchParams(location.search).get('redirect'); }",
    }),
  );
  assert.equal(findings.length, 1);
});

test("runs in passive mode and makes no request", async () => {
  await checkOpenRedirect(setup({ bundle: "location.href = params.get('redirect');" }));
});

test("stays fast on a script with many reads and many sinks, none near each other", async () => {
  // Comparing every read against every sink used to be quadratic in page
  // size. These reads and sinks are all far more than MAX_GAP apart, so a
  // correct answer (no finding) must still come from pruning, not just luck.
  const bundle =
    "const x = params.get('redirect'); console.log(x); ".repeat(4000) +
    "location.href = 'https://example.com'; ".repeat(4000);
  const start = Date.now();
  const findings = await checkOpenRedirect(setup({ bundle }));
  assert.ok(Date.now() - start < 2000, "took too long on a large script with many reads and sinks");
  assert.deepEqual(findings, []);
});

test("a variable or property called location isn't a jump to another page", async () => {
  for (const bundle of [
    "const location = searchParams.get('next'); show(location);",
    "const next = params.get('next'); shop.location = next;",
    "const next = params.get('next'); const go = location => next;",
  ]) {
    assert.deepEqual(await checkOpenRedirect(setup({ bundle })), [], bundle);
  }
});

test("stays fast on a script full of unclosed brackets", async () => {
  const start = Date.now();
  await checkOpenRedirect(setup({ bundle: "URLSearchParams(".repeat(300_000) }));
  assert.ok(Date.now() - start < 3000, "took too long on unclosed brackets");
});
