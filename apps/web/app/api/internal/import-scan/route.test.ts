import assert from "node:assert/strict";
import { test } from "node:test";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { getScan } from "../../../../lib/store";
import { POST } from "./route";

const env = process.env as Record<string, string | undefined>;
const SECRET = "test-internal-secret";

function restore(original: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
}

function request(body: unknown, secret?: string): Request {
  const headers: Record<string, string> = {};
  if (secret !== undefined) headers["x-internal-secret"] = secret;
  return new Request("http://localhost/api/internal/import-scan", {
    method: "POST",
    body: JSON.stringify(body),
    headers,
  });
}

test("without FUNNEL_INTERNAL_SECRET configured, returns 501", async () => {
  const original = { FUNNEL_INTERNAL_SECRET: env.FUNNEL_INTERNAL_SECRET };
  try {
    delete env.FUNNEL_INTERNAL_SECRET;
    const res = await POST(request({ report: mockReport }, "anything"));
    assert.equal(res.status, 501);
  } finally {
    restore(original);
  }
});

test("with no secret header at all, returns 401", async () => {
  const original = { FUNNEL_INTERNAL_SECRET: env.FUNNEL_INTERNAL_SECRET };
  try {
    env.FUNNEL_INTERNAL_SECRET = SECRET;
    const res = await POST(request({ report: mockReport }));
    assert.equal(res.status, 401);
  } finally {
    restore(original);
  }
});

test("with the wrong secret, returns 401 - same result whether it's shorter, longer, or just different", async () => {
  const original = { FUNNEL_INTERNAL_SECRET: env.FUNNEL_INTERNAL_SECRET };
  try {
    env.FUNNEL_INTERNAL_SECRET = SECRET;
    for (const wrong of ["wrong", SECRET + "x", SECRET.slice(0, -1), ""]) {
      const res = await POST(request({ report: mockReport }, wrong));
      assert.equal(res.status, 401, `expected 401 for ${JSON.stringify(wrong)}`);
    }
  } finally {
    restore(original);
  }
});

test("with the right secret, saves the scan and returns its id and link", async () => {
  const original = { FUNNEL_INTERNAL_SECRET: env.FUNNEL_INTERNAL_SECRET };
  try {
    env.FUNNEL_INTERNAL_SECRET = SECRET;
    const res = await POST(request({ report: mockReport }, SECRET));
    assert.equal(res.status, 200);
    const body = (await res.json()) as { id: string; reportLink: string };
    assert.equal(body.reportLink, `/scan/${body.id}`);
    const saved = await getScan(body.id);
    assert.equal(saved?.report.url, (mockReport as ScanReport).url);
  } finally {
    restore(original);
  }
});

test("with a missing or invalid report body, returns 400", async () => {
  const original = { FUNNEL_INTERNAL_SECRET: env.FUNNEL_INTERNAL_SECRET };
  try {
    env.FUNNEL_INTERNAL_SECRET = SECRET;
    const res1 = await POST(request({}, SECRET));
    assert.equal(res1.status, 400);
    const res2 = await POST(request({ report: { url: "https://x.test" } }, SECRET));
    assert.equal(res2.status, 400);
  } finally {
    restore(original);
  }
});
