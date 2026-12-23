import type { Finding } from "@secscan/shared/types";

/**
 * TODO(Jaden): send a handful (5-10) of sequential requests to any
 * login/auth-shaped route found and check whether responses ever slow down
 * or return 429. Keep this gentle — a handful of requests, then stop; this
 * is a detection check, not a stress test.
 */
export async function checkRateLimit(_url: string): Promise<Finding[]> {
  return [];
}
