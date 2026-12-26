import { NextResponse } from "next/server";
import { getScan, unlockScan } from "../../../lib/store";
import { isProductionEnv } from "../../../lib/env";
import { getStripe } from "../../../lib/stripe";
import { getAttributionSource } from "../../../lib/attribution";
import { logError } from "../../../lib/errorLog";
import { tryTakeCheckoutSlot, visitorKey } from "../../../lib/rateLimit";

/** Which Stripe Price to sell, and in what mode. */
const PLANS = {
  // The $29 one-time full-report unlock.
  once: { envVar: "STRIPE_PRICE_UNLOCK", mode: "payment" as const },
  // The $19/mo continuous re-scan plan.
  monthly: { envVar: "STRIPE_PRICE_RESCAN", mode: "subscription" as const },
};

export interface CheckoutDeps {
  getScan?: typeof getScan;
}

export async function POST(request: Request, deps: CheckoutDeps = {}) {
  const getScanFn = deps.getScan ?? getScan;
  const waitMs = tryTakeCheckoutSlot(visitorKey(request));
  if (waitMs > 0) {
    return NextResponse.json(
      { error: "Too many checkout attempts from this address — wait a bit and try again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(waitMs / 1000)) } }
    );
  }

  const body = await request.json();
  const id = body?.id;
  const plan = body?.plan === "monthly" ? "monthly" : "once";
  const source = getAttributionSource(body?.source);

  if (!id || typeof id !== "string") {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  let record;
  try {
    record = await getScanFn(id);
  } catch (error) {
    await logError("checkout", error, { scanId: id });
    return NextResponse.json({ error: "Couldn't look up that scan. Try again in a minute." }, { status: 500 });
  }
  if (!record) {
    return NextResponse.json({ error: "Scan not found" }, { status: 404 });
  }

  const stripe = getStripe();
  if (!stripe) {
    // Without Stripe keys there is no way to verify payment, so a production
    // deploy must refuse to unlock rather than give the report away free.
    // Only non-production environments (`next dev`, or NODE_ENV left unset
    // entirely) get the free dev-mode unlock, so the rest of the team isn't
    // blocked on payment setup while building locally.
    if (isProductionEnv()) {
      return NextResponse.json(
        { error: "Payments aren't configured yet — unable to unlock this report." },
        { status: 503 }
      );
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

  const origin = request.headers.get("origin") ?? new URL(request.url).origin;
  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode,
      line_items: [{ price, quantity: 1 }],
      success_url: `${origin}/scan/${id}?unlocked=1`,
      cancel_url: `${origin}/scan/${id}`,
      // checkout.session.completed fires for both modes; the webhook reads
      // this to know which scan to unlock without storing anything up front.
      metadata: { scanId: id, source },
    });
  } catch (error) {
    await logError("checkout", error, { scanId: id });
    return NextResponse.json({ error: "Couldn't start checkout. Try again in a minute." }, { status: 502 });
  }

  if (!session.url) {
    return NextResponse.json({ error: "Stripe didn't return a checkout URL" }, { status: 502 });
  }
  return NextResponse.json({ url: session.url });
}
