import assert from "node:assert/strict";
import { test } from "node:test";
import * as api from "./index";
import { OwnershipError, ownershipInstructions, runVerifiedScan, verifyOwnership } from "./ownership";
import type { OwnershipDeps } from "./ownership";
import { html, local, redirectTo, serve } from "./testSupport";
import type { Routes } from "./testSupport";

process.env.SCANNER_OWNERSHIP_SECRET = "test-only-".repeat(4);

const PATH = "/.well-known/secscan.txt";
const noRecord = async () => {
  throw Object.assign(new Error("none"), { code: "ENOTFOUND" });
};
const deps = (extra: OwnershipDeps = {}): OwnershipDeps => ({ http: local(), resolveTxt: noRecord, allowPort: true, ...extra });
const proofFor = (url: string, accountId = "ann") => ownershipInstructions({ url, accountId }, deps()).file.content;

test("instructions name the file and the DNS record, the same every time", () => {
  const request = { url: "https://Example.com/some/page?x=1", accountId: "ann" };
  const { host, file, dns } = api.ownershipInstructions(request);
  assert.equal(host, "example.com");
  assert.equal(file.url, `https://example.com${PATH}`);
  assert.match(file.content, /^secscan-verification=[\w-]{43}$/);
  assert.deepEqual(dns, { type: "TXT", name: "_secscan.example.com", value: file.content });
  assert.deepEqual(api.ownershipInstructions(request).file, file);
});

test("a code belongs to one account, one host and one secret", (t) => {
  const codes = [
    proofFor("https://example.com"), proofFor("https://example.com", "bob"),
    proofFor("https://www.example.com"), proofFor("https://app.example.com"),
  ];
  const saved = process.env.SCANNER_OWNERSHIP_SECRET;
  t.after(() => (process.env.SCANNER_OWNERSHIP_SECRET = saved));
  process.env.SCANNER_OWNERSHIP_SECRET = "another-one-".repeat(4);
  codes.push(proofFor("https://example.com"));
  assert.equal(new Set(codes).size, codes.length);
});

test("refuses a missing or short secret, no account, IP addresses and ports", (t) => {
  const ask = (url: string, accountId = "ann") => () => api.ownershipInstructions({ url, accountId });
  assert.throws(ask("https://example.com", " "), /account id/);
  assert.throws(() => api.ownershipInstructions({ url: "https://example.com" } as api.OwnershipRequest), /account id/);
  assert.throws(ask("https://93.184.215.14"), /domain name/);
  assert.throws(ask("https://[2606:2800:21f::1]"), /domain name/);
  assert.throws(ask("https://example.com:8443"), /port/);
  assert.throws(ask("nonsense"), /valid web address/);
  const saved = process.env.SCANNER_OWNERSHIP_SECRET;
  t.after(() => (process.env.SCANNER_OWNERSHIP_SECRET = saved));
  for (const value of ["", "short"]) {
    process.env.SCANNER_OWNERSHIP_SECRET = value;
    assert.throws(ask("https://example.com"), /SCANNER_OWNERSHIP_SECRET/);
  }
});

test("a file proves it, also next to another account's code", async (t) => {
  const routes: Routes = {};
  const server = await serve(t, routes);
  const url = `http://site.test:${server.port}/`;
  routes[PATH] = `${proofFor(url, "bob")}\r\n  ${proofFor(url)}  \n`;
  assert.deepEqual(await verifyOwnership({ url, accountId: "ann" }, deps()), { verified: true, host: "site.test", method: "file" });
  assert.equal((await verifyOwnership({ url, accountId: "eve" }, deps())).verified, false);
});

test("a tag in the home page's head proves it, for that account only", async (t) => {
  const routes: Routes = {};
  const server = await serve(t, routes);
  const url = `http://site.test:${server.port}/deep/page`;
  const tagFor = (accountId: string) => ownershipInstructions({ url, accountId }, deps()).tag.html;
  routes["/"] = html(`<!doctype html><html><head><title>a < b</title><script>x("<div>")</script>
    ${tagFor("bob")}${tagFor("ann").replace(">", " />")}</head><body>hi</body></html>`);
  assert.deepEqual(await verifyOwnership({ url, accountId: "ann" }, deps()), { verified: true, host: "site.test", method: "tag" });
  const eve = await verifyOwnership({ url, accountId: "eve" }, deps());
  assert.ok(!eve.verified);
  assert.match(eve.problems.tag, /different code/);
});

