import { test, expect, type Page } from "@playwright/test";
import { LEAKY_SITE_FINDING, leakySiteUrl } from "./scanTarget";
import { freshEmail, scanUrl, signUp, unlockReport, verifyOwnershipForTest } from "./helpers";

/**
 * Scenarios 3-5 need a real, signed-in Supabase session (FullReport.tsx
 * only ever calls the report API with a real access token) — see
 * e2e/README.md for why that's a local Supabase instance, not a mock, and
 * why that means Docker. Scenarios 1-2 need neither and always run.
 */
const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

/**
 * The real user-facing path this project has shipped broken more than
 * once: scan -> pay -> unlock -> prove ownership -> see the real report.
 * Two separate bugs this session already found and fixed were exactly
 * "a locked or paid-but-unverified view leaks a finding's title" — see
 * PR #22 and lib/reportAccess.ts's own comment. These tests check the
 * actual bytes a browser receives, not just what's rendered, because
 * that's exactly how both leaks slipped past a glance at the page.
 */

/** Every response body seen during a page's lifetime, for leak-checking. */
function collectResponseBodies(page: Page): { bodies: () => Promise<string[]> } {
  const pending: Promise<string>[] = [];
  page.on("response", (response) => {
    const url = response.url();
    // Scripts/fonts/etc. can't contain a server-rendered finding; skip them
    // so a binary or huge asset never makes this collector throw or stall.
    if (!/^(document|xhr|fetch)$/.test(response.request().resourceType())) return;
    pending.push(
      response
        .text()
        .catch(() => ""),
    );
  });
  return { bodies: () => Promise.all(pending) };
}

async function assertNoFindingLeak(page: Page, bodies: string[]) {
  const html = await page.content();
  const haystacks = [html, ...bodies];
  for (const text of haystacks) {
    expect(text).not.toContain(LEAKY_SITE_FINDING.title);
    expect(text).not.toContain(LEAKY_SITE_FINDING.secretFragment);
    // The fixPrompt is built from the title too, but check its distinctive
    // own text in case that ever changes independently.
    expect(text).not.toContain("in AWS IAM, create a new access key");
  }
}

test.describe.serial("scan -> pay -> unlock -> verify", () => {
  let page: Page;
  let scanId: string;
  let watcher: ReturnType<typeof collectResponseBodies>;
  const ownerEmail = freshEmail();

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
  });

  test.afterAll(async () => {
    await page.close();
  });

  test("1. pasting a URL shows the free teaser: a count and categories, never a finding's title", async () => {
    watcher = collectResponseBodies(page);
    scanId = await scanUrl(page, leakySiteUrl());

    await expect(page.getByRole("heading", { name: /1 issue found/ })).toBeVisible();
    await expect(page.getByText(/Highest severity:\s*high/i)).toBeVisible();
    await expect(page.getByText(/exposed secret: 1/i)).toBeVisible();

    await assertNoFindingLeak(page, await watcher.bodies());
  });

  test("2. paying for the $29 unlock moves the scan to unlocked, but still shows no finding content", async () => {
    watcher = collectResponseBodies(page);
    await unlockReport(page);

    // Still no sign-in yet: FullReport's own signed-out gate.
    await expect(page.getByRole("heading", { name: "Sign in to view your report" })).toBeVisible();
    await assertNoFindingLeak(page, await watcher.bodies());
  });

  test("3. signed in but not yet proven as the site's owner: still no finding content anywhere", async () => {
    test.skip(!hasSupabase, "needs a local Supabase instance - see e2e/README.md");
    watcher = collectResponseBodies(page);
    await signUp(page, ownerEmail);
    await page.goto(`/scan/${scanId}`);

    await expect(page.getByRole("heading", { name: "Prove you own this site to see your report" })).toBeVisible();
    await assertNoFindingLeak(page, await watcher.bodies());
  });

  test("4. proving ownership reveals the real finding", async () => {
    test.skip(!hasSupabase, "needs a local Supabase instance - see e2e/README.md");
    await verifyOwnershipForTest(page, scanId);
    await page.getByRole("button", { name: "I've added it — check again" }).click();

    await expect(page.getByText(LEAKY_SITE_FINDING.title)).toBeVisible();
    await expect(page.getByText(LEAKY_SITE_FINDING.secretFragment.slice(0, 8), { exact: false })).toBeVisible();
  });

  test("5. a second, never-verified account can't see those findings on the same report", async ({ browser }) => {
    test.skip(!hasSupabase, "needs a local Supabase instance - see e2e/README.md");
    const otherPage = await browser.newPage();
    try {
      await signUp(otherPage, freshEmail());
      const watcher2 = collectResponseBodies(otherPage);
      await otherPage.goto(`/scan/${scanId}`);

      // FullReport's access check is async (it calls /api/scan/:id/report
      // client-side after mount); wait for it to settle into a terminal
      // state before asserting anything, or this check runs before the
      // request even fires and passes for the wrong reason.
      await expect(otherPage.getByText("Checking your access to this finding…")).toHaveCount(0, {
        timeout: 10_000,
      });

      // Whatever the gate shows for a stranger (signed-out-style "prove it" or
      // an error), the one property that must always hold: no finding content.
      await assertNoFindingLeak(otherPage, await watcher2.bodies());
      await expect(otherPage.getByText(LEAKY_SITE_FINDING.title)).toHaveCount(0);
    } finally {
      await otherPage.close();
    }
  });
});
