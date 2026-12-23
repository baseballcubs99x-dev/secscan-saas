import assert from "node:assert/strict";
import { test } from "node:test";
import { runFunnel } from "./pipeline";
import { reportSaver } from "./report";
import { Ledger } from "./send";
import { sampleLaunches, sampleScan } from "./sources/sample";

const replying = (res: () => Response) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: URL, init: RequestInit) => (calls.push({ url: String(url), init }), res())) as typeof fetch;
  return { calls, save: reportSaver({ webBaseUrl: "https://secscan.example", secret: "s3cret", fetch: fake }) };
};

test("sends the report with the secret and returns a full link", async () => {
  const { calls, save } = replying(() => Response.json({ id: "abc", reportLink: "/scan/abc" }));
  const report = await sampleScan("https://app.example");
  assert.equal(await save(report), "https://secscan.example/scan/abc");
  assert.equal(calls[0].url, "https://secscan.example/api/internal/import-scan");
  assert.equal(new Headers(calls[0].init.headers).get("x-internal-secret"), "s3cret");
  assert.deepEqual(JSON.parse(calls[0].init.body as string), { report });
});

test("fails clearly on errors and unexpected links", async () => {
  const report = await sampleScan("https://app.example");
  const cases: [Response, RegExp][] = [
    [Response.json({ error: "Unauthorized" }, { status: 401 }), /401 Unauthorized/],
    [new Response("<html>oops</html>", { status: 500 }), /failed: 500$/],
    [Response.json({ id: "abc" }), /no link returned/],
    [Response.json({ reportLink: "https://evil.example/scan/abc" }), /unexpected link/],
  ];
  for (const [res, expected] of cases) await assert.rejects(replying(() => res).save(report), expected);
});

test("refuses a missing secret, or sending it without https", () => {
  assert.throws(() => reportSaver({ webBaseUrl: "https://secscan.example", secret: "" }), /FUNNEL_INTERNAL_SECRET/);
  assert.throws(() => reportSaver({ webBaseUrl: "http://secscan.example", secret: "x" }), /https/);
  assert.doesNotThrow(() => reportSaver({ webBaseUrl: "http://localhost:3000", secret: "x" }));
});

test("no email goes out when the report can't be saved, and it can be retried", async () => {
  const { save } = replying(() => Response.json({ error: "down" }, { status: 500 }));
  const ledger = new Ledger();
  let sent = 0;
  const results = await runFunnel({
    launches: [sampleLaunches[0]],
    scan: sampleScan,
    reportLink: save,
    send: async () => void sent++,
    ledger,
    maxPerHour: 10,
    postalAddress: "1 Main St",
  });
  assert.equal(results[0].outcome, "failed");
  assert.equal(sent, 0);
  assert.equal(ledger.hasContactedSite(sampleLaunches[0].url), false);
});
