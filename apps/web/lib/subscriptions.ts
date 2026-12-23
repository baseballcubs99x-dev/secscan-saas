import { getSupabaseAdmin } from "./supabase";

/**
 * The $19/mo re-scan subscription (see supabase/migrations/0001_init.sql's
 * `subscriptions` table and 0005_subscriptions_upsert_support.sql). Mirrors
 * Stripe's own subscription status strings (active, canceled, past_due,
 * etc) rather than collapsing them, so the webhook never has to guess.
 */
export interface SubscriptionRecord {
  userId: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  status: string;
}

// --- in-memory fallback, mirrors lib/store.ts's pattern for local dev ---
const globalForStore = globalThis as unknown as {
  __secscanSubscriptions?: Map<string, SubscriptionRecord>;
};
const memorySubscriptions = globalForStore.__secscanSubscriptions ?? new Map<string, SubscriptionRecord>();
globalForStore.__secscanSubscriptions = memorySubscriptions;

/**
 * Upserts by Stripe subscription id — the webhook calls this on every
 * customer.subscription.created/updated/deleted event, so the same
 * subscription updating its status (e.g. active -> canceled) replaces the
 * existing row instead of adding a new one.
 */
export async function upsertSubscription(record: SubscriptionRecord): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { error } = await supabase.from("subscriptions").upsert(
      {
        user_id: record.userId,
        stripe_customer_id: record.stripeCustomerId,
        stripe_subscription_id: record.stripeSubscriptionId,
        status: record.status,
      },
      { onConflict: "stripe_subscription_id" }
    );
    if (error) throw new Error(`upsertSubscription failed: ${error.message}`);
    return;
  }
  memorySubscriptions.set(record.stripeSubscriptionId, record);
}

/**
 * The signed-in user's most recent subscription row, if any. A user has at
 * most one Stripe subscription to this plan in practice, but if Checkout
 * were ever run twice, the latest one is the one that matters.
 */
export async function getSubscriptionForUser(userId: string): Promise<SubscriptionRecord | undefined> {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data, error } = await supabase
      .from("subscriptions")
      .select("user_id, stripe_customer_id, stripe_subscription_id, status")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`getSubscriptionForUser failed: ${error.message}`);
    if (!data) return undefined;
    return {
      userId: data.user_id as string,
      stripeCustomerId: data.stripe_customer_id as string,
      stripeSubscriptionId: data.stripe_subscription_id as string,
      status: data.status as string,
    };
  }
  let latest: SubscriptionRecord | undefined;
  for (const record of memorySubscriptions.values()) {
    if (record.userId === userId) latest = record;
  }
  return latest;
}

/** Stripe's "active" and "trialing" both mean the customer currently has re-scans; everything else doesn't. */
export function isSubscriptionActive(record: SubscriptionRecord | undefined): boolean {
  return record?.status === "active" || record?.status === "trialing";
}

/**
 * Whether this is still a real, unresolved subscription at Stripe — not
 * necessarily one that currently grants re-scans (see isSubscriptionActive),
 * but one Stripe is still billing or trying to bill, so starting a second
 * one would double-charge rather than replace it. "past_due" means a
 * payment attempt failed and Stripe is retrying, not that the slot is free;
 * only a subscription Stripe is done with (canceled, incomplete_expired,
 * unpaid once Stripe gives up retrying) opens the way for a new one.
 */
export function hasUnresolvedSubscription(record: SubscriptionRecord | undefined): boolean {
  return isSubscriptionActive(record) || record?.status === "past_due";
}
