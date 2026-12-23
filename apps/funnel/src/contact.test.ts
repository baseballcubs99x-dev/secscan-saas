import assert from "node:assert/strict";
import { isIP } from "node:net";
import { test } from "node:test";
import { findContact } from "./contact";

const SITE = "https://app.example/";

/** Fake web: each URL is HTML, or a redirect when it starts with "->". */
function fakeWeb(pages: Record<string, string>, dns: Record<string, string> = {}) {
  const visited: string[] = [];
  const options = {
    fetch: (async (input: string | URL) => {
      const url = String(input);
      visited.push(url);
      const page = pages[url];
      if (page === undefined) return new Response("", { status: 404 });
      if (page.startsWith("->")) return new Response(null, { status: 302, headers: { location: page.slice(2) } });
      return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
    }) as typeof fetch,
    lookup: async (host: string) => [{ address: isIP(host) ? host : (dns[host] ?? "93.184.215.14") }],
  };
  return { visited, find: (url = SITE) => findContact(url, options) };
}

const fromHome = (html: string) => fakeWeb({ [SITE]: html }).find();

test("picks an address the site publishes as its own", async () => {
  const cases: [html: string, expected: string | undefined][] = [
    [`<a href="mailto:Hello@App.example?subject=Hi">Mail</a>`, "hello@app.example"],
    [`<a href='mailto:hi%40app.example'>Mail</a>`, "hi@app.example"],
    [`<p>Write to hi&#64;app.example.</p>`, "hi@app.example"],
    [`<a href="mailto:jo@gmail.com">Jo</a> team@app.example`, "team@app.example"],
    [`<a href="mailto:jo@gmail.com">Jo</a>`, "jo@gmail.com"],
    [`"Love it!" says jo@gmail.com`, undefined],
    [`<a href="mailto:dev@template-shop.example">Theme</a>`, undefined],
    [`<a href="mailto:noreply@app.example">x</a> privacy@app.example security@app.example`, undefined],
    [`<a href="mailto:%E0%A4%A">broken</a>`, undefined],
    [`<div id="root"></div>`, undefined],
  ];
  for (const [html, expected] of cases) assert.equal(await fromHome(html), expected, html);
});

test("follows at most three contact-like links on the same site", async () => {
  const home = `<a href="/pricing">P</a> <a href="https://other.example/contact">O</a> <a href="http://[bad">B</a>
    <a class="x" href="/about#us">A</a> <a href="/contact">C</a> <a href="/contact#form">C</a>
    <a href="/support">S</a> <a href="/team">T</a>`;
  const web = fakeWeb({ [SITE]: home, [`${SITE}support`]: "help@app.example" });
  assert.equal(await web.find(), "help@app.example");
  assert.deepEqual(web.visited, [SITE, `${SITE}about`, `${SITE}contact`, `${SITE}support`]);
});

test("uses the site it was redirected to", async () => {
  const web = fakeWeb({ [SITE]: "->https://www.new.example/", "https://www.new.example/": "hi@new.example" });
  assert.equal(await web.find(), "hi@new.example");
});

test("never requests private addresses, directly or through a redirect", async () => {
  const web = fakeWeb(
    { [SITE]: "->http://169.254.169.254/latest", "https://a.example/": "->https://intranet.example/" },
    { "intranet.example": "10.0.0.5" },
  );
  for (const url of ["http://127.0.0.1/", "http://2130706433/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "file:///etc/passwd"]) {
    assert.equal(await web.find(url), undefined, url);
  }
  assert.deepEqual(web.visited, []);
  await web.find();
  await web.find("https://a.example/");
  assert.deepEqual(web.visited, [SITE, "https://a.example/"]);
});

test("allows public IPv4 and IPv6 addresses", async () => {
  for (const address of ["93.184.215.14", "2606:4700::1111"]) {
    const web = fakeWeb({ [SITE]: "hi@app.example" }, { "app.example": address });
    assert.equal(await web.find(), "hi@app.example", address);
  }
});

test("stops reading huge pages, and treats failures as no contact", async () => {
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull: (c) => void (sent++, c.enqueue(new Uint8Array(100_000).fill(32))),
  });
  const lookup = async () => [{ address: "93.184.215.14" }];
  const html = { headers: { "content-type": "text/html" } };
  assert.equal(await findContact(SITE, { lookup, fetch: async () => new Response(endless, html) }), undefined);
  assert.ok(sent < 20, `read ${sent} chunks`);
  const fail = async () => { throw new Error("down"); };
  assert.equal(await findContact(SITE, { lookup, fetch: fail }), undefined);
  assert.equal(await findContact(SITE, { lookup: fail }), undefined);
});
