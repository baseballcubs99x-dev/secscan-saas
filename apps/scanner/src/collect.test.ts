import assert from "node:assert/strict";
import { test } from "node:test";
import { collect, findScripts } from "./collect";
import { createHttpClient } from "./http";
import { html, js, local, redirectTo, serve } from "./testSupport";

const PAGE = "https://site.test/app/page";

test("finds the three kinds of same-origin script and nothing else", () => {
  const { scripts } = findScripts(
    `<script src="/a.js"></script><SCRIPT SRC='b.js?x=1&amp;y=2' defer></SCRIPT><script src=/c.js></script>
     <link rel="modulepreload" href="/d.js"><link as="script" href="/e.js" rel="preload">
     <link rel="preload" as="style" href="/f.css"><link rel="stylesheet" href="/g.css">
     <script src="https://cdn.test/h.js"></script><script src="http://site.test/i.js"></script>
     <script src="//site.test/j.js#x"></script><script src="/a.js"></script>
     <script src="data:text/javascript,1"></script><script src="http://[bad"></script>`,
    PAGE,
  );
  assert.deepEqual(scripts, [
    "https://site.test/a.js", "https://site.test/app/b.js?x=1&y=2", "https://site.test/c.js",
    "https://site.test/d.js", "https://site.test/e.js", "https://site.test/j.js",
  ]);
});

test("ignores comments and text that looks like a tag; honours base", () => {
  const { scripts, inline } = findScripts(
    `<!-- <script src="/no1.js"></script> --><title><script src="/no2.js"></script></title>
     <div data-x='<script src="/no3.js"></script>'>a < b</div>
     <base href="/static/"><script src="yes.js"></script>
     <script>const s = '<script src="/no4.js">';</script>`,
    PAGE,
  );
  assert.deepEqual(scripts, ["https://site.test/static/yes.js"]);
  assert.deepEqual(inline, [`const s = '<script src="/no4.js">';`]);
});

test("keeps inline scripts and JSON data, skips empty ones, survives a cut-off page", () => {
  const { inline } = findScripts(
    `<script>one()</script><script> </script><script type="application/json">{"two":2}</script><script>three(`,
    PAGE,
  );
  assert.deepEqual(inline, ["one()", `{"two":2}`, "three("]);
});

test("library files go last, so a spent budget costs the least", () => {
  const { scripts } = findScripts(
    `<script src="/polyfills-1.js" nomodule></script><script src="/webpack-2.js"></script>
     <script src="/framework-3.js"></script><script src="/app-4.js"></script><script src="/my-frameworks.js"></script>`,
    PAGE,
  );
  assert.deepEqual(scripts.map((url) => new URL(url).pathname),
    ["/app-4.js", "/my-frameworks.js", "/polyfills-1.js", "/webpack-2.js", "/framework-3.js"]);
});

test("hostile markup stays fast", () => {
  const started = performance.now();
  for (const piece of ["<", "<script ", "<a b=\"", "<!--", "<script x='", "<a " + " ".repeat(50), "</script", "<a/=="]) {
    findScripts(piece.repeat(200_000 / piece.length), PAGE);
  }
  assert.ok(performance.now() - started < 3_000);
});

test("fills the context, judging same-origin by the final URL and skipping failures", async (t) => {
  const other = await serve(t, { "*": js("elsewhere") });
  const site = await serve(t, {
    "/": html(`<script>inline()</script><script src="/ok.js"></script><script src="/gone.js"></script>
      <script src="/spa.js"></script><script src="/away.js"></script>
      <script src="http://start.test:${other.port}/start.js"></script>`),
    "/ok.js": js("ok()"),
    "/spa.js": html("<p>page</p>"),
    "/away.js": redirectTo(`http://other.test:${other.port}/x.js`),
  });
  const start = await serve(t, { "/": redirectTo(`http://site.test:${site.port}/`) });

  const { context, coverage } = await collect(
    new URL(`http://start.test:${start.port}/`), "passive", createHttpClient(local()),
  );
  const home = `http://site.test:${site.port}/`;
  assert.equal(context.target.href, `http://start.test:${start.port}/`);
  assert.equal(context.page.url, home);
  assert.deepEqual(context.bundles, [
    { url: `${home}#inline-1`, body: "inline()" },
    { url: `${home}ok.js`, body: "ok()" },
  ]);
  assert.deepEqual(coverage, { complete: false, scriptsFound: 4, scriptsChecked: 1 });
  assert.equal(other.count("/start.js"), 0);
});

test("an error page is not a page to scan", async (t) => {
  for (const status of [403, 404, 500]) {
    const server = await serve(t, { "/": { status, body: "sorry" } });
    await assert.rejects(
      collect(new URL(`http://site.test:${server.port}/`), "passive", createHttpClient(local())),
      new RegExp(`status ${status}`),
    );
  }
});

test("a script cut at the size cap doesn't count as checked", async (t) => {
  const server = await serve(t, {
    "/": html(`<script src="/small.js"></script><script src="/big.js"></script>`),
    "/small.js": js("a"),
    "/big.js": js("b".repeat(2_000)),
  });
  const http = createHttpClient({ ...local(), maxBodyBytes: 1_000 });
  const { context, coverage } = await collect(new URL(`http://site.test:${server.port}/`), "passive", http);
  assert.equal(context.bundles.length, 2);
  assert.deepEqual(coverage, { complete: false, scriptsFound: 2, scriptsChecked: 1 });
});