test("a tag anywhere a visitor could put one doesn't count", async (t) => {
  const routes: Routes = {};
  const server = await serve(t, routes);
  const url = `http://site.test:${server.port}/`;
  const { html: tag } = ownershipInstructions({ url, accountId: "ann" }, deps()).tag;
  const other = await serve(t, { "/": html(`<head>${tag}</head>`) });
  const cases: [Routes[string], RegExp][] = [
    [html(`<head></head><body>${tag}</body>`), /isn't on the home page/],
    [html(`<div>comment</div>${tag}`), /isn't on the home page/],
    [html(`<head><title>${tag}</title><!-- ${tag} --><script>"${tag}"</script></head>`), /isn't on the home page/],
    [{ status: 404, body: `<head>${tag}</head>` }, /status 404/],
    [redirectTo(`http://other.test:${other.port}/`), /different site/],
  ];
  for (const [route, reason] of cases) {
    routes["/"] = route;
    const result = await verifyOwnership({ url, accountId: "ann" }, deps());
    assert.ok(!result.verified);
    assert.match(result.problems.tag, reason);
  }
});

test("the prompt carries the exact tag", () => {
  const { tag } = api.ownershipInstructions({ url: "https://example.com", accountId: "ann" });
  assert.match(tag.html, /^<meta name="secscan-verification" content="[\w-]{43}">$/);
  assert.ok(tag.prompt.includes(`\n${tag.html}\n`) && tag.prompt.includes("example.com"));
});

test("a DNS record proves it, also when it arrives in pieces", async (t) => {
  const server = await serve(t, {});
  const url = `http://site.test:${server.port}/`;
  const proof = proofFor(url);
  const asked: string[] = [];
  const resolveTxt = async (name: string) => (asked.push(name), [["v=spf1"], [proof.slice(0, 30), proof.slice(30)]]);
  assert.deepEqual(await verifyOwnership({ url, accountId: "ann" }, deps({ resolveTxt })), { verified: true, host: "site.test", method: "dns" });
  assert.deepEqual(asked, ["_secscan.site.test"]);
  assert.equal((await verifyOwnership({ url, accountId: "eve" }, deps({ resolveTxt }))).verified, false);
});

test("nothing else counts as proof, and the reason is given", async (t) => {
  const routes: Routes = {};
  const server = await serve(t, routes);
  const url = `http://site.test:${server.port}/`;
  const proof = proofFor(url);
  const other = await serve(t, { [PATH]: proof });
  const cases: [Routes[string] | undefined, RegExp][] = [
    [undefined, /isn't there yet \(status 404\)/],
    [{ status: 403, body: proof }, /status 403/],
    [html("<p>app</p>"), /doesn't contain/],
    [html(`<p>${proof}</p>`), /doesn't contain/],
    [`${proof}x`, /doesn't contain/],
    [redirectTo(`http://other.test:${other.port}${PATH}`), /different site/],
  ];
  for (const [route, reason] of cases) {
    if (route === undefined) delete routes[PATH];
    else routes[PATH] = route;
    const result = await verifyOwnership({ url, accountId: "ann" }, deps());
    assert.ok(!result.verified);
    assert.match(result.problems.file, reason);
    assert.match(result.problems.dns, /isn't there yet/);
  }
  routes["/robots.txt"] = "User-agent: *\nDisallow: /";
  const blocked = await verifyOwnership({ url, accountId: "ann" }, deps({ resolveTxt: async () => { throw new Error("down"); } }));
  assert.ok(!blocked.verified);
  assert.match(blocked.problems.file, /robots\.txt/);
  assert.match(blocked.problems.dns, /Try again/);
});

test("no proof, no probing: only the home page and the proof file are requested", async (t) => {
  const routes: Routes = { "/": html(`<script>fetch("/api/users")</script>`), "/api/users": "[]" };
  const server = await serve(t, routes);
  const request = { url: `http://site.test:${server.port}/`, accountId: "ann" };
  await assert.rejects(runVerifiedScan(request, deps()), (error: OwnershipError) => {
    assert.ok(error instanceof OwnershipError);
    assert.equal(error.result.verified, false);
    return true;
  });
  assert.deepEqual([...server.requests].sort(), ["GET /", `GET ${PATH}`, "GET /robots.txt"]);

  routes[PATH] = proofFor(request.url);
  const report = await runVerifiedScan(request, deps());
  assert.equal(report.url, request.url);
  assert.ok(server.requests.includes("GET /api/users"));
});

test("proof for www doesn't carry an active scan over to the bare domain", async (t) => {
  const routes: Routes = {};
  const server = await serve(t, routes);
  const bare = await serve(t, { "/": html(`<script>fetch("/api/users")</script>`), "/api/users": "[]" });
  const url = `http://www.site.test:${server.port}/`;
  routes["/"] = redirectTo(`http://site.test:${bare.port}/`);
  routes[PATH] = proofFor(url);
  await assert.rejects(runVerifiedScan({ url, accountId: "ann" }, deps()), /redirects to site\.test/);
  assert.equal(bare.count("/api/users"), 0);
});

test("the package's own functions ignore test settings", async (t) => {
  const server = await serve(t, { "*": "x" });
  const sneaky = { url: "http://localhost/", accountId: "ann", http: local(), allowPort: true };
  const result = await api.verifyOwnership(sneaky);
  assert.equal(result.verified, false);
  await assert.rejects(api.runVerifiedScan({ ...sneaky, url: `http://localhost:${server.port}/` }), /port/);
  assert.deepEqual(server.requests, []);
});
