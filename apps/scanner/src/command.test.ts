import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type { ScanReport } from "@secscan/shared/types";
import { HELP, runCommand } from "./command";

const REPORT: ScanReport = {
  url: "https://example.test/",
  scannedAt: "2026-12-23T00:00:00.000Z",
  findings: [],
  summary: {
    totalFindings: 0,
    categoryCounts: {
      exposed_secret: 0,
      database_exposure: 0,
      missing_auth: 0,
      missing_rate_limit: 0,
      other: 0,
    },
    highestSeverity: null,
  },
};

async function run(args: string[], scan = async (): Promise<ScanReport> => REPORT) {
  const calls: unknown[][] = [];
  let stdout = "";
  let stderr = "";
  const code = await runCommand(args, {
    scan: (...call) => {
      calls.push(call);
      return scan();
    },
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
  });
  return { code, stdout, stderr, calls };
}

test("prints only the JSON report and scans passively by default", async () => {
  const r = await run(["https://example.test/app"]);
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.stdout), REPORT);
  assert.equal(r.stderr, "");
  assert.deepEqual(r.calls, [["https://example.test/app", { mode: "passive" }]]);
});

test("accepts bare domains, with a port or path", async () => {
  for (const [input, want] of [
    ["example.test", "https://example.test/"],
    ["example.test:8080/a?b=c", "https://example.test:8080/a?b=c"],
    ["localhost:3000", "https://localhost:3000/"],
    ["http://example.test", "http://example.test/"],
  ]) {
    assert.equal((await run([input])).calls[0][0], want);
  }
});

test("--active passes the mode and prints a one-line notice on stderr", async () => {
  for (const args of [["--active", "example.test"], ["example.test", "--active"]]) {
    const r = await run(args);
    assert.equal(r.code, 0);
    assert.deepEqual(r.calls, [["https://example.test/", { mode: "active" }]]);
    assert.match(r.stderr, /^[^\n]*own or have permission to test[^\n]*\n$/);
    assert.deepEqual(JSON.parse(r.stdout), REPORT);
  }
});

test("--help prints help and does not scan", async () => {
  for (const flag of ["--help", "-h"]) {
    const r = await run([flag]);
    assert.deepEqual(r, { code: 0, stdout: HELP, stderr: "", calls: [] });
  }
});

test("wrong usage exits 2 with nothing on stdout and no scan", async () => {
  for (const args of [
    [],
    ["a.test", "b.test"],
    ["--actve", "a.test"],
    ["ftp://a.test"],
    ["file:///etc/passwd"],
    ["javascript:alert(1)"],
    ["http://"],
    ["not a url"],
  ]) {
    const r = await run(args);
    assert.equal(r.code, 2, args.join(" "));
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /^secscan: /);
    assert.deepEqual(r.calls, []);
  }
});

test("rejects a login in the address without repeating it", async () => {
  const r = await run(["https://user:hunter2@a.test"]);
  assert.equal(r.code, 2);
  assert.deepEqual(r.calls, []);
  assert.doesNotMatch(r.stderr, /hunter2/);
});

test("a failed scan exits 1 with one clean line on stderr", async () => {
  const r = await run(["a.test"], async () => {
    throw new Error("could not connect\n\u001b[31mred");
  });
  assert.equal(r.code, 1);
  assert.equal(r.stdout, "");
  assert.equal(r.stderr, "secscan: scan failed: could not connect [31mred\n");
});

// The real entry point, started the way `npx` does. No scan, so no network.
test("the installed command runs through npx", () => {
  const cwd = fileURLToPath(new URL("..", import.meta.url));
  const npx = (...args: string[]) =>
    spawnSync("npx", ["--no", "--", "secscan", ...args], { cwd, encoding: "utf8" });

  const help = npx("--help");
  assert.equal(help.stderr, "");
  assert.equal(help.stdout, HELP);
  assert.equal(help.status, 0);

  const wrong = npx();
  assert.equal(wrong.status, 2);
  assert.equal(wrong.stdout, "");
  assert.match(wrong.stderr, /^secscan: Give one site address\./);
});
