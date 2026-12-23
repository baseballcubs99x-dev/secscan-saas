-- Drop the "service role manages subscriptions" policy from 0001_init.sql.
--
-- It checks `auth.role() = 'service_role'`, the same check 0001's own
-- comment on public.scans warns about: on Supabase's newer `sb_secret_...`
-- key format this doesn't reliably match, silently filtering to 0 rows
-- instead of erroring - worse than no RLS at all, and easy to mistake for
-- a working policy right up until the first write.
--
-- No code uses this table yet, so nothing breaks. The server-side
-- service_role client already bypasses RLS entirely with no policy
-- present (same fix 0002_scans_server_only.sql made for public.scans) -
-- this policy was never needed in the first place.
--
-- "users can read their own subscription" (auth.uid() = user_id) is a
-- correctly-scoped check and is left as-is.

drop policy if exists "service role manages subscriptions" on public.subscriptions;
