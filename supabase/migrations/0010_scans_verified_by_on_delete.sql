-- Lets an account be deleted after it proved ownership of someone else's scan.
--
-- 0009 added verified_by with no "on delete" rule, so Postgres refuses to
-- delete any user it still names. /api/account/delete removes that user's own
-- scans first, but a scan in another account's history can name them too, and
-- the delete would then fail after everything else was already gone.
--
-- Run this before the code that adds /api/account/delete ships.

alter table public.scans drop constraint if exists scans_verified_by_fkey;

alter table public.scans
  add constraint scans_verified_by_fkey
  foreign key (verified_by) references auth.users(id) on delete set null;
