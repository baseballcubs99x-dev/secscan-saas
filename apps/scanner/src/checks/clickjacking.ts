import type { Check, RawFinding } from "../context";

/**
 * Whether the home page can be framed by another site at all: missing both
 * `X-Frame-Options` and a CSP `frame-ancestors` directive. Passive - reads
 * headers already on the page response, no extra request.
 *
 * Only the top-level page matters here: a frame's own headers don't stop it
 * from being framed by someone else.
 */
export const checkClickjacking: Check = async (ctx) => {
  const headers = ctx.page.headers;
  if (headers["x-frame-options"]) return [];

  const csp = headers["content-security-policy"] ?? "";
  if (/(?:^|;)\s*frame-ancestors\b/i.test(csp)) return [];

  const findings: RawFinding[] = [
    {
      kind: "no_clickjacking_protection",
      category: "other",
      subject: ctx.page.url,
      detail:
        "Neither an X-Frame-Options header nor a CSP frame-ancestors directive was sent, " +
        "so another site can load this page in an invisible frame and trick a visitor into " +
        "clicking something they didn't mean to (clickjacking).",
      location: ctx.page.url,
    },
  ];
  return findings;
};
