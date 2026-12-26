import type { Check, RawFinding } from "../context";

/**
 * Whether the home page can be framed by any other site: no `X-Frame-Options`
 * or CSP `frame-ancestors` that a browser would act on. Needs no extra
 * request - reads headers already on the page response - but is wired to
 * active mode only: the header is missing on most sites, including many
 * that are otherwise fine, so firing it on every free/passive scan would
 * swamp a report with one low-urgency finding almost every time.
 *
 * Only the top-level page matters here: a frame's own headers don't stop it
 * from being framed by someone else.
 */
export const checkClickjacking: Check = async (ctx) => {
  if (blocksFraming(ctx.page.headers)) return [];

  const findings: RawFinding[] = [
    {
      kind: "no_clickjacking_protection",
      category: "other",
      subject: ctx.page.url,
      detail:
        "No X-Frame-Options header or CSP frame-ancestors directive stops other sites from framing this page, " +
        "so another site can load this page in an invisible frame and trick a visitor into " +
        "clicking something they didn't mean to (clickjacking).",
      location: ctx.page.url,
    },
  ];
  return findings;
};

function blocksFraming(headers: Record<string, string>): boolean {
  // Repeated headers arrive joined by commas. Each is its own policy, and the strictest wins.
  const ancestors = (headers["content-security-policy"] ?? "")
    .split(",")
    .map(frameAncestors)
    .filter((sources) => sources !== undefined);
  // Browsers ignore X-Frame-Options once a policy has frame-ancestors.
  if (ancestors.length > 0) return ancestors.some((sources) => !sources.some(allowsAnySite));
  // Only these two values do anything: ALLOW-FROM and made-up ones are ignored.
  return (headers["x-frame-options"] ?? "")
    .split(",")
    .some((value) => /^(?:deny|sameorigin)$/i.test(value.trim()));
}

/** The sources in a policy's first frame-ancestors; undefined when it has none. */
function frameAncestors(policy: string): string[] | undefined {
  for (const directive of policy.split(";")) {
    const [name, ...sources] = directive.trim().split(/\s+/);
    if (name.toLowerCase() === "frame-ancestors") return sources;
  }
  return undefined;
}

function allowsAnySite(source: string): boolean {
  return /^(?:https?:|(?:https?:\/\/)?\*(?::\*)?)$/i.test(source);
}
