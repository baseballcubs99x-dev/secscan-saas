import assert from "node:assert/strict";
import { test } from "node:test";
import { runFunnel } from "./pipeline";
import { Ledger, RejectedError } from "./send";
import { parseFounderList } from "./sources/founderList";
import { sampleScan } from "./sources/sample";

const CLEAN = "https://clean.example"; // sampleScan finds nothing here

test("reads a spreadsheet export", () => {
  const csv = '\uFEFFEmail,Name,Notes,URL\r\nJo@app.example,"Jo\'s ""Best"" App, Inc",hi,https://app.example\r\n\r\n,,,\r\nal@two.example,Two,"line\nbreak",HTTPS://two.example/x\r\n';
  assert.deepEqual(parseFounderList(csv), [
    { name: 'Jo\'s "Best" App, Inc', url: "https://app.example", contactEmail: "Jo@app.example", requested: true },
    { name: "Two", url: "HTTPS://two.example/x", contactEmail: "al@two.example", requested: true },
  ]);
});

test("reports every problem at once instead of running part of the list", () => {
  assert.throws(() => parseFounderList("name,site\nA,https://a.example"), /Missing: url, email/);
  assert.throws(() => parseFounderList(""), /Missing: name, url, email/);
  assert.throws(() => parseFounderList("name,url,email\n"), /no founders/);
  assert.throws(
    () => parseFounderList("name,url,email\n,a.example,a@a.example\nB,javascript:alert(1),nope\nC,https://c.example,c@c.example"),
    (err: Error) => {
      for (const part of ["row 2: no name", 'row 2: "a.example"', 'row 3: "javascript:alert(1)"', 'row 3: "nope"']) {
        assert.ok(err.message.includes(part), part);
      }
      return !err.message.includes("row 4");
    },
  );
});

function run(csv: string, overrides: Partial<Parameters<typeof runFunnel>[0]> = {}) {
  const sent: { to: string; subject: string; text: string }[] = [];
  const ledger = new Ledger();
  const results = runFunnel({
    launches: parseFounderList(csv),
    scan: sampleScan,
    reportLink: async () => "https://secscan.example/scan/abc",
    send: async (to, email) => void sent.push({ to, ...email }),
    ledger,
    maxPerHour: 10,
    postalAddress: "1 Main St",
    ...overrides,
  });
  return { sent, ledger, outcomes: results.then((all) => all.map((r) => r.outcome)) };
}

test("founders who asked get results for each app, even a clean one", async () => {
  const { sent, outcomes } = run(`name,url,email\nOne,https://one.example,jo@one.example\nClean,${CLEAN},jo@one.example`);
  assert.deepEqual(await outcomes, ["emailed", "emailed"]);
  assert.equal(sent[0].subject, "Your SecScan results for One: 3 possible security issues");
  assert.match(sent[0].text, /You asked us to check One/);
  assert.equal(sent[1].subject, "Your SecScan results for Clean: no possible security issues");
  assert.match(sent[1].text, /only looks for secret keys/);
  assert.doesNotMatch(sent[1].text, /found no possible security issues:|details out of this email/);
  for (const { text } of sent) assert.match(text, /unsubscribe[^]*1 Main St/);
});

test("a clean but partial scan says so", async () => {
  const coverage = { complete: false, pagesChecked: 1, scriptsFound: 9, scriptsChecked: 4 };
  const { sent, outcomes } = run(`name,url,email\nClean,${CLEAN},jo@one.example`, {
    scan: async (url) => ({ ...(await sampleScan(url)), coverage }),
  });
  await outcomes;
  assert.match(sent[0].text, /may be problems we didn't see/);
});

test("opt-outs still win, and one refused email doesn't erase another", async () => {
  const csv = "name,url,email\nOne,https://one.example,jo@one.example\nTwo,https://two.example,jo@one.example";
  const ledger = new Ledger();
  ledger.optOut("jo@one.example");
  assert.deepEqual(await run(csv, { ledger }).outcomes, ["opted out", "opted out"]);

  let calls = 0;
  const second = run(csv, {
    send: async () => {
      if (++calls === 2) throw new RejectedError("no");
    },
  });
  assert.deepEqual(await second.outcomes, ["emailed", "failed"]);
  assert.equal(second.ledger.hasContactedSite("https://one.example"), true);
  assert.equal(second.ledger.hasContactedSite("https://two.example"), false);
});
