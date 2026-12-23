-- Remembers *who* proved a scan's site ownership, so a customer doesn't
-- have to keep the tag/file/DNS proof live on their site forever to keep
-- seeing their own report (see apps/web/lib/reportAccess.ts) — but so that
-- proof stays scoped to the account that earned it, not to the scan.
--
-- A plain boolean here would let any other signed-in caller who requests
-- the same scan id also pass, once anyone had verified it once. Storing
-- the verifying account's id instead lets reportAccess.ts compare it
-- against the *current* caller, not just check whether it was ever set.
--
-- Numbered 0008 (not the next free 0005/0006/0007) because several other
-- open PRs (#31, #32, #34) already claim those numbers on their own
-- branches; this still needs renumbering again if one of them merges
-- first and leaves a gap below 0008.
--
-- Deploy ordering: this migration must run *before* the application code
-- that reads/writes `verified_by` ships — app/web/lib/store.ts's getScan
-- selects this column, and would error on it otherwise.

alter table public.scans
  add column if not exists verified_by uuid references auth.users(id);
