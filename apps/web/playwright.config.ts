import { defineConfig, devices } from "@playwright/test";

const PORT = process.env.E2E_PORT ?? "3100";
const baseURL = `http://127.0.0.1:${PORT}`;

/**
 * Runs against `next dev`, not `next start`/`next build`: Next sets
 * NODE_ENV=production for a build, and apps/web/lib/env.ts's
 * isProductionEnv() then refuses the non-production dev-mode unlock path
 * these tests rely on (see e2e/README.md for why there's no real Stripe
 * checkout here). Dev mode is slower to boot but is the only mode this
 * suite can run in without a real Stripe test account.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  // Proving (or failing to prove) site ownership makes real network calls
  // (DNS + two HTTP requests, see apps/scanner/src/ownership.ts) — the
  // default 5s assertion timeout is too tight for that round trip.
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      E2E_TEST_MODE: "1",
      NODE_ENV: "development",
      // Deliberately unset: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
      // STRIPE_PRICE_UNLOCK — see e2e/README.md.
    },
  },
});
