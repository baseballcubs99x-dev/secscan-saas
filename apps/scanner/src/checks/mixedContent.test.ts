import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpResponse, ScanContext } from "../context";
import { checkMixedContent } from "./mixedContent";

function setup(body: string, url = "https://app.test/", headers: Record<string, string> = {}) {
  const page: HttpResponse = { url, status: 200, headers, body, truncated: false, elapsedMs: 1 };
  const ctx: ScanContext = {
    target: new URL(url),
    mode: "passive",
    page,
    bundles: [],
    http: async () => {
      throw new Error("checkMixedContent must never make a request");
    },
  };
  return ctx;
}

test("reports an http script on an https page as active mixed content", async () => {
  const findings = await checkMixedContent(setup('<script src="http://cdn.example.com/app.js"></script>'));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "mixed_content_active");
  assert.equal(findings[0].category, "other");
  assert.equal(findings[0].subject, "http://cdn.example.com/app.js");
});

test("reports an http stylesheet link as active mixed content", async () => {
  const findings = await checkMixedContent(
    setup('<link rel="stylesheet" href="http://cdn.example.com/site.css">'),
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "mixed_content_active");
});

test("does not flag a non-stylesheet link, such as a favicon, over http", async () => {
  const findings = await checkMixedContent(setup('<link rel="icon" href="http://cdn.example.com/favicon.ico">'));
  assert.deepEqual(findings, []);
});

test("reports an http iframe as active mixed content", async () => {
  const findings = await checkMixedContent(setup('<iframe src="http://widgets.example.com/embed"></iframe>'));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "mixed_content_active");
});

test("reports an http image as passive mixed content", async () => {
  const findings = await checkMixedContent(setup('<img src="http://cdn.example.com/logo.png">'));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "mixed_content_passive");
});

test("reports http video and audio sources as passive mixed content", async () => {
  const findings = await checkMixedContent(
    setup('<video src="http://cdn.example.com/a.mp4"></video><audio src="http://sound.example.com/a.mp3"></audio>'),
  );
  assert.equal(findings.length, 2);
  assert.ok(findings.every((f) => f.kind === "mixed_content_passive"));
});

test("does not flag an https script", async () => {
  const findings = await checkMixedContent(setup('<script src="https://cdn.example.com/app.js"></script>'));
  assert.deepEqual(findings, []);
});

test("does not flag a protocol-relative script - it inherits the page's own https", async () => {
  const findings = await checkMixedContent(setup('<script src="//cdn.example.com/app.js"></script>'));
  assert.deepEqual(findings, []);
});

test("does not flag a relative script path", async () => {
  const findings = await checkMixedContent(setup('<script src="/app.js"></script>'));
  assert.deepEqual(findings, []);
});

test("does not check an http page at all - nothing to mix", async () => {
  const findings = await checkMixedContent(
    setup('<script src="http://cdn.example.com/app.js"></script>', "http://app.test/"),
  );
  assert.deepEqual(findings, []);
});

test("de-dupes the same http resource used twice", async () => {
  const findings = await checkMixedContent(
    setup('<img src="http://cdn.example.com/logo.png"><img src="http://cdn.example.com/logo.png">'),
  );
  assert.equal(findings.length, 1);
});

test("runs in passive mode and makes no request", async () => {
  await checkMixedContent(setup('<img src="http://cdn.example.com/logo.png">'));
});

test("a page full of unclosed tags stays fast", async () => {
  // An unclosed `<a` used to make the tag regex scan to the end of the page
  // on every attempt, making the whole check roughly quadratic in page size.
  const body = "<a ".repeat(50_000) + '<img src="http://cdn.example.com/logo.png">';
  const start = Date.now();
  const findings = await checkMixedContent(setup(body));
  assert.ok(Date.now() - start < 1000, "took too long on a page full of unclosed tags");
  assert.equal(findings.length, 1);
});

test("ignores what a browser wouldn't load: comments and lazy-load placeholders", async () => {
  const body =
    '<!-- <script src="http://cdn.example.com/old.js"></script> --><img data-src="http://cdn.example.com/a.png" src="/a.png">';
  assert.deepEqual(await checkMixedContent(setup(body)), []);
  const after = await checkMixedContent(setup(`${body}<img src="http://cdn.example.com/b.png">`));
  assert.deepEqual(after.map((f) => f.subject), ["http://cdn.example.com/b.png"]);
});

test("does not report a page that upgrades its http addresses to https", async () => {
  const image = '<img src="http://cdn.example.com/a.png">';
  const policy = "upgrade-insecure-requests";
  assert.deepEqual(await checkMixedContent(setup(image, undefined, { "content-security-policy": policy })), []);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
  assert.deepEqual(await checkMixedContent(setup(meta + image)), []);
});

test("reports one finding for many images from one site, without the query string", async () => {
  const images = Array.from({ length: 50 }, (_, n) => `<img src="http://cdn.example.com/${n}.png?token=abc">`).join("");
  const findings = await checkMixedContent(setup(images));
  assert.deepEqual(findings.map((f) => f.subject), ["http://cdn.example.com/0.png"]);
  assert.doesNotMatch(findings[0].detail, /token/);
});

test("a page full of unclosed comments stays fast", async () => {
  const start = Date.now();
  await checkMixedContent(setup("<!--".repeat(500_000)));
  await checkMixedContent(setup("<!---->".repeat(300_000)));
  assert.ok(Date.now() - start < 2000);
});
