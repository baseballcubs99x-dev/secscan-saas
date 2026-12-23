import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { budgetDomain, createHttpClient, DomainLimiter, isPublicAddress, limitFromEnv, USER_AGENT } from "./http";
import { html, local, redirectTo, serve } from "./testSupport";

const code = (expected: string) => ({ name: "ScanHttpError", code: expected });

test("only public addresses pass", () => {
  const blocked = [
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "100.100.100.200", "127.0.0.1", "127.255.0.1",
    "168.63.129.16", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.0.0.192",
    "192.168.1.1", "198.18.0.1", "203.0.113.5", "224.0.0.1", "240.0.0.1", "255.255.255.255",
    "::", "::1", "fc00::1", "fd00:ec2::254", "fe80::1", "fe80::1%en0", "ff02::1",
    "2001:db8::1", "2001::1", "2002:7f00:1::", "64:ff9b::7f00:1", "::127.0.0.1",
    "::ffff:127.0.0.1", "::ffff:a9fe:a9fe", "0:0:0:0:0:ffff:10.0.0.1", "not an address", "",
  ];
  for (const address of blocked) assert.equal(isPublicAddress(address), false, address);

  const open = ["8.8.8.8", "100.63.255.255", "100.128.0.0", "172.15.0.1", "172.32.0.1",
    "192.169.0.1", "2606:4700::1111", "::ffff:8.8.8.8"];
  for (const address of open) assert.equal(isPublicAddress(address), true, address);
});

test("refuses private addresses however they are written, without connecting", async (t) => {
  const server = await serve(t, { "*": "secret" });
  const client = createHttpClient({ ...local(), allowAddresses: [] });
  const hosts = ["127.0.0.1", "2130706433", "0x7f.1", "0177.0.0.1", "127.1", "[::1]", "[::ffff:127.0.0.1]", "name.test"];
  for (const host of hosts) {
    await assert.rejects(client(`http://${host}:${server.port}/`), code("blocked_address"), host);
  }
  assert.deepEqual(server.requests, []);
});

test("refuses localhost using real DNS and the default settings", async (t) => {
  const server = await serve(t, { "*": "secret" });
  await assert.rejects(createHttpClient()(`http://localhost:${server.port}/`), code("blocked_address"));
  assert.deepEqual(server.requests, []);
});

test("refuses other protocols, also after a redirect", async (t) => {
  const server = await serve(t, { "/": redirectTo("file:///etc/passwd") });
  const client = createHttpClient(local());
  await assert.rejects(client("ftp://site.test/"), code("blocked_address"));
  await assert.rejects(client(`http://site.test:${server.port}/`), code("blocked_address"));
});

test("every redirect hop is checked again", async (t) => {
  const inside = await serve(t, { "*": "secret" });
  const targets = [`http://127.0.0.2:${inside.port}/`, `http://[::1]:${inside.port}/`, "http://169.254.169.254/latest", `http://inside.test:${inside.port}/`];
  const server = await serve(t, Object.fromEntries(targets.map((target, i) => [`/${i}`, redirectTo(target)])));
  const client = createHttpClient({
    ...local(),
    resolve: async (host) => [{ address: host === "inside.test" ? "10.0.0.1" : "127.0.0.1", family: 4 }],
  });
  for (const i of targets.keys()) {
    await assert.rejects(client(`http://site.test:${server.port}/${i}`), code("blocked_address"), targets[i]);
  }
  assert.deepEqual(inside.requests, []);
});

test("DNS rebinding: one lookup per connection, and each answer is checked", async (t) => {
  const server = await serve(t, { "/": "public page" });
  let lookups = 0;
  const client = createHttpClient({
    ...local(),
    // Harmless for robots.txt and the first page, then the name moves to a private address.
    resolve: async () => [{ address: ++lookups <= 2 ? "127.0.0.1" : "10.0.0.1", family: 4 }],
  });
  const url = `http://rebind.test:${server.port}/`;
  assert.equal((await client(url)).body, "public page");
  assert.equal(lookups, 2);
  assert.equal(server.requests.length, 2);
  await assert.rejects(client(url), code("blocked_address"));
  assert.equal(server.requests.length, 2);
});

