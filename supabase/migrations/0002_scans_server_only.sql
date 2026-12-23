-- Make public.scans server-only.
--
-- RLS policies can't check "by id": `using (true)` lets any caller with the
-- public anon key read every row, and `with check (true)` lets them insert any
-- row, whatever its `unlocked` value. The web app doesn't need either policy:
-- it reads and writes scans on the server with the service role key, which
-- bypasses RLS. With RLS on and no policy, other roles get no rows.

drop policy if exists "anyone can insert a scan" on public.scans;
drop policy if exists "anyone can read a scan by id" on public.scans;
