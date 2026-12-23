import { NextResponse } from "next/server";
import { getScan, unlockScan } from "../../../lib/store";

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
  const { id } = await request.json();
  const record = await getScan(id);
  if (!record) {
    return NextResponse.json({ error: "Scan not found" }, { status: 404 });
  }

  if (!process.env.STRIPE_SECRET_KEY) {
    // Dev mode: no Stripe keys configured yet, so unlock immediately
    // instead of blocking the rest of the team on payment setup.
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