test("private answers are dropped when a name has several addresses", async (t) => {
  const server = await serve(t, { "/": "ok" });
  const client = createHttpClient({
    ...local(),
    resolve: async () => [{ address: "10.0.0.1", family: 4 }, { address: "::1", family: 6 }, { address: "127.0.0.1", family: 4 }],
  });
  assert.equal((await client(`http://site.test:${server.port}/`)).body, "ok");
});

test("follows redirects to the final URL, and gives up on a loop", async (t) => {
  const server = await serve(t, { "/a": redirectTo("/b#part"), "/b": "here", "/loop": redirectTo("/loop") });
  const client = createHttpClient(local());
  const response = await client(`http://site.test:${server.port}/a`);
  assert.equal(response.url, `http://site.test:${server.port}/b`);
  assert.equal(response.body, "here");
  await assert.rejects(client(`http://site.test:${server.port}/loop`), code("network"));
  assert.equal(server.count("/loop"), 6);
});

test("custom headers and POST bodies don't follow a redirect to another site", async (t) => {
  const other = await serve(t, { "*": "ok" });
  const server = await serve(t, {
    "/get": redirectTo(`http://other.test:${other.port}/`),
    "/post": redirectTo(`http://other.test:${other.port}/`, 307),
    "/form": redirectTo("/get", 303),
  });
  const client = createHttpClient(local());
  const at = (path: string) => `http://site.test:${server.port}${path}`;
  const headers = { apikey: "planted", Accept: "application/json" };

  await client(at("/get"), { headers });
  assert.equal(server.headers.at(-1)?.apikey, "planted");
  assert.equal(other.headers.at(-1)?.apikey, undefined);
  assert.equal(other.headers.at(-1)?.accept, "application/json");

  await assert.rejects(client(at("/post"), { method: "POST", body: "x" }), code("network"));
  await client(at("/form"), { method: "POST", body: "x" });
  assert.equal(server.requests.at(-1), "GET /get");
});

test("identifies itself honestly, and a check can't change that", async (t) => {
  const server = await serve(t, { "/": "ok" });
  await createHttpClient(local())(`http://site.test:${server.port}/`, {
    headers: { "User-Agent": "Mozilla/5.0", Host: "elsewhere.test" },
  });
  for (const headers of server.headers) {
    assert.equal(headers["user-agent"], USER_AGENT);
    assert.equal(headers.host, `site.test:${server.port}`);
  }
});

test("sends a POST body and lower-cases response headers", async (t) => {
  let received = "";
  const server = await serve(t, {
    "/login": async (request, response) => {
      for await (const chunk of request) received += chunk;
      response.writeHead(401, { "X-Thing": "Yes", "Set-Cookie": ["a=1", "b=2"] }).end("no");
    },
  });
  const response = await createHttpClient(local())(`http://site.test:${server.port}/login`, { method: "POST", body: "a=b" });
  assert.equal(received, "a=b");
  assert.equal(response.status, 401);
  assert.equal(response.headers["x-thing"], "Yes");
  assert.equal(response.headers["set-cookie"], "a=1, b=2");
});

test("stops an endless body at the cap", async (t) => {
  let closed = false;
  const server = await serve(t, {
    "/": (_request, response) => {
      const timer = setInterval(() => response.write("x".repeat(400)), 1);
      response.on("close", () => {
        closed = true;
        clearInterval(timer);
      });
    },
    "/exact": "y".repeat(1000),
  });
  const client = createHttpClient({ ...local(), maxBodyBytes: 1000 });
  const response = await client(`http://site.test:${server.port}/`);
  assert.equal(response.body.length, 1000);
  assert.equal(response.truncated, true);
  assert.equal((await client(`http://site.test:${server.port}/exact`)).truncated, false);
  assert.equal(closed, true);
});

