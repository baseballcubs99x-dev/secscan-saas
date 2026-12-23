import { NextResponse } from "next/server";
import { getStripe } from "../../../lib/stripe";
import { getUserIdFromRequest } from "../../../lib/supabase";
import { getSubscriptionForUser } from "../../../lib/subscriptions";

/**
 * Sends a signed-in subscriber to Stripe's own billing portal, so cancelling
 * or updating payment details never needs a custom flow here — Stripe hosts
 * it and tells us about the result via the webhook.
 */
export async function POST(request: Request) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const subscription = await getSubscriptionForUser(userId);
  if (!subscription) {
    return NextResponse.json({ error: "No subscription to manage" }, { status: 404 });
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json({ error: "Payments aren't configured yet" }, { status: 503 });
  }

  const origin = request.headers.get("origin") ?? new URL(request.url).origin;
  const portalSession = await stripe.billingPortal.sessions.create({
    customer: subscription.stripeCustomerId,
    return_url: `${origin}/account`,
  });

  return NextResponse.json({ url: portalSession.url });
}
