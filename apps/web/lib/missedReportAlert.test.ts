import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";
import Stripe from "stripe";
import mockReport from "@secscan/shared/mock-report.json";
import type { ScanReport } from "@secscan/shared/types";
import { POST as stripeWebhook } from "../app/api/webhooks/stripe/route";
import { reportMissedReport } from "./missedReportAlert";
import { getUnlockedReport } from "./reportAccess";
import { saveScan, unlockScan } from "./store";

const SETTINGS = {
  RESEND_API_KEY: "test-key",
  ALERT_EMAIL_TO: "a@example.test, b@example.test",
  ALERT_EMAIL_FROM: "alerts@example.test",
  STRIPE_SECRET_KEY: "sk_test_dummy",
  STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
};
const real = { fetch: globalThis.fetch, consoleError: console.error, env: { ...process.env } };

interface Email {
  url: string;
  headers: Record<string, string>;
  body: { from: string; to: string[]; subject: string; text: string };
}
let emails: Email[];
let logged: string[];
let resend: () => Promise<Response>;

beforeEach(() => {
  Object.assign(process.env, SETTINGS);
  emails = [];
  logged = [];
  resend = async () => Response.json({ id: "email-1" });
  console.error = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    emails.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    return resend();
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = real.fetch;
  console.error = real.consoleError;
  for (const name of Object.keys(SETTINGS)) {
    if (real.env[name] === undefined) delete process.env[name];
    else process.env[name] = real.env[name];
  }
});

function payment(session: Record<string, unknown>): Request {
  const payload = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_test_1", ...session } } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: SETTINGS.STRIPE_WEBHOOK_SECRET });
  return new Request("http://localhost/api/webhooks/stripe", {
    method: "POST",
    body: payload,
    headers: { "stripe-signature": signature },
  });
}

async function seedScan(): Promise<string> {
  const id = randomUUID();
  await saveScan(id, { ...(mockReport as ScanReport), scannedAt: new Date().toISOString() });
  return id;
}

test("a payment whose scan can't be unlocked emails everyone on the list, and Stripe still retries", async () => {
  const scanId = randomUUID();
  const res = await stripeWebhook(
    payment({ metadata: { scanId }, payment_status: "paid", customer_details: { email: "customer@example.test" } }),
  );
  assert.equal(res.status, 500);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].url, "https://api.resend.com/emails");
  assert.deepEqual(emails[0].body.to, ["a@example.test", "b@example.test"]);
  assert.match(emails[0].body.text, new RegExp(scanId));
  assert.match(emails[0].body.text, /cs_test_1/);
  assert.doesNotMatch(JSON.stringify(emails[0].body), /customer@example/, "the customer's address stays out of the email");
});

test("a database error is not repeated in the email", async () => {
  const res = await stripeWebhook(payment({ metadata: { scanId: randomUUID() }, payment_status: "paid" }), {
    unlockScan: async () => {
      throw new Error("private database detail");
    },
  });
  assert.equal(res.status, 500);
  assert.equal(emails.length, 1);
  assert.doesNotMatch(JSON.stringify(emails[0]), /private database detail/);
  assert.ok(logged.some((line) => line.includes("private database detail")), "the exact error is still logged");
});

test("retries send the same key and content, so Resend delivers one email; another payment gets its own", async () => {
  const scanId = randomUUID();
  const paid = { metadata: { scanId }, payment_status: "paid" };
  await stripeWebhook(payment(paid));
  await stripeWebhook(payment(paid));
  await stripeWebhook(payment({ ...paid, id: "cs_test_2" }));
  const [first, retry, other] = emails;
  assert.deepEqual(retry, first);
  assert.notEqual(other.headers["Idempotency-Key"], first.headers["Idempotency-Key"]);
});

test("a payment that names no scan is accepted, because a retry can't fix it, and emailed", async () => {
  const res = await stripeWebhook(payment({ payment_status: "paid" }));
  assert.equal(res.status, 200);
  assert.equal(emails.length, 1);
  assert.match(emails[0].body.subject, /no report attached/);
});

test("no email when the report unlocks, or when the money hasn't arrived", async () => {
  const scanId = await seedScan();
  assert.equal((await stripeWebhook(payment({ metadata: { scanId }, payment_status: "paid" }))).status, 200);
  assert.equal((await stripeWebhook(payment({ metadata: { scanId: randomUUID() }, payment_status: "unpaid" }))).status, 200);
  assert.equal((await stripeWebhook(payment({ payment_status: "unpaid" }))).status, 200);
  assert.equal(emails.length, 0);
});

test("nobody can trigger an email with a forged payment", async () => {
  const forged = payment({ metadata: { scanId: randomUUID() }, payment_status: "paid" });
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_something_else";
  assert.equal((await stripeWebhook(forged)).status, 400);
  assert.equal(emails.length, 0);
});

test("a broken ownership check emails us only for a paid scan, not for a customer who hasn't proved it yet", async () => {
  const scanId = await seedScan();
  const broken = {
    getUserId: async () => "customer",
    verifyOwnership: async () => {
      throw new Error("Set SCANNER_OWNERSHIP_SECRET");
    },
  };
  const request = new Request("http://localhost/");
  assert.equal((await getUnlockedReport(request, scanId, broken)).status, 402);
  assert.equal(emails.length, 0);

  await unlockScan(scanId);
  const unproven = { verified: false as const, host: "example.test", problems: { tag: "", file: "", dns: "" } };
  assert.equal(
    (await getUnlockedReport(request, scanId, { ...broken, verifyOwnership: async () => unproven })).status,
    403,
  );
  assert.equal(emails.length, 0);

  assert.equal((await getUnlockedReport(request, scanId, broken)).status, 500);
  assert.equal(emails.length, 1);
  assert.match(emails[0].body.text, new RegExp(scanId));
  assert.ok(!emails[0].body.text.includes((mockReport as ScanReport).url), "the site's address stays out of the email");
});

test("a failed or unset email never breaks the request, and says so in the server log without the key", async () => {
  const missed = { problem: "not-unlocked", scanId: "scan-1" } as const;

  resend = async () => Response.json({}, { status: 403 });
  await reportMissedReport("test", new Error("x"), missed);
  assert.ok(logged.some((line) => line.includes("HTTP 403")));

  resend = async () => {
    throw new Error("network down");
  };
  await reportMissedReport("test", new Error("x"), missed);
  assert.ok(logged.some((line) => line.includes("network down")));

  const sent = emails.length;
  delete process.env.ALERT_EMAIL_TO;
  await reportMissedReport("test", new Error("x"), missed);
  assert.equal(emails.length, sent);
  assert.ok(logged.some((line) => line.includes("not emailed")));
  assert.ok(!logged.some((line) => line.includes(SETTINGS.RESEND_API_KEY)));
});