test("decompresses, and the cap counts decompressed bytes", async (t) => {
  const gzip = { "content-encoding": "gzip" };
  const server = await serve(t, {
    "/small": { headers: gzip, body: gzipSync("hello") },
    "/bomb": { headers: gzip, body: gzipSync(Buffer.alloc(20_000_000)) },
    "/broken": { headers: gzip, body: "not gzip" },
    "/odd": { headers: { "content-encoding": "mystery" }, body: "?" },
  });
  const client = createHttpClient({ ...local(), maxBodyBytes: 1000 });
  const at = (path: string) => `http://site.test:${server.port}${path}`;
  assert.equal((await client(at("/small"))).body, "hello");
  const bomb = await client(at("/bomb"));
  assert.equal(bomb.body.length, 1000);
  assert.equal(bomb.truncated, true);
  await assert.rejects(client(at("/broken")), code("network"));
  await assert.rejects(client(at("/odd")), code("network"));
});

test("times out on silence and on a body that trickles", async (t) => {
  const server = await serve(t, {
    "/silent": () => {},
    "/trickle": (_request, response) => {
      const timer = setInterval(() => response.write("x"), 10);
      response.on("close", () => clearInterval(timer));
    },
  });
  const client = createHttpClient({ ...local(), timeoutMs: 150 });
  await assert.rejects(client(`http://site.test:${server.port}/silent`), code("timeout"));
  await assert.rejects(client(`http://site.test:${server.port}/trickle`), code("timeout"));
});

test("the overall deadline stops later requests", async (t) => {
  const server = await serve(t, { "/": "ok" });
  const client = createHttpClient({ ...local(), deadlineMs: 100 });
  await client(`http://site.test:${server.port}/`);
  await new Promise((wake) => setTimeout(wake, 120));
  await assert.rejects(client(`http://site.test:${server.port}/`), code("timeout"));
  assert.equal(server.count("/"), 1);
});

test("a dropped connection and an unknown name are network errors that don't quote the URL", async (t) => {
  const server = await serve(t, { "/robots.txt": "", "*": (request) => void request.socket.destroy() });
  const client = createHttpClient(local());
  for (const url of [`http://site.test:${server.port}/?token=planted`, "http://nowhere.invalid/?token=planted"]) {
    await assert.rejects(client(url), (error: Error & { code: string }) => {
      assert.equal(error.code, "network");
      assert.doesNotMatch(error.message, /planted/);
      return true;
    });
  }
});

// -------------------------------------------------------------- rate limit

test("passive: a burst up to the limit, then budget_exhausted at once", async (t) => {
  const server = await serve(t, { "*": "" });
  const client = createHttpClient(local(4));
  const url = `http://site.test:${server.port}/page`;
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => client(url)));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3); // plus robots.txt
  assert.equal(server.requests.length, 4);

  const started = performance.now();
  await assert.rejects(client(url), code("budget_exhausted"));
  assert.ok(performance.now() - started < 50);
});

test("redirects count towards the limit", async (t) => {
  const server = await serve(t, { "/a": redirectTo("/b"), "/b": redirectTo("/c"), "/c": "ok" });
  await assert.rejects(createHttpClient(local(3))(`http://site.test:${server.port}/a`), code("budget_exhausted"));
  assert.deepEqual(server.requests, ["GET /robots.txt", "GET /a", "GET /b"]);
});

test("concurrent scans share the process-wide budget and the default of 30", async (t) => {
  const saved = process.env.SCANNER_MAX_REQUESTS_PER_DOMAIN_PER_MIN;
  delete process.env.SCANNER_MAX_REQUESTS_PER_DOMAIN_PER_MIN;
  t.after(() => {
    if (saved !== undefined) process.env.SCANNER_MAX_REQUESTS_PER_DOMAIN_PER_MIN = saved;
  });
  const server = await serve(t, { "*": "" });
  const { resolve, allowAddresses } = local();
  const clients = [createHttpClient({ resolve, allowAddresses }), createHttpClient({ resolve, allowAddresses })];
  const url = `http://shared-budget.test:${server.port}/`;
  await Promise.allSettled(Array.from({ length: 40 }, (_, i) => clients[i % 2](url)));
  assert.equal(server.requests.length, 30);
});

