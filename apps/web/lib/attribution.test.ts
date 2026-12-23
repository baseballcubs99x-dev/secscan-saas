import assert from "node:assert/strict";
import { test } from "node:test";
import { getAttributionSource } from "./attribution";

test("getAttributionSource passes through an allowed source", () => {
  assert.equal(getAttributionSource("outreach-email"), "outreach-email");
  assert.equal(getAttributionSource("badge"), "badge");
  assert.equal(getAttributionSource("ph-launch"), "ph-launch");
  assert.equal(getAttributionSource("seo"), "seo");
  assert.equal(getAttributionSource("twitter"), "twitter");
});

test("getAttributionSource falls back to 'direct' for missing or unrecognized values", () => {
  assert.equal(getAttributionSource(null), "direct");
  assert.equal(getAttributionSource(undefined), "direct");
  assert.equal(getAttributionSource(""), "direct");
  assert.equal(getAttributionSource("some-other-source"), "direct");
  assert.equal(getAttributionSource("'; DROP TABLE scans; --"), "direct");
});
