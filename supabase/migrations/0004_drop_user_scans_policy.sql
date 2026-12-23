-- Drop the policy from 0003_user_scans.sql.
--
-- It only checks `auth.uid() = user_id`, not `unlocked`. A signed-in
-- founder could use the anon key + their own session (e.g. from the
-- browser console) to SELECT their own scans table rows directly from
-- Supabase, bypassing the Next.js API entirely — including the full
-- `report` column's findings and fix prompts for a scan they never
-- paid to unlock. The paywall is enforced in application code
-- (app/scan/[id]/page.tsx, app/api/account/scans/route.ts), which this
-- RLS policy sat underneath and undermined.
--
-- No code path uses this policy today: the account page's scan history
-- is read through /api/account/scans using the service_role key, which
-- bypasses RLS anyway (see 0002_scans_server_only.sql). If a future
-- feature needs the browser to read `scans` directly, add a policy
-- scoped to `auth.uid() = user_id and unlocked = true` instead of
-- reintroducing this one.

drop policy if exists "users can read their own scans" on public.scans;