test("active: waits for budget, never going over it", async (t) => {
  const times: number[] = [];
  const server = await serve(t, {
    "*": (_request, response) => {
      times.push(performance.now());
      response.end();
    },
  });
  const client = createHttpClient({ ...local(3, 300), mode: "active" });
  await Promise.all(Array.from({ length: 7 }, () => client(`http://site.test:${server.port}/`)));
  assert.equal(server.requests.length, 8);
  // Any four in a row span a window. The slack covers delivery time on a busy machine.
  for (let i = 3; i < times.length; i++) assert.ok(times[i] - times[i - 3] > 200);
});

test("active: doesn't wait past the deadline", async (t) => {
  const server = await serve(t, { "*": "" });
  const client = createHttpClient({ ...local(2), mode: "active", deadlineMs: 1_000 });
  const url = `http://site.test:${server.port}/`;
  await client(url);
  const started = performance.now();
  await assert.rejects(client(url), code("budget_exhausted"));
  assert.ok(performance.now() - started < 200);
});

test("budgets are per domain, and www shares its parent's", () => {
  const limiter = new DomainLimiter(() => 1);
  const take = (url: string) => limiter.tryTake(budgetDomain(new URL(url)));
  assert.equal(take("https://site.test/"), 0);
  assert.ok(take("http://www.site.test:8080/") > 0);
  assert.ok(take("https://SITE.test./") > 0);
  assert.equal(take("https://app.site.test/"), 0);
});

test("the limit comes from the environment, and nonsense means 30", (t) => {
  const name = "SCANNER_MAX_REQUESTS_PER_DOMAIN_PER_MIN";
  const saved = process.env[name];
  t.after(() => {
    if (saved === undefined) delete process.env[name];
    else process.env[name] = saved;
  });
  for (const [value, expected] of [["25", 25], ["", 30], ["0", 30], ["-3", 30], ["lots", 30]] as const) {
    process.env[name] = value;
    assert.equal(limitFromEnv(), expected);
  }
});

// -------------------------------------------------------------- robots.txt

test("robots.txt is fetched once per origin and obeyed", async (t) => {
  const server = await serve(t, { "/robots.txt": "User-agent: *\nDisallow: /private", "/": "ok", "/go": redirectTo("/private/x") });
  const options = local();
  const client = createHttpClient(options);
  const at = (path: string) => `http://site.test:${server.port}${path}`;
  await Promise.all([client(at("/")), client(at("/")), client(at("/"))]);
  await assert.rejects(client(at("/private/x")), code("robots_disallowed"));
  await assert.rejects(client(at("/go")), code("robots_disallowed"));
  await createHttpClient(options)(at("/")); // A second scan reuses the cached rules.
  assert.equal(server.count("/robots.txt"), 1);
  assert.equal(server.count("/private/x"), 0);
});

test("a missing robots.txt allows; a server error or 429 disallows", async (t) => {
  for (const [status, allows] of [[404, true], [403, true], [500, false], [503, false], [429, false]] as const) {
    const server = await serve(t, { "/robots.txt": { status, body: "User-agent: *\nDisallow: /" }, "/": "ok" });
    const request = createHttpClient(local())(`http://site.test:${server.port}/`);
    if (allows) assert.equal((await request).body, "ok", String(status));
    else await assert.rejects(request, code("robots_disallowed"), String(status));
  }
});

test("following robots.txt to the next origin saves asking there again", async (t) => {
  const home = await serve(t, { "/robots.txt": "", "/": html("home") });
  const old = await serve(t, { "*": (request, response) => void response.writeHead(301, { location: `http://www.site.test:${home.port}${request.url}` }).end() });
  assert.equal((await createHttpClient(local())(`http://site.test:${old.port}/`)).body, "home");
  assert.deepEqual([old.requests.length, home.requests.length], [2, 2]);
});
