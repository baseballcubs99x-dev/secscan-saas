/**
 * Per-visitor rate limiting for /api/scan. The scanner already limits
 * requests per *scanned domain* (apps/scanner/src/http.ts's DomainLimiter);
 * this limits requests per *visitor*, so one person can't script unlimited
 * scans of different sites and run up the bill / hammer the scanner.
 */

const WINDOW_MS = 60_000;

// Next.js dev mode can compile API routes as separate module instances;
// stash the Map on `globalThis` so they all see the same data (same
// pattern as lib/store.ts's in-memory fallback).
const globalForLimiter = globalThis as unknown as { __secscanScanLimiter?: Map<string, number[]> };
const taken = globalForLimiter.__secscanScanLimiter ?? new Map<string, number[]>();
globalForLimiter.__secscanScanLimiter = taken;

function limitFromEnv(): number {
  const value = Number(process.env.SCAN_MAX_REQUESTS_PER_VISITOR_PER_MIN);
  return Number.isInteger(value) && value > 0 ? value : 5;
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

/** Takes a slot and returns 0, or returns the milliseconds until one frees up. */
export function tryTakeScanSlot(key: string, now = Date.now()): number {
  const limit = limitFromEnv();
  const recent = (taken.get(key) ?? []).filter((at) => at > now - WINDOW_MS);
  if (recent.length >= limit) {
    taken.set(key, recent);
    return Math.max(1, Math.ceil(recent[recent.length - limit] + WINDOW_MS - now));
  }
  recent.push(now);
  taken.set(key, recent);
  if (taken.size > 10_000) sweep(now);
  return 0;
}

function sweep(now: number) {
  for (const [key, times] of taken) {
    if (times[times.length - 1] <= now - WINDOW_MS) taken.delete(key);
  }
}
