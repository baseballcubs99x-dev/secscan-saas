-- Where a caught server error goes once it's caught (see lib/errorLog.ts).
--
-- Server-only from the start, same reasoning as 0002_scans_server_only.sql:
-- the web app only ever writes this with the service_role key, and nothing
-- needs to read it from the browser. RLS on with no policies means no other
-- role can touch it.

create table if not exists public.error_log (
  id uuid primary key default gen_random_uuid(),
  source text not null, -- which route/module caught it, e.g. "checkout", "webhook"
  message text not null,
  stack text,
  context jsonb, -- extra identifiers (scanId, stripe event type, ...), never secrets
  created_at timestamptz not null default now()
);

create index if not exists error_log_created_at_idx on public.error_log(created_at desc);

alter table public.error_log enable row level security;
