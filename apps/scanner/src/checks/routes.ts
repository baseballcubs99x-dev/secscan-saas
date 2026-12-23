import type { Check } from "../context";

/**
 * TODO(Jaden): find `/api/*`-shaped paths referenced in the fetched JS
 * bundles, hit each with a plain unauthenticated GET, and flag any that
 * return 200 with a non-trivial JSON body (likely missing auth).
 */
export const checkRoutes: Check = async (_ctx) => {
  return [];
};
