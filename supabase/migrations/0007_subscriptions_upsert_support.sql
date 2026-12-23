-- Supports the $19/mo re-scan subscription: the Stripe webhook upserts a
-- row per Stripe subscription (customer.subscription.created/updated/
-- deleted), so it needs a unique key to upsert on. One Stripe subscription
-- never becomes two rows, so this is safe to add after the fact.

alter table public.subscriptions
  add constraint subscriptions_stripe_subscription_id_key unique (stripe_subscription_id);

create index if not exists subscriptions_user_id_idx on public.subscriptions(user_id);
create index if not exists subscriptions_stripe_customer_id_idx on public.subscriptions(stripe_customer_id);
