import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
// Reaches past the package entry point, which rightly refuses local servers.
import { scan } from "../../scanner/src/engine";
import { runFunnel } from "./pipeline";
import { passiveScan } from "./scan";
import { Ledger, type SendFn } from "./send";

const FAKE_KEY = ["sk", "live", "51Nq8ZbT4vXw2RkLmP7sYcD3f"].join("_");
const FAKE_JWT = [
  Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
  Buffer.from('{"iss":"supabase","ref":"abcdefghijklmnopqrst","role":"anon"}').toString("base64url"),
  "c2lnbmF0dXJlLXNpZ25hdHVyZS1zaWduYXR1cmU",
].join(".");

function optionsFor(url: string, scanSite: (url: string) => ReturnType<typeof passiveScan>) {
  const sent: string[] = [];
  const send: SendFn = async (to, email) => void sent.push(`${to}\n${email.subject}\n${email.text}`);
  return {
    sent,
    options: {
      launches: [{ name: "Test App", url, contactEmail: "me@example.com" }],
      scan: scanSite,
      reportLink: async () => "https://secscan.example/scan/abc",
      send,
      ledger: new Ledger(),
      maxPerHour: 10,
      postalAddress: "1 Main St",
    },
  };
}

test("a passive scan finds a key, touches only public pages, and the email doesn't leak it", async () => {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    if (req.url === "/") {
      res.setHeader("content-type", "text/html");
      res.end('<script src="/app.js"></script><a href="/login">Log in</a>');
    } else if (req.url === "/app.js") {
      res.setHeader("content-type", "text/javascript");
      // Bait for the active checks: an API route, a login route and a Supabase project.
      res.end(`const k="${FAKE_KEY}";fetch("/api/users");fetch("/api/auth/login",{method:"POST"});
        createClient("http://127.0.0.1:${(server.address() as AddressInfo).port}","${FAKE_JWT}")`);
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const { options, sent } = optionsFor(url, (site) =>
      scan(site, { mode: "passive", http: { allowAddresses: ["127.0.0.1"] } }),
    );
    assert.equal((await runFunnel(options))[0].outcome, "emailed");
    assert.ok(requests.includes("GET /app.js"));
    for (const request of requests) {
      // Reading a linked page is fine. Calling the API, the login or the database isn't.
      assert.match(request, /^GET \/(?!api|rest|auth)/, request);
    }
    assert.match(sent[0], /exposed secret/);
    assert.ok(!sent[0].includes("sk_live"), "the email must not contain any part of the key");
  } finally {
    server.close();
  }
});

test("a site that can't be scanned is a failure, not a clean result", async () => {
  const { options, sent } = optionsFor("http://127.0.0.1/", passiveScan);
  const [result] = await runFunnel(options);
  assert.equal(result.outcome, "failed");
  assert.match(result.error!, /isn't on the public internet/);
  assert.equal(sent.length, 0);
});
