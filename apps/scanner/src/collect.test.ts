import assert from "node:assert/strict";
import { test } from "node:test";
import { collect, findKeyPages, findScripts, MAX_EXTRA_PAGES } from "./collect";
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
    findKeyPages(piece.repeat(200_000 / piece.length), PAGE);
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
  assert.deepEqual(coverage, { complete: false, pagesChecked: 1, scriptsFound: 4, scriptsChecked: 1 });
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
  assert.deepEqual(coverage, { complete: false, pagesChecked: 1, scriptsFound: 2, scriptsChecked: 1 });
});

test("picks key pages, one per section, and leaves risky links alone", () => {
  const links = [
    "/blog/a", "/blog/b", "/pricing", "/products/x", "/check-out", "/account/login#top", "/", "/app/page",
    "/logout", "/sign-out", "/cart/add", "/newsletter/unsubscribe", "/api/users", "/auth/callback", "/files/a.pdf",
    "/login?next=1", "/invite/x", "/s/a1b2c3d4e5f6a7b8c9d0e1f2", "https://other.test/login", "mailto:a@b.test",
  ];
  const html = links.map((href) => `<a href="${href}">x</a>`).join("") + `<!-- <a href="/admin">x</a> -->`;
  assert.deepEqual(findKeyPages(html, PAGE).map((url) => new URL(url).pathname), [
    "/account/login", "/check-out", "/pricing", "/products/x", "/blog/a",
  ]);
});

test("reads key pages and their scripts, each script once", async (t) => {
  const server = await serve(t, {
    "/robots.txt": "User-agent: *\nDisallow: /admin",
    "/": html(`<script src="/shared.js"></script>` +
      ["/admin", "/login", "/account", "/gone", "/checkout", "/spa", "/pricing", "/about", "/team"]
        .map((href) => `<a href="${href}">x</a>`).join("")),
    "/login": html(`<script src="/shared.js"></script><script src="/login.js"></script><script>inline()</script>`),
    "/account": redirectTo("/login"),
    "/checkout": html(`<script src="/pay.js"></script>`),
    "/pricing": html("<p>pricing</p>"),
    "/about": html("<p>about</p>"),
    "/team": html("<p>team</p>"),
    "/shared.js": js("shared"),
    "/login.js": js("login"),
    "/pay.js": js("pay"),
  });
  const { context, coverage } = await collect(
    new URL(`http://site.test:${server.port}/`), "passive", createHttpClient(local()),
  );
  const paths = context.extraPages!.map(({ url }) => new URL(url).pathname);
  assert.equal(paths.length, MAX_EXTRA_PAGES);
  assert.ok(paths.includes("/login") && paths.includes("/checkout"));
  assert.deepEqual(context.bundles.map(({ body }) => body).sort(), ["inline()", "login", "pay", "shared"]);
  assert.equal(server.count("/shared.js"), 1);
  assert.equal(server.count("/admin"), 0);
  assert.deepEqual(coverage, { complete: true, pagesChecked: 5, scriptsFound: 3, scriptsChecked: 3 });
});

test("an app that answers every path with the same page counts once", async (t) => {
  const server = await serve(t, { "*": html(`<a href="/login">x</a><a href="/pricing">x</a>`) });
  const { coverage } = await collect(new URL(`http://site.test:${server.port}/`), "passive", createHttpClient(local()));
  assert.deepEqual(coverage, { complete: true, pagesChecked: 1, scriptsFound: 0, scriptsChecked: 0 });
});

test("a key page lost to the request limit makes the scan partial", async (t) => {
  const server = await serve(t, { "/": html(`<a href="/login">x</a><a href="/cart">x</a>`), "/login": html("a"), "/cart": html("b") });
  const { coverage } = await collect(new URL(`http://site.test:${server.port}/`), "passive", createHttpClient(local(3)));
  assert.deepEqual(coverage, { complete: false, pagesChecked: 2, scriptsFound: 0, scriptsChecked: 0 });
});
