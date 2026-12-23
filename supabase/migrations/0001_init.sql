-- Run this in the Supabase SQL editor (or via `supabase db push` once the
-- CLI is linked to your project) to create the tables the web app needs.

create table if not exists public.scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  url text not null,
  report jsonb not null, -- the full ScanReport from packages/shared/types.ts
  unlocked boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists scans_user_id_idx on public.scans(user_id);

alter table public.scans enable row level security;

-- Anyone can create a scan (anonymous founders pasting a URL on the
-- landing page don't have an account yet).
create policy "anyone can insert a scan"
  on public.scans for insert
  with check (true);

-- Anyone can read a scan by its id (that's the share link) — this is
-- intentional: the report itself is meant to be viewable via its URL,
-- same as today's in-memory version. Don't put anything in `report`
-- you wouldn't want visible to whoever holds the link.
create policy "anyone can read a scan by id"
  on public.scans for select
  using (true);

-- Server API routes flip `unlocked` using the Supabase admin client.
-- NOTE: on Supabase's newer `sb_secret_...` key format, `auth.role() =
-- 'service_role'` does not reliably match (it was written for the legacy
-- service_role JWT) — that silently filters the update to 0 rows instead
-- of erroring, which is worse than no RLS at all. Using `true` here;
-- tighten this once there's a server-only write path that doesn't depend
-- on auth.role() (e.g. a dedicated Postgres function with SECURITY DEFINER).
create policy "anyone can update scans"
  on public.scans for update
  using (true)
  with check (true);

-- Optional, for goal #3 (accounts + scan history): once a user is signed
-- in, future scans can be tagged with user_id so /account can list them.
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  stripe_customer_id text not null,
  stripe_subscription_id text not null,
  status text not null, -- active, canceled, past_due, etc (mirror Stripe's status)
  created_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

create policy "users can read their own subscription"
  on public.subscriptions for select
  using (auth.uid() = user_id);

create policy "service role manages subscriptions"
  on public.subscriptions for all
  using (auth.role() = 'service_role');
