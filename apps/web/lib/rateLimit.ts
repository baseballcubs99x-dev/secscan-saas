/**
 * Per-visitor rate limiting, shared by every route that needs to cap how
 * often one visitor can trigger it. The scanner already limits requests per
 * *scanned domain* (apps/scanner/src/http.ts's DomainLimiter); this limits
 * requests per *visitor*, so one person can't script unlimited calls and
 * run up the bill / hammer the scanner or Stripe.
 *
 * Each route gets its own named bucket, so hitting the limit on one route
 * never affects another, and its own window/limit, tunable by env var.
 */

type Bucket = Map<string, number[]>;

// Next.js dev mode can compile API routes as separate module instances;
// stash the buckets on `globalThis` so they all see the same data (same
// pattern as lib/store.ts's in-memory fallback).
const globalForLimiter = globalThis as unknown as { __secscanLimiters?: Map<string, Bucket> };
const limiters = globalForLimiter.__secscanLimiters ?? new Map<string, Bucket>();
globalForLimiter.__secscanLimiters = limiters;

function bucketFor(name: string): Bucket {
  let bucket = limiters.get(name);
  if (!bucket) {
    bucket = new Map();
    limiters.set(name, bucket);
  }
  return bucket;
}

function limitFromEnv(envVar: string, fallback: number): number {
  const value = Number(process.env[envVar]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * The best-effort visitor identity for rate limiting: the first address in
 * X-Forwarded-For (what a real deploy behind a proxy, e.g. Vercel, sends).
 * Without one — only possible in local dev, never behind a real proxy —
 * every visitor shares one bucket, which just makes local testing stricter,
 * never looser.
 */
export function visitorKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim();
  return ip || "unknown";
}

interface LimiterOptions {
  name: string;
  envVar: string;
  defaultLimit: number;
  windowMs: number;
}

/** Builds a `tryTake(key, now?)`: takes a slot and returns 0, or the milliseconds until one frees up. */
function createLimiter({ name, envVar, defaultLimit, windowMs }: LimiterOptions) {
  return function tryTake(key: string, now = Date.now()): number {
    const bucket = bucketFor(name);
    const limit = limitFromEnv(envVar, defaultLimit);
    const recent = (bucket.get(key) ?? []).filter((at) => at > now - windowMs);
    if (recent.length >= limit) {
      bucket.set(key, recent);
      return Math.max(1, Math.ceil(recent[recent.length - limit] + windowMs - now));
    }
    recent.push(now);
    bucket.set(key, recent);
    if (bucket.size > 10_000) sweep(bucket, windowMs, now);
    return 0;
  };
}

function sweep(bucket: Bucket, windowMs: number, now: number) {
  for (const [key, times] of bucket) {
    if (times[times.length - 1] <= now - windowMs) bucket.delete(key);
  }
}

/** /api/scan: passive scans are cheap but can still be scripted across many domains. */
export const tryTakeScanSlot = createLimiter({
  name: "scan",
  envVar: "SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN",
  defaultLimit: 5,
  windowMs: 60_000,
});

/**
 * /api/checkout: moderate. A legitimate visitor clicks "unlock" or
 * "subscribe" only a handful of times a minute at most — once, plus a retry
 * or two after a declined card or a slow redirect — so this just needs to
 * block scripted spam-creation of Checkout Sessions, not a real shopper.
 */
export const tryTakeCheckoutSlot = createLimiter({
  name: "checkout",
  envVar: "CHECKOUT_MAX_REQUESTS_PER_VISITOR_PER_MIN",
  defaultLimit: 10,
  windowMs: 60_000,
});

/**
 * /api/scan/[id]/deepen: strict. This runs a real ~5-minute active scan —
 * the single most expensive operation in the app — so one visitor gets
 * about one every 10 minutes, not one a minute like the passive scan.
 */
export const tryTakeDeepenSlot = createLimiter({
  name: "deepen",
  envVar: "DEEPEN_MAX_REQUESTS_PER_VISITOR_PER_10MIN",
  defaultLimit: 1,
  windowMs: 10 * 60_000,
});

/** Gives back the slot a request just took, for one that was refused before any scan ran. */
export function releaseDeepenSlot(key: string): void {
  bucketFor("deepen").get(key)?.pop();
}

/**
 * /api/scan/[id]/rescan: strict, same cost profile as deepen (another real
 * active scan), so it gets the same tight budget.
 */
export const tryTakeRescanSlot = createLimiter({
  name: "rescan",
  envVar: "RESCAN_MAX_REQUESTS_PER_VISITOR_PER_10MIN",
  defaultLimit: 1,
  windowMs: 10 * 60_000,
});
