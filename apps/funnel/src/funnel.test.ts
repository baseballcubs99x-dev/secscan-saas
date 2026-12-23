import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import { toTeaser, type ScanReport } from "@secscan/shared/types";
import { renderEmail, type Email } from "./email";
import { runFunnel, type FunnelOptions } from "./pipeline";
import { Ledger, RejectedError, resendSender } from "./send";
import { sampleLaunches, sampleScan } from "./sources/sample";

const report = mockReport as ScanReport;

function setup(overrides: Partial<FunnelOptions> = {}) {
  const sent: { to: string; email: Email }[] = [];
  const scanned: string[] = [];
  const options: FunnelOptions = {
    launches: sampleLaunches,
    scan: async (url) => {
      scanned.push(url);
      return sampleScan(url);
    },
    reportLink: async () => "https://secscan.example/scan/abc",
    send: async (to, email) => void sent.push({ to, email }),
    ledger: new Ledger(),
    maxPerHour: 10,
    postalAddress: "1 Main St",
    ...overrides,
  };
  return { options, sent, scanned };
}

const outcomes = async (options: FunnelOptions) => (await runFunnel(options)).map((r) => r.outcome);
const tempLedger = () => join(mkdtempSync(join(tmpdir(), "funnel-")), "data", "ledger.json");

test("email has counts, link, address and opt-out, but no finding details", () => {
  const input = { launchName: "My\r\nApp", reportLink: "https://x.example/scan/1", postalAddress: "1 Main St" };
  // Pass the full report on purpose: even then, details must not show up.
  const { subject, text } = renderEmail({ ...input, teaser: { ...report, coverage: report.coverage } });
  assert.equal(subject, "We found 3 possible security issues on My App");
  for (const expected of ["1 exposed secret\n", input.reportLink, "1 Main St", "unsubscribe"]) {
    assert.ok(text.includes(expected), expected);
  }
  assert.ok(!text.includes("without authentication"), "empty categories are left out");
  for (const f of report.findings) {
    for (const secret of [f.title, f.detail, f.fixPrompt, f.location!]) {
      assert.ok(!(subject + text).includes(secret), secret);
    }
  }
  assert.deepEqual(renderEmail({ ...input, teaser: toTeaser(report) }), { subject, text });
});

test("sample launches cover each path, and skipped sites aren't scanned", async () => {
  const { options, sent, scanned } = setup();
  assert.deepEqual(await outcomes(options), [
    "emailed",
    "already contacted",
    "no contact",
    "no findings",
    "emailed",
  ]);
  assert.deepEqual(sent.map((s) => s.to), ["founder@example.com", "maker@example.net"]);
  assert.equal(scanned.length, 3);
});

test("a partial scan is never presented as the full picture", async () => {
  const coverage = { complete: false, pagesChecked: 1, scriptsFound: 9, scriptsChecked: 4 };
  const { options, sent } = setup({
    launches: [sampleLaunches[0], sampleLaunches[3]],
    scan: async (url) => ({ ...(await sampleScan(url)), coverage }),
  });
  assert.deepEqual(await outcomes(options), ["emailed", "no findings, partial scan"]);
  assert.match(sent[0].email.text, /only read part of the site/);

  const full = setup({ scan: async (url) => ({ ...(await sampleScan(url)), coverage: { ...coverage, complete: true } }) });
  await runFunnel(full.options);
  assert.doesNotMatch(full.sent[0].email.text, /only read part/);
});

test("an opt-out that arrives during the scan still counts", async () => {
  const ledger = new Ledger();
  const { options, sent } = setup({
    launches: [sampleLaunches[0]],
    ledger,
    scan: async (url) => (ledger.optOut("founder@example.com"), sampleScan(url)),
  });
  assert.deepEqual(await outcomes(options), ["opted out"]);
  assert.equal(sent.length, 0);
});

test("hourly cap holds launches back, and frees up after an hour", async () => {
  const { options, sent } = setup({ maxPerHour: 1 });
  assert.equal((await outcomes(options)).at(-1), "hourly cap reached");
  assert.equal(sent.length, 1);
  assert.equal(options.ledger.sentInLastHour(Date.now() + 61 * 60 * 1000), 0);
});

test("looks up missing contacts, but not for sites it won't email", async () => {
  const lookedUp: string[] = [];
  const launch = { name: "App", url: "https://app.example" };
  const { options, sent } = setup({
    launches: [launch, launch, { name: "None", url: "https://none.example" }],
    findContact: async (url) => (lookedUp.push(url), url === launch.url ? "hi@app.example" : undefined),
  });
  assert.deepEqual(await outcomes(options), ["emailed", "already contacted", "no contact"]);
  assert.equal(sent[0].to, "hi@app.example");
  assert.deepEqual(lookedUp, [launch.url, "https://none.example"]);
});

test("history and opt-outs survive a restart", async () => {
  const path = tempLedger();
  await runFunnel(setup({ ledger: new Ledger(path) }).options);
  new Ledger(path).optOut("Clean@example.com");

  const second = setup({ ledger: new Ledger(path) });
  assert.deepEqual(await outcomes(second.options), [
    "already contacted",
    "already contacted",
    "no contact",
    "opted out",
    "already contacted",
  ]);
  assert.equal(second.sent.length, 0);
});

test("a corrupt history file stops the run instead of starting over", () => {
  const path = join(mkdtempSync(join(tmpdir(), "funnel-")), "ledger.json");
  writeFileSync(path, "{oops");
  assert.throws(() => new Ledger(path));
});

test("a refused send can be retried, an unclear one can't, and the run continues", async () => {
  for (const [error, contacted] of [
    [new RejectedError("bad address"), false],
    [new Error("timed out"), true],
  ] as const) {
    const { options } = setup({
      launches: [sampleLaunches[0], sampleLaunches[4]],
      send: async (to) => {
        if (to === "founder@example.com") throw error;
      },
    });
    assert.deepEqual(await outcomes(options), ["failed", "emailed"]);
    assert.equal(options.ledger.hasContacted("founder@example.com"), contacted);
  }
});

test("resendSender passes the email on and sorts errors", async () => {
  const calls: unknown[] = [];
  const fake = (error: { name: string; message: string } | null) =>
    resendSender(
      { emails: { send: async (p: unknown) => (calls.push(p), { data: null, error }) } } as never,
      "hi@secscan.example",
      "replies@secscan.example",
    );
  const email = { subject: "s", text: "t" };
  await fake(null)("a@example.com", email);
  assert.deepEqual(calls, [
    {
      from: "hi@secscan.example",
      to: "a@example.com",
      reply_to: "replies@secscan.example",
      headers: { "List-Unsubscribe": "<mailto:replies@secscan.example?subject=unsubscribe>" },
      ...email,
    },
  ]);
  for (const bad of ["", "SecScan <hi@secscan.example>", "hi@secscan.example\r\nBcc: x@example.com"]) {
    assert.throws(() => resendSender({} as never, "hi@secscan.example", bad), /replyTo/);
  }
  await assert.rejects(fake({ name: "validation_error", message: "no" })("a@example.com", email), RejectedError);
  await assert.rejects(
    fake({ name: "application_error", message: "network" })("a@example.com", email),
    (err) => !(err instanceof RejectedError),
  );
});
