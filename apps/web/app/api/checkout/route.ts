import { NextResponse } from "next/server";
import { getScan, unlockScan } from "../../../lib/store";
import { isProductionEnv } from "../../../lib/env";
import { getStripe } from "../../../lib/stripe";
import { getAttributionSource } from "../../../lib/attribution";
import { getUserIdFromRequest } from "../../../lib/supabase";
import {
  getSubscriptionForUser,
  hasUnresolvedSubscription,
  upsertSubscription,
} from "../../../lib/subscriptions";

/** Which Stripe Price to sell, and in what mode. */
const PLANS = {
  // The $29 one-time full-report unlock.
  once: { envVar: "STRIPE_PRICE_UNLOCK", mode: "payment" as const },
  // The $19/mo continuous re-scan plan.
  monthly: { envVar: "STRIPE_PRICE_RESCAN", mode: "subscription" as const },
};

// The dev-mode fallback never talks to Stripe, so it has no real customer —
// this sentinel marks that, and is never passed to a real Stripe API call.
const DEV_MODE_CUSTOMER_ID = "dev_mode";

export interface CheckoutDeps {
  getUserId?: (request: Request) => Promise<string | undefined>;
  getSubscription?: typeof getSubscriptionForUser;
  /** Overridable so tests can assert what's sent to Stripe without a real network call. */
  getStripeClient?: typeof getStripe;
}

export async function POST(request: Request, deps: CheckoutDeps = {}) {
  const getUserId = deps.getUserId ?? getUserIdFromRequest;
  const getSubscription = deps.getSubscription ?? getSubscriptionForUser;
  const getStripeClient = deps.getStripeClient ?? getStripe;
  const body = await request.json();
  const id = body?.id;
  const plan = body?.plan === "monthly" ? "monthly" : "once";
  const source = getAttributionSource(body?.source);

  // The one-time $29 unlock is for a specific scan; the $19/mo plan isn't
  // tied to any one site, so it has no scan id to check.
  if (plan === "once" && (!id || typeof id !== "string")) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  if (plan === "once") {
    const record = await getScan(id);
    if (!record) {
      return NextResponse.json({ error: "Scan not found" }, { status: 404 });
    }
  }

  // The $19/mo plan needs an account to manage (cancel, see status on
  // /account), so it requires sign-in; the one-time $29 unlock stays
  // anonymous-friendly.
  let userId: string | undefined;
  let existingSubscription: Awaited<ReturnType<typeof getSubscriptionForUser>>;
  if (plan === "monthly") {
    userId = await getUserId(request);
    if (!userId) {
      return NextResponse.json({ error: "Sign in to subscribe to re-scans" }, { status: 401 });
    }
    existingSubscription = await getSubscription(userId);
  }

  const origin = request.headers.get("origin") ?? new URL(request.url).origin;
  const stripe = getStripeClient();

  // Never start a second subscription for someone who already has one
  // Stripe is still billing (or trying to) — Stripe would happily create
  // and bill a second, with no way to see or cancel the first one from
  // this app. Send them to manage the existing one instead. "past_due"
  // counts too: a failed-but-retrying payment is a real unresolved
  // subscription, not a free slot for a second one.
  if (plan === "monthly" && hasUnresolvedSubscription(existingSubscription)) {
    if (stripe && existingSubscription!.stripeCustomerId !== DEV_MODE_CUSTOMER_ID) {
      const portalSession = await stripe.billingPortal.sessions.create({
        customer: existingSubscription!.stripeCustomerId,
        return_url: `${origin}/account`,
      });
      return NextResponse.json({ url: portalSession.url });
    }
    return NextResponse.json({ error: "You already have an active re-scan subscription" }, { status: 409 });
  }

  if (!stripe) {
    // Without Stripe keys there is no way to verify payment, so a production
    // deploy must refuse to unlock rather than give the report/subscription
    // away free. Only non-production environments (`next dev`, or NODE_ENV
    // left unset entirely) get the free dev-mode unlock, so the rest of the
    // team isn't blocked on payment setup while building locally.
    if (isProductionEnv()) {
      return NextResponse.json(
        { error: "Payments aren't configured yet — unable to unlock this report." },
        { status: 503 }
      );
    }
    if (plan === "monthly") {
      await upsertSubscription({
        userId: userId!,
        stripeCustomerId: DEV_MODE_CUSTOMER_ID,
        stripeSubscriptionId: `dev_mode_${userId}`,
        status: "active",
      });
      return NextResponse.json({ devMode: true, redirectUrl: `/account`, source });
    }
    const unlocked = await unlockScan(id);
    if (!unlocked) {
      return NextResponse.json(
        { error: "Unlock failed — check RLS/update policy on public.scans" },
        { status: 500 }
      );
    }
    return NextResponse.json({ devMode: true, redirectUrl: `/scan/${id}`, source });
  }

  const { envVar, mode } = PLANS[plan];
  const price = process.env[envVar];
  if (!price) {
    return NextResponse.json({ error: `${envVar} isn't configured` }, { status: 500 });
  }

  // A past (e.g. cancelled) subscription's Stripe customer still identifies
  // this person to Stripe — reusing it keeps one billing history/payment
  // method instead of Stripe minting a fresh customer on every resubscribe.
  const reusableCustomerId =
    plan === "monthly" && existingSubscription && existingSubscription.stripeCustomerId !== DEV_MODE_CUSTOMER_ID
      ? existingSubscription.stripeCustomerId
      : undefined;

  const successUrl = plan === "monthly" ? `${origin}/account` : `${origin}/scan/${id}?unlocked=1`;
  const cancelUrl = plan === "monthly" ? `${origin}/account` : `${origin}/scan/${id}`;
  const session = await stripe.checkout.sessions.create({
    mode,
    line_items: [{ price, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    ...(reusableCustomerId ? { customer: reusableCustomerId } : {}),
    // checkout.session.completed fires for both modes; the webhook reads
    // this to know which scan to unlock without storing anything up front.
    // Only meaningful for the one-time plan — the subscription plan isn't
    // tied to a scan.
    metadata: plan === "once" ? { scanId: id, source } : { source },
    // Stripe copies this onto the Subscription object it creates, so the
    // later customer.subscription.created/updated/deleted events carry
    // userId directly — no lookup needed to know whose row to update.
    ...(mode === "subscription" ? { subscription_data: { metadata: { userId: userId! } } } : {}),
  });

  if (!session.url) {
    return NextResponse.json({ error: "Stripe didn't return a checkout URL" }, { status: 502 });
  }
  return NextResponse.json({ url: session.url });
}
