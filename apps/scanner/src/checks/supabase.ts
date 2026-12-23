import type { Finding } from "@secscan/shared/types";

/**
 * TODO(Jaden): if a Supabase project URL + anon key are both found
 * client-side (reuse the secrets check's extraction), do a read-only
 * `select('*').limit(1)` against a few common table names (users, profiles,
 * orders). If it succeeds, report the table name and a row COUNT only —
 * never fetch or store actual row contents.
 */
export async function checkSupabase(_url: string): Promise<Finding[]> {
  return [];
}
