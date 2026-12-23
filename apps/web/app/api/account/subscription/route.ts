import { NextResponse } from "next/server";
import { getUserIdFromRequest } from "../../../../lib/supabase";
import { getSubscriptionForUser, isSubscriptionActive } from "../../../../lib/subscriptions";

export async function GET(request: Request) {
  const userId = await getUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const subscription = await getSubscriptionForUser(userId);
  return NextResponse.json({
    status: subscription?.status ?? "none",
    active: isSubscriptionActive(subscription),
  });
}
