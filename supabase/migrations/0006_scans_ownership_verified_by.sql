-- ownership_verified (0005) is a flag on the scan row, not scoped to who
-- proved it: once any signed-in account verifies, every other signed-in
-- account holding the scan's id gets the full report too (see
-- apps/web/lib/reportAccess.ts). Record *who* verified so the "skip
-- re-check" fast path only applies to that same account; a different
-- account still falls through to a real verifyOwnership call.

alter table public.scans
  add column if not exists ownership_verified_by uuid references auth.users(id);
