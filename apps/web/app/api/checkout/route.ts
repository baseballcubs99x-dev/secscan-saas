import { NextResponse } from "next/server";
import { getScan, unlockScan } from "../../../lib/store";
import { isProductionEnv } from "../../../lib/env";
import { tryTakeCheckoutSlot, visitorKey } from "../../../lib/rateLimit";

/**
 * TODO(Jake): once STRIPE_SECRET_KEY is set, replace the dev-mode branch
 * below with a real Stripe Checkout Session:
 *
 *   const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
 *   const session = await stripe.checkout.sessions.create({
 *     mode: "payment", // or "subscription" for the $19/mo re-scan plan
 *     line_items: [{ price: "price_...", quantity: 1 }],
 *     success_url: `${origin}/scan/${id}?unlocked=1`,
 *     cancel_url: `${origin}/scan/${id}`,
 *     metadata: { scanId: id },
 *   });
 *   return NextResponse.json({ url: session.url });
 *
 * Then app/api/webhooks/stripe/route.ts calls unlockScan(scanId) on
 * `checkout.session.completed` instead of this route doing it directly.
 */
export async function POST(request: Request) {
  const waitMs = tryTakeCheckoutSlot(visitorKey(request));
  if (waitMs > 0) {
    return NextResponse.json(
      { error: "Too many checkout attempts from this address — wait a bit and try again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(waitMs / 1000)) } }
    );
  }

  const { id } = await request.json();
  const record = await getScan(id);
  if (!record) {
    return NextResponse.json({ error: "Scan not found" }, { status: 404 });
  }

  if (!process.env.STRIPE_SECRET_KEY) {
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
    return NextResponse.json({ devMode: true, redirectUrl: `/scan/${id}` });
  }

  return NextResponse.json(
    { error: "Stripe integration not wired up yet — see TODO in this file" },
    { status: 501 }
  );
}
