import type { Finding } from "@secscan/shared/types";

/**
 * TODO(Jaden): find `/api/*`-shaped paths referenced in the fetched JS
 * bundles, hit each with a plain unauthenticated GET, and flag any that
 * return 200 with a non-trivial JSON body (likely missing auth).
 */
export async function checkRoutes(_url: string): Promise<Finding[]> {
  return [];
}
