import Stripe from "stripe";

/**
 * The Stripe client, or undefined when STRIPE_SECRET_KEY isn't set. Not
 * cached: constructing a client does no network call, and caching one by
 * reference would miss an env var that changes between calls (as tests do).
 */
export function getStripe(): Stripe | undefined {
  const key = process.env.STRIPE_SECRET_KEY;
  return key ? new Stripe(key) : undefined;
}
