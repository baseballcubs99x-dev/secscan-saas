import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-side client using the service role key — bypasses RLS, so this
 * must only ever be imported from server code (API routes, server
 * components), never shipped to the browser. Returns null when the env
 * vars aren't set yet, so the rest of the app can fall back to the
 * in-memory store during local dev before Supabase is configured.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) return null;

  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false },
  });
}

export const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
);
