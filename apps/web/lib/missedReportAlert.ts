import { logError } from "./errorLog";

/** Why someone who paid can't open their report, and what we should do about it. */
const PROBLEMS = {
  "not-unlocked": {
    subject: "A customer paid but their report is still locked",
    what: "Stripe confirmed a payment, but our site couldn't unlock the report it was for.",
    todo: "Stripe retries by itself for up to 3 days, so check whether the scan is unlocked now. If not, set unlocked to true on that row of the scans table, or refund the payment.",
  },
  "no-scan": {
    subject: "A payment came in with no report attached",
    what: "Stripe confirmed a payment that doesn't say which scan it was for, so nothing was unlocked. Stripe won't retry this one.",
    todo: "Open the payment in Stripe. If it was for a SecScan report, contact the customer to unlock it or refund them. If the Stripe account also sells something else, ignore this.",
  },
  "ownership-check-broken": {
    subject: "A paid customer can't open their report",
    what: "The check that proves they own the site failed on our side, so the report stays hidden from them.",
    todo: "First check that SCANNER_OWNERSHIP_SECRET is set on the server and at least 32 characters long. If it isn't, every paid customer is affected. If it is, the error_log table has the exact error: a site address that is an IP or has a port number can never be verified, so refund that customer.",
  },
} as const;

export interface MissedReport {
  problem: keyof typeof PROBLEMS;
  scanId?: string;
  /** Stripe Checkout session id, to find the payment. */
  checkoutId?: string;
}

/**
 * Records that a paying customer didn't get their report, and emails us about
 * it: money was taken, and a row in error_log only helps if someone looks.
 *
 * Never throws and gives up on the email after 5 seconds, because it runs
 * inside the request that already failed. The two halves are independent: when
 * Supabase is down, which is a likely reason to be here, the email still goes.
 *
 * The email never holds the customer's address, the scanned site or the error
 * text, only ids to look up.
 */
export async function reportMissedReport(source: string, error: unknown, missed: MissedReport): Promise<void> {
  await Promise.allSettled([logError(source, error, { ...missed }), sendAlert(missed)]);
}

async function sendAlert({ problem, scanId, checkoutId }: MissedReport): Promise<void> {
  const { RESEND_API_KEY: key, ALERT_EMAIL_TO: to, ALERT_EMAIL_FROM: from } = process.env;
  if (!key || !to || !from) {
    console.error("[alert] not emailed: set RESEND_API_KEY, ALERT_EMAIL_TO and ALERT_EMAIL_FROM");
    return;
  }

  const { subject, what, todo } = PROBLEMS[problem];
  const lines = [what, "", `Scan id: ${scanId ?? "none"}`];
  if (checkoutId) lines.push(`Stripe checkout id: ${checkoutId}`);
  lines.push("", `What to do: ${todo}`);

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "User-Agent": "secscan-web",
        // Stripe retries a failed payment event many times, and a customer
        // reloads. Resend sends one email per key every 24 hours, as long as
        // the content is the same, so nothing that varies may go in the email.
        "Idempotency-Key": `missed-report/${problem}/${checkoutId ?? scanId}`.slice(0, 256),
      },
      body: JSON.stringify({ from, to: to.split(",").map((address) => address.trim()), subject, text: lines.join("\n") }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) console.error(`[alert] Resend refused the email: HTTP ${response.status}`);
  } catch (error) {
    console.error("[alert] couldn't reach Resend:", (error as Error).message);
  }
}
