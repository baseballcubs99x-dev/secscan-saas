import type { Finding } from "@secscan/shared/types";

/**
 * TODO(Jaden): fetch `url`, find same-origin JS bundle URLs, fetch those,
 * and grep for key-shaped strings (sk_live_, sk_test_, service_role,
 * OPENAI_API_KEY=, AKIA[0-9A-Z]{16}, etc).
 *
 * IMPORTANT: mask any match before putting it in `detail` — e.g.
 * `sk_live_AB12...****` — never the full key.
 */
export async function checkSecrets(_url: string): Promise<Finding[]> {
  return [];
}
