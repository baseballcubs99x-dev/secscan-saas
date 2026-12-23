import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowed, parseRobots } from "./robots";

const allowed = (robots: string, path: string) =>
  isAllowed(parseRobots(robots, "SecScan"), new URL(path, "http://site.test"));

test("our own group replaces the wildcard group", () => {
  const robots = "User-agent: *\nDisallow: /\n\nUser-agent: secscan/2.0\nDisallow: /private";
  assert.equal(allowed(robots, "/"), true);
  assert.equal(allowed(robots, "/private/x"), false);
  assert.equal(allowed("User-agent: *\nDisallow: /\nUser-agent: SecScan\nDisallow:", "/a"), true);
  assert.equal(allowed("User-agent: SecScanner\nDisallow: /", "/a"), true);
});

test("consecutive user-agent lines share a group, and split groups combine", () => {
  const robots = "User-agent: other\nUser-agent: SecScan\nDisallow: /a\n\nUser-agent: SecScan\nDisallow: /b";
  assert.equal(allowed(robots, "/a"), false);
  assert.equal(allowed(robots, "/b"), false);
  assert.equal(allowed(robots, "/c"), true);
});

test("the longest match wins and allow wins a tie", () => {
  const robots = "User-agent: *\nDisallow: /app\nAllow: /app/public\nDisallow: /same\nAllow: /same";
  assert.equal(allowed(robots, "/app/x"), false);
  assert.equal(allowed(robots, "/app/public/x"), true);
  assert.equal(allowed(robots, "/same"), true);
});

test("wildcards, end anchors and query strings", () => {
  const robots = "User-agent: *\nDisallow: /*.js$\nDisallow: /a*b*c\nDisallow: /*?token=";
  assert.equal(allowed(robots, "/x/app.js"), false);
  assert.equal(allowed(robots, "/x/app.js?v=1"), true);
  assert.equal(allowed(robots, "/a-b-c-d"), false);
  assert.equal(allowed(robots, "/a-c-b"), true);
  assert.equal(allowed(robots, "/page?token=1"), false);
});

test("percent-encoding, comments, case and line endings don't matter", () => {
  const robots = "\uFEFFUSER-AGENT: * # all\r\ndisallow: /caf\u00e9 # closed\r\nDisallow: /%7Euser";
  assert.equal(allowed(robots, "/caf%c3%a9"), false);
  assert.equal(allowed(robots, "/~user"), false);
  assert.equal(allowed(robots, "/open"), true);
});

test("robots.txt itself is always allowed, and an HTML page has no rules", () => {
  assert.equal(allowed("User-agent: *\nDisallow: /", "/robots.txt"), true);
  assert.equal(allowed("<!doctype html><p>Disallow: /</p>", "/"), true);
});

test("a pattern full of wildcards stays fast", () => {
  const started = performance.now();
  allowed(`User-agent: *\nDisallow: /${"*a".repeat(5_000)}*b$`, `/${"a".repeat(8_000)}`);
  assert.ok(performance.now() - started < 1_000);
});
