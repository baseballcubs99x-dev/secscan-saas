import assert from "node:assert/strict";
import { test } from "node:test";
import { returnPath, signInLink } from "./returnTo";

const ID = "6d885683-0427-4191-8200-ffd84bcee60b";

test("a sign-in link leads back to the same scan", () => {
  const link = new URL(signInLink(ID), "http://localhost");
  assert.equal(link.pathname, "/account");
  assert.equal(returnPath(link.search), `/scan/${ID}`);
});

test("nothing but one of our scan pages is followed", () => {
  for (const next of [
    "https://evil.example",
    "//evil.example",
    `//evil.example/scan/${ID}`,
    `https://evil.example/scan/${ID}`,
    `/scan/${ID}/../../x`,
    `/scan/${ID}\n`,
    "/\\evil.example",
    "javascript:alert(1)",
    "/account",
    "/scan/not-an-id",
    "",
  ]) {
    assert.equal(returnPath(`?next=${encodeURIComponent(next)}`), null, next);
  }
  assert.equal(returnPath(""), null);
});
