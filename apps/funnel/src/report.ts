import type { ScanReport } from "@secscan/shared/types";

const TIMEOUT_MS = 15_000;

export interface ReportSaverOptions {
  /** Where apps/web runs, e.g. http://localhost:3000 */
  webBaseUrl: string;
  /** Must match FUNNEL_INTERNAL_SECRET in apps/web. */
  secret: string;
  fetch?: typeof fetch;
}

/**
 * Saves a finished scan in apps/web (POST /api/internal/import-scan) and
 * returns the full link to its results page.
 */
export function reportSaver({ webBaseUrl, secret, fetch: fetchFn = fetch }: ReportSaverOptions) {
  if (!secret) throw new Error("FUNNEL_INTERNAL_SECRET is not set");
  const base = new URL(webBaseUrl);
  const isLocal = base.hostname === "localhost" || base.hostname === "127.0.0.1";
  if (base.protocol !== "https:" && !isLocal) {
    throw new Error("FUNNEL_WEB_BASE_URL must use https, because the secret is sent to it");
  }

  return async (report: ScanReport): Promise<string> => {
    const res = await fetchFn(new URL("/api/internal/import-scan", base), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": secret },
      body: JSON.stringify({ report }),
      redirect: "error", // never pass the secret on to another address
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as { reportLink?: unknown; error?: unknown } | null;
    if (!res.ok) throw new Error(`saving the report failed: ${res.status} ${body?.error ?? ""}`.trim());
    if (typeof body?.reportLink !== "string") throw new Error("saving the report failed: no link returned");

    const link = new URL(body.reportLink, base);
    if (link.origin !== base.origin) throw new Error("saving the report failed: unexpected link returned");
    return link.toString();
  };
}
