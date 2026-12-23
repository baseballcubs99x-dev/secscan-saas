-- Remembers that a scan's site ownership has been proven, so a customer
-- doesn't have to keep the tag/file/DNS proof live on their site forever
-- to keep seeing their own report (see apps/web/lib/reportAccess.ts).
--
-- Set once, by the server (service_role key), the first time
-- verifyOwnership succeeds for this scan; never cleared automatically.

alter table public.scans
  add column if not exists ownership_verified boolean not null default false;
