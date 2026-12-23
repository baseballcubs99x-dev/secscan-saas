-- Make public.scans server-only.
--
-- RLS policies can't check "by id" or "from our server": `true` lets any
-- caller with the public anon/publishable key read, insert or update every
-- row, including `unlocked`. The web app doesn't need any of these policies.
-- It uses this table on the server with the secret/service_role key, which
-- bypasses RLS. With RLS on and no policy, other roles can't touch any rows.
--
-- Before running this, check that SUPABASE_SERVICE_ROLE_KEY really is the
-- secret key (`sb_secret_...`) or the legacy service_role JWT. With a
-- publishable or anon key in there, the web app will stop working.

drop policy if exists "anyone can insert a scan" on public.scans;
drop policy if exists "anyone can read a scan by id" on public.scans;
drop policy if exists "anyone can update scans" on public.scans;
drop policy if exists "service role can update scans" on public.scans;
