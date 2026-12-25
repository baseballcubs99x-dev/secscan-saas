import type { Check, RawFinding } from "../context";

/**
 * Checks the home page's Strict-Transport-Security header: whether it's
 * there at all, and whether its max-age gives real protection. No extra
 * request is needed - it only reads a header already on the page response -
 * but it's wired to active mode only, the same as clickjacking.ts: the
 * header is missing on a lot of otherwise-fine sites, so firing it on every
 * free/passive scan would swamp a report with one low-urgency finding
 * almost every time.
 *
 * Only looked at when the page was itself reached over https: an http-only
 * site has a bigger, different problem (nothing is encrypted at all) that
 * this check isn't meant to raise. A max-age under a day is treated the
 * same as a missing header: a browser only remembers to force https for
 * that long, so a visitor who comes back after it expires - or who ever
 * types the bare http:// address - is exposed to exactly the SSL-stripping
 * downgrade HSTS exists to prevent.
 */
const ONE_DAY_SECONDS = 24 * 60 * 60;

/**
 * Whole endings that browsers only ever open over https, header or not. They
 * include .app and .dev, where many AI-built apps live (`*.lovable.app`).
 */
const ALWAYS_HTTPS =
  /\.(?:app|bank|boo|dad|day|dev|esq|foo|ing|insurance|meme|mov|new|nexus|page|phd|prof|rsvp|zip)\.?$/i;

export const checkHsts: Check = async (ctx) => {
  if (protocolOf(ctx.page.url) !== "https:") return [];
  if (ALWAYS_HTTPS.test(new URL(ctx.page.url).hostname)) return [];

  const header = ctx.page.headers["strict-transport-security"];
  const maxAge = maxAgeOf(header);
  if (maxAge !== null && maxAge >= ONE_DAY_SECONDS) return [];

  return [
    {
      kind: "missing_hsts",
      category: "other",
      subject: ctx.page.url,
      detail: header
        ? maxAge === null
          ? `This page sends Strict-Transport-Security (\`${header}\`), but with no valid max-age directive, so a browser ignores it entirely. ` +
            "A visitor who returns later, or who ever types the plain http:// address, connects unencrypted and can be downgraded or intercepted (SSL stripping)."
          : `This page sends Strict-Transport-Security, but with max-age=${maxAge} - under a day. ` +
            "A browser only forces https for that long, so a visitor who returns later, or who ever types the plain http:// address, " +
            "can be downgraded to an unencrypted connection and have their traffic intercepted or altered (SSL stripping)."
        : "This page is served over https but sends no Strict-Transport-Security header. Without it, a visitor who types the " +
          "plain http:// address, or follows an old http:// link, connects unencrypted first and can be downgraded or intercepted " +
          "before ever reaching https (SSL stripping).",
      location: ctx.page.url,
    },
  ];
};

function protocolOf(url: string): string {
  try {
    return new URL(url).protocol;
  } catch {
    return "";
  }
}

/** The header's max-age in seconds, or null if the header is missing or has none. */
function maxAgeOf(header: string | undefined): number | null {
  if (!header) return null;
  const match = /max-age\s*=\s*"?(\d+)"?/i.exec(header);
  return match ? Number(match[1]) : null;
}
