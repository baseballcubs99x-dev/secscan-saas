import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Removes a departing account's scans. A scan someone else has paid for and
 * proved they own is kept for them: it only leaves this account's history.
 * Throws if any step fails, so the caller never deletes the account after a
 * half-finished cleanup.
 */
export async function deleteAccountScans(supabase: Pick<SupabaseClient, "from">, userId: string): Promise<void> {
  const scans = () => supabase.from("scans");

  // First, so the delete below can't take these. neq never matches a null
  // verified_by, so scans nobody verified aren't kept.
  const released = await scans().update({ user_id: null }).eq("user_id", userId).neq("verified_by", userId);
  if (released.error) throw new Error(released.error.message);

  const deleted = await scans().delete().eq("user_id", userId);
  if (deleted.error) throw new Error(deleted.error.message);

  // Scans made before signing in have no user_id, so the delete above misses
  // them even if this account later proved it owns the site.
  const deletedVerified = await scans().delete().eq("verified_by", userId).is("user_id", null);
  if (deletedVerified.error) throw new Error(deletedVerified.error.message);
}
