/**
 * Internal /admin metrics: who's allowed in, and the pure number-crunching
 * over rows already fetched from Supabase. Kept separate from the Supabase
 * calls themselves so this logic is testable without a live database.
 */

const UNLOCK_PRICE_USD = 29;
const RESCAN_SUBSCRIPTION_PRICE_USD = 19;

/**
 * Gates /admin to a single person (the founder), via an env var rather than
 * a new roles system. Case-insensitive: Supabase lowercases auth emails,
 * but ADMIN_EMAIL is typed by hand into .env.
 */
export function isAdminEmail(email: string | null | undefined): boolean {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail || !email) return false;
  return email.trim().toLowerCase() === adminEmail.trim().toLowerCase();
}

export interface WindowCounts {
  total: number;
  last24h: number;
  last7d: number;
}

/**
 * Buckets a list of timestamps into total / last 24h / last 7d, relative to
 * `now`. Used for both scans and signups so the two counts can't drift.
 */
export function countByWindow(createdAtValues: Array<string | Date>, now: Date = new Date()): WindowCounts {
  const dayMs = 24 * 60 * 60 * 1000;
  const since24h = now.getTime() - dayMs;
  const since7d = now.getTime() - 7 * dayMs;

  let last24h = 0;
  let last7d = 0;
  for (const value of createdAtValues) {
    const t = new Date(value).getTime();
    if (Number.isNaN(t)) continue;
    if (t >= since7d) last7d++;
    if (t >= since24h) last24h++;
  }

  return { total: createdAtValues.length, last24h, last7d };
}

export interface RevenueEstimate {
  unlockedReportsCount: number;
  activeSubscriptionsCount: number;
  estimateUsd: number;
}

/**
 * A rough revenue estimate from counts already in our own tables — not
 * real Stripe numbers (no refunds, proration, failed payments, or
 * cancel-at-period-end accounted for). Good enough for a sanity check, not
 * for the books.
 */
export function estimateRevenueUsd(unlockedReportsCount: number, activeSubscriptionsCount: number): RevenueEstimate {
  return {
    unlockedReportsCount,
    activeSubscriptionsCount,
    estimateUsd: unlockedReportsCount * UNLOCK_PRICE_USD + activeSubscriptionsCount * RESCAN_SUBSCRIPTION_PRICE_USD,
  };
}

export interface RecentError {
  id: string;
  source: string;
  message: string;
  createdAt: string;
}

export interface AdminMetrics {
  scans: WindowCounts;
  signups: WindowCounts;
  revenue: RevenueEstimate;
  recentErrors: RecentError[];
  /** True once supabase/migrations' error_log table exists and was queried; false if the query failed (e.g. table not migrated yet). */
  errorLogAvailable: boolean;
}
