import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

/** A fresh, never-used email for one test's Supabase Auth account. */
export function freshEmail(): string {
  return `e2e-${randomUUID()}@example.com`;
}

export const TEST_PASSWORD = "e2e-test-password-not-real";

/** Signs up a brand-new account on /account and waits for the signed-in view. */
export async function signUp(page: Page, email: string, password = TEST_PASSWORD): Promise<void> {
  await page.goto("/account");
  // AuthForm defaults to sign-in mode; its mode toggle is itself a button
  // whose accessible name *contains* "Sign up" ("Need an account? Sign
  // up"), so an un-exact match clicks the toggle instead of ever
  // submitting the form. Exact match on the real submit button avoids that.
  await page.getByRole("button", { name: "Need an account? Sign up" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  // The local Supabase instance this suite runs against has email
  // confirmation turned off, so sign-up itself returns a session —
  // no inbox to check.
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
}

/** Pastes a URL on the landing page and waits for the resulting /scan/:id page. */
export async function scanUrl(page: Page, url: string): Promise<string> {
  await page.goto("/");
  await page.getByPlaceholder("https://your-app.com").fill(url);
  await page.getByRole("button", { name: /scan/i }).click();
  await page.waitForURL(/\/scan\/[0-9a-f-]+$/, { timeout: 30_000 });
  const match = /\/scan\/([0-9a-f-]+)/.exec(page.url());
  if (!match) throw new Error(`Unexpected scan URL: ${page.url()}`);
  return match[1];
}

/**
 * Clicks the $29 unlock button (the app's non-production dev-mode path —
 * see e2e/README.md) and waits for the unlocked view. Dev-mode's redirect
 * carries no `?unlocked=1` (that query only exists on Stripe's own
 * success_url), so wait for the button itself to disappear instead.
 */
export async function unlockReport(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Unlock full report — $29" }).click();
  await expect(page.getByRole("button", { name: "Unlock full report — $29" })).toHaveCount(0, {
    timeout: 15_000,
  });
}

/**
 * supabase-js keeps its session in localStorage under a `sb-*-auth-token`
 * key (the exact name depends on the project URL) rather than a cookie, so
 * a direct fetch from the page needs to read it out and add the
 * Authorization header itself — the same thing app code already does
 * before calling /api/scan/:id/report (see FullReport.tsx).
 */
async function getAccessToken(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith("sb-") || !key.endsWith("-auth-token")) continue;
      const value = localStorage.getItem(key);
      if (!value) continue;
      try {
        return (JSON.parse(value) as { access_token?: string }).access_token ?? null;
      } catch {
        continue;
      }
    }
    return null;
  });
  if (!token) throw new Error("No Supabase session in localStorage — sign in first");
  return token;
}

/** Calls the test-only ownership stub for the signed-in page's current session. See the route's own comment for why this exists. */
export async function verifyOwnershipForTest(page: Page, scanId: string): Promise<void> {
  const token = await getAccessToken(page);
  const result = await page.evaluate(
    async ({ id, accessToken }) => {
      const res = await fetch("/api/test/verify-ownership", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ scanId: id }),
      });
      return { status: res.status, body: await res.json() };
    },
    { id: scanId, accessToken: token },
  );
  if (result.status !== 200) {
    throw new Error(`verify-ownership stub failed: ${result.status} ${JSON.stringify(result.body)}`);
  }
}
