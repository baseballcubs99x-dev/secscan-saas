import { NextResponse } from "next/server";
import { unlockScan } from "../../../../lib/store";

/**
 * TODO(Jake): verify the Stripe signature with `stripe.webhooks.constructEvent`
 * using STRIPE_WEBHOOK_SECRET before trusting the body. On
 * `checkout.session.completed`, read `session.metadata.scanId` and call
 * unlockScan(scanId). This stub exists so the route shape is agreed on
 * before Stripe keys are in `.env`.
 */
export async function POST(request: Request) {
  if (!process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json(
      { error: "Stripe webhook not configured yet" },
      { status: 501 }
    );
  }

  // const sig = request.headers.get("stripe-signature");
  // const event = stripe.webhooks.constructEvent(await request.text(), sig, secret);
  // if (event.type === "checkout.session.completed") {
  //   unlockScan(event.data.object.metadata.scanId);
  // }
  void unlockScan;

  return NextResponse.json({ received: true });
}
