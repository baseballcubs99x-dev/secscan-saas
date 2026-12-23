import type Stripe from "stripe";
import { NextResponse } from "next/server";
import { unlockScan } from "../../../../lib/store";
import { getStripe } from "../../../../lib/stripe";

export async function POST(request: Request) {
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
      const unlocked = await unlockScan(scanId);
      if (!unlocked) {
        // Report failure so Stripe retries the webhook instead of treating
        // this payment as fulfilled while the scan stays locked forever.
        return NextResponse.json({ error: `unlockScan failed for ${scanId}` }, { status: 500 });
      }
    }
  }

  return NextResponse.json({ received: true });
}
