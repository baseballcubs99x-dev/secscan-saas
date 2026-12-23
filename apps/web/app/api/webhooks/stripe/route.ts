import type Stripe from "stripe";
import { NextResponse } from "next/server";
import { unlockScan } from "../../../../lib/store";
import { getStripe } from "../../../../lib/stripe";
import { upsertSubscription } from "../../../../lib/subscriptions";

export interface StripeWebhookDeps {
  /** Overridable so tests don't make a real Stripe API call. */
  retrieveSubscription?: (stripe: Stripe, id: string) => Promise<Stripe.Subscription>;
}

export async function POST(request: Request, deps: StripeWebhookDeps = {}) {
  const retrieveSubscription =
    deps.retrieveSubscription ?? ((stripe, id) => stripe.subscriptions.retrieve(id));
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

  if (
    event.type === "customer.subscription.created" ||
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    const eventSubscription = event.data.object as Stripe.Subscription;
    // Set on the Subscription object by checkout's subscription_data.metadata
    // (see app/api/checkout/route.ts) — it survives renewals and status
    // changes, so every one of these events carries it, not just the first.
    const userId = eventSubscription.metadata?.userId;
    if (userId) {
      // Stripe doesn't guarantee webhook delivery order: a "created" event
      // delayed behind a later "deleted" one would otherwise reactivate an
      // already-cancelled subscription if we trusted each event's own
      // payload. Fetch the subscription's current status from Stripe
      // instead, so whichever event arrives last, the stored status always
      // reflects what's true now. A cancelled subscription still has a
      // retrievable record on Stripe's side, so this works for "deleted"
      // too; only fall back to the event's own object if the fetch itself
      // fails.
      let current: Stripe.Subscription;
      try {
        current = await retrieveSubscription(stripe, eventSubscription.id);
      } catch {
        current = eventSubscription;
      }
      await upsertSubscription({
        userId,
        stripeCustomerId: typeof current.customer === "string" ? current.customer : current.customer.id,
        stripeSubscriptionId: current.id,
        status: current.status,
      });
    }
  }

  return NextResponse.json({ received: true });
}
