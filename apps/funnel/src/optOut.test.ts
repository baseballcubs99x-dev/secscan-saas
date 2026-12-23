import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { recordOptOuts } from "./optOut";
import { Ledger, LEDGER_PATH } from "./send";

const tempLedger = () => join(mkdtempSync(join(tmpdir(), "funnel-")), "ledger.json");

test("records new opt-outs and says which were already there", () => {
  const path = tempLedger();
  assert.equal(recordOptOuts(["A@example.com", "a@example.com"], path), "Opted out: a@example.com");
  assert.equal(
    recordOptOuts(["a@example.com", "o'b+x@sub.example.co"], path),
    "Already opted out: a@example.com\nOpted out: o'b+x@sub.example.co",
  );
  assert.ok(new Ledger(path).hasOptedOut("a@example.com"));
  assert.deepEqual(readdirSync(dirname(path)), ["ledger.json"], "no temp file left behind");
});

test("one bad address means nothing is saved", () => {
  const path = tempLedger();
  for (const bad of ["", "nope", "a@b", "a@b..com", "a@@b.com", "A <a@b.com>", "a@b.com,c@d.com", "--help"]) {
    assert.throws(() => recordOptOuts(["good@example.com", bad], path), /Nothing was saved/, bad);
  }
  assert.throws(() => recordOptOuts([], path), /Usage/);
  assert.ok(!existsSync(path));
});

test("the command uses the real history file and fails on bad input", () => {
  assert.equal(LEDGER_PATH, join(__dirname, "..", ".data", "ledger.json"));
  // Bad input only: this runs against the real file.
  const { status, stderr } = spawnSync(process.execPath, [...process.execArgv, join(__dirname, "optOut.ts"), "nope"], {
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.match(stderr, /Not a valid email address: "nope"/);
});

test("a run in progress sees a new opt-out and never overwrites it", () => {
  const path = tempLedger();
  const run = new Ledger(path);
  run.record("first@example.com", "https://first.example");

  recordOptOuts(["out@example.com"], path);
  assert.ok(run.hasOptedOut("out@example.com"));

  recordOptOuts(["late@example.com"], path);
  run.record("second@example.com", "https://second.example");
  recordOptOuts(["later@example.com"], path);
  run.forget("second@example.com", "https://second.example");

  const saved = JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(saved.optedOut, ["out@example.com", "late@example.com", "later@example.com"]);
  assert.deepEqual(saved.sent.map((r: { email: string }) => r.email), ["first@example.com"]);
});

test("an older history file without opt-outs still works", () => {
  const path = tempLedger();
  const sent = [{ email: "a@example.com", host: "a.example", sentAt: "2026-01-01T00:00:00.000Z" }];
  writeFileSync(path, JSON.stringify({ sent }));
  recordOptOuts(["b@example.com"], path);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { sent, optedOut: ["b@example.com"] });
});

test("a damaged history file is reported and left alone", () => {
  for (const content of ["", "{oops", "null", "{}", '{"sent":[],"optedOut":"x"}']) {
    const path = tempLedger();
    writeFileSync(path, content);
    assert.throws(() => recordOptOuts(["a@example.com"], path), /is damaged/, content);
    assert.equal(readFileSync(path, "utf8"), content);
  }
});
