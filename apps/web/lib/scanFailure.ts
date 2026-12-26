import { logError } from "./errorLog";

/** Why `runScan` rejected, in words for the person who pasted the link. */
const REASONS: Record<string, { message: string; status: number }> = {
  blocked_address: {
    message: "That address isn't on the public internet, so we can't scan it.",
    status: 422,
  },
  robots_disallowed: {
    message: "This site's robots.txt asks scanners to stay away, so we didn't scan it.",
    status: 422,
  },
  budget_exhausted: {
    message: "This site was scanned a moment ago. Try again in a minute.",
    status: 429,
  },
  timeout: { message: "The site took too long to answer. Try again in a minute.", status: 422 },
  network: { message: "We couldn't open that page. Check the link and try again.", status: 422 },
};

export async function scanFailure(error: unknown): Promise<{ message: string; status: number }> {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && Object.hasOwn(REASONS, code)) return REASONS[code];

  await logError("scan", error);
  return { message: "We couldn't scan that site. Try again in a minute.", status: 500 };
}
