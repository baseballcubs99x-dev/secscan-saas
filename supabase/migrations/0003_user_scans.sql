-- Lets a signed-in user read their own scan history from the browser
-- (via the anon key + their auth session), independent of whatever the
-- public/anonymous access policies on public.scans end up being (see
-- 0002_scans_server_only.sql's PR) — this one scopes strictly to
-- `auth.uid() = user_id`, which RLS can enforce correctly, unlike "by id".

create policy "users can read their own scans"
  on public.scans for select
  using (auth.uid() = user_id);
