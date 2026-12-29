import type Stripe from "stripe";
import { NextResponse } from "next/server";
import { unlockScan } from "../../../../lib/store";
import { getStripe } from "../../../../lib/stripe";
import { reportMissedReport } from "../../../../lib/missedReportAlert";

export interface WebhookDeps {
  unlockScan?: (id: string) => Promise<boolean>;
}

export async function POST(request: Request, deps: WebhookDeps = {}) {
  const unlockScanFn = deps.unlockScan ?? unlockScan;
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const stripe = getStripe();
  if (!secret || !stripe) {
    return NextResponse.json({ error: "Stripe webhook not configured yet" }, { status: 501 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });
  }

  // The raw, unparsed body: a signature is computed over these exact bytes.
  const body = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret);
  } catch (error) {
    return NextResponse.json(
      { error: `Invalid signature: ${(error as Error).message}` },
      { status: 400 }
    );
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object as Stripe.Checkout.Session;
    const scanId = session.metadata?.scanId;
    // "checkout.session.completed" fires as soon as checkout finishes, even
    // for delayed payment methods (bank debits, etc.) whose money hasn't
    // arrived yet — those report payment_status "unpaid" and settle later
    // via a separate "checkout.session.async_payment_succeeded" event. Only
    // unlock once payment has actually cleared, never on "unpaid".
    if (scanId && session.payment_status !== "unpaid") {
      let unlocked: boolean;
      try {
        unlocked = await unlockScanFn(scanId);
      } catch (error) {
        // A paid customer whose report never unlocks costs real money and
        // trust, so this has to go somewhere besides a 500 nobody reads.
        await reportMissedReport("webhook", error, { problem: "not-unlocked", scanId, checkoutId: session.id });
        return NextResponse.json({ error: `unlockScan errored for ${scanId}` }, { status: 500 });
      }
      if (!unlocked) {
        // Report failure so Stripe retries the webhook instead of treating
        // this payment as fulfilled while the scan stays locked forever.
        await reportMissedReport("webhook", new Error("unlockScan found no matching scan"), {
          problem: "not-unlocked",
          scanId,
          checkoutId: session.id,
        });
        return NextResponse.json({ error: `unlockScan failed for ${scanId}` }, { status: 500 });
      }
    } else if (!scanId && session.payment_status !== "unpaid") {
      // Every checkout we create names its scan, so this shouldn't happen.
      // Retrying can't fix it, so accept the event and tell a person.
      await reportMissedReport("webhook", new Error("paid checkout names no scan"), {
        problem: "no-scan",
        checkoutId: session.id,
      });
    }
  }

  return NextResponse.json({ received: true });
}
