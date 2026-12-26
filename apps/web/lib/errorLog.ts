import { getSupabaseAdmin } from "./supabase";

/**
 * Where a caught server error goes. Writes to the `error_log` table
 * (supabase/migrations/0008_error_log.sql) so a failed webhook, checkout, or
 * scan save isn't invisible until a customer complains. Falls back to
 * `console.error` when Supabase isn't configured (local dev) or when the
 * insert itself fails — logging an error must never throw and must never
 * be the reason a request fails.
 *
 * `context` is for identifiers that help triage (a scan id, a Stripe event
 * type) — never put a key, token, or scanned site's URL/contents in it.
 */
export async function logError(
  source: string,
  error: unknown,
  context?: Record<string, unknown>
): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    console.error(`[${source}]`, message, context ?? "");
    return;
  }

  const { error: insertError } = await supabase
    .from("error_log")
    .insert({ source, message, stack, context: context ?? null });

  if (insertError) {
    console.error(`[${source}] failed to write to error_log:`, insertError.message);
    console.error(`[${source}]`, message, context ?? "");
  }
}
