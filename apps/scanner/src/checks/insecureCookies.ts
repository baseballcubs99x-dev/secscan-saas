import { pagesOf } from "../context";
import type { Check, RawFinding } from "../context";

/**
 * Reads every Set-Cookie header already on the pages fetched and checks the
 * Secure, HttpOnly and SameSite attributes. No extra request is needed - this
 * is pure header reading - but it's wired to active mode only, the same as
 * clickjacking.ts: a gap here is common even on otherwise-fine sites, so
 * firing it on every free/passive scan would swamp a report with one
 * low-urgency finding almost every time.
 *
 * A cookie whose name looks like a session or auth token missing Secure or
 * HttpOnly is graded separately, and higher, than any other attribute gap:
 * HttpOnly is what stops an XSS bug from reading the token outright, and
 * Secure is what stops it leaking to anyone on the same network. A missing
 * SameSite, or a gap on a cookie that isn't auth-looking (analytics,
 * preferences), is a smaller, usually CSRF-shaped risk.
 */

/** Session/auth-shaped cookie names. */
const AUTH_LOOKING_NAME = /session|token|auth(?!ors?\b)|\bsid\b|jwt|login|remember/i;

/** CSRF tokens (Django's `csrftoken`, Laravel's `XSRF-TOKEN`) are read by the page's own script by design. */
const CSRF_NAME = /csrf|xsrf/i;

/** Supabase's own sign-in cookies. Its browser client has to read them, so HttpOnly would break sign-in. */
const SUPABASE_NAME = /^sb-/i;

/** Set by the hosting company or its firewall, not by the site, so its owner can't change them. */
const HOSTING_NAME = /^(?:__cf|_cfuvid|cf_|awsalb|awselb|arraffinity)/i;

export const checkInsecureCookies: Check = async (ctx) => {
  const findings: RawFinding[] = [];
  const seen = new Set<string>();

  for (const page of pagesOf(ctx)) {
    const header = page.headers["set-cookie"];
    if (!header) continue;
    const isHttps = protocolOf(page.url) === "https:";

    for (const raw of splitSetCookieHeader(header)) {
      const cookie = parseCookie(raw);
      if (!cookie.name || seen.has(cookie.name)) continue;
      seen.add(cookie.name);
      if (cookie.cleared || HOSTING_NAME.test(cookie.name)) continue;

      const looksAuth = AUTH_LOOKING_NAME.test(cookie.name) && !CSRF_NAME.test(cookie.name);
      const missing: string[] = [];
      if (isHttps && !cookie.secure) missing.push("Secure");
      // Only a login cookie needs hiding from scripts. Others are often there for scripts to read.
      if (looksAuth && !cookie.httpOnly && !SUPABASE_NAME.test(cookie.name)) missing.push("HttpOnly");
      if (!cookie.sameSite) missing.push("SameSite");
      if (missing.length === 0) continue;

      const severeGap = missing.includes("Secure") || missing.includes("HttpOnly");

      if (looksAuth && severeGap) {
        findings.push({
          kind: "insecure_session_cookie",
          category: "other",
          subject: cookie.name,
          detail:
            `The cookie \`${cookie.name}\` looks like a session or login token, but is missing ${englishList(missing)}. ` +
            (missing.includes("HttpOnly")
              ? "Without HttpOnly, any script running on the page (including one slipped in through an XSS bug) can read it outright. "
              : "") +
            (missing.includes("Secure")
              ? "Without Secure, a browser will still send it over a plain http:// connection if one is ever reached, exposing it to anyone on the same network."
              : ""),
          location: page.url,
        });
      } else {
        findings.push({
          kind: "cookie_missing_attributes",
          category: "other",
          subject: cookie.name,
          detail: `The cookie \`${cookie.name}\` is missing ${englishList(missing)}.`,
          location: page.url,
        });
      }
    }
  }
  return findings;
};

function englishList(items: string[]): string {
  return items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function protocolOf(url: string): string {
  try {
    return new URL(url).protocol;
  } catch {
    return "";
  }
}

interface ParsedCookie {
  name: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite?: string;
  /** The site is deleting this cookie, so there's nothing in it to protect. */
  cleared: boolean;
}

function parseCookie(cookieString: string): ParsedCookie {
  const parts = cookieString.split(";");
  const name = (parts[0] ?? "").split("=")[0]?.trim() ?? "";
  let secure = false;
  let httpOnly = false;
  let sameSite: string | undefined;
  let maxAge: number | undefined;
  let expires: number | undefined;

  for (const part of parts.slice(1)) {
    const eq = part.indexOf("=");
    const key = (eq < 0 ? part : part.slice(0, eq)).trim().toLowerCase();
    if (key === "secure") secure = true;
    else if (key === "httponly") httpOnly = true;
    else if (key === "samesite") sameSite = (eq < 0 ? "" : part.slice(eq + 1)).trim().toLowerCase();
    else if (key === "max-age") maxAge = Number(part.slice(eq + 1));
    else if (key === "expires") expires = Date.parse(part.slice(eq + 1));
  }
  // Max-Age wins over Expires, as it does in a browser.
  const cleared = maxAge !== undefined ? maxAge <= 0 : expires !== undefined && expires <= Date.now();
  return { name, secure, httpOnly, sameSite, cleared };
}

/**
 * Splits a header made of several Set-Cookie values joined with ", " (the
 * engine flattens repeated headers that way). A plain comma split breaks on
 * an Expires date such as `Wed, 09 Jun 2027 10:18:14 GMT`, so instead this
 * only splits before a comma that is followed by what looks like the start
 * of the next cookie: optional space, a token, then `=`, with nothing in
 * between but whitespace or that comma.
 */
function splitSetCookieHeader(header: string): string[] {
  const parts = header.split(/,(?=\s*[^;,=\s]+=)/);
  return parts.map((part) => part.trim()).filter(Boolean);
}
