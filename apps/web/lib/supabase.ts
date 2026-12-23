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
    global: {
      // Next.js App Router patches global `fetch` to cache GETs by default.
      // supabase-js makes its requests with `fetch`, so without this every
      // read (e.g. getScan) could silently return a stale cached response
      // instead of the current row — force every request to bypass that.
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
  });
}

export const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
);
