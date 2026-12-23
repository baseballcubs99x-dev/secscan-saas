import { pagesOf, ScanHttpError } from "../context";
import type { Check, HttpResponse, ScanContext } from "../context";

const ATTEMPTS = 5;

/**
 * Active mode only. Sends up to five empty JSON objects, one after another, to
 * the single best login route the site itself references, and stops at the
 * first sign of throttling or the first answer that isn't from a login handler.
 *
 * Never sends a username or password, so no request can be a sign-in attempt.
 */
export const checkRateLimit: Check = async (ctx) => {
  if (ctx.mode !== "active") return [];

  const route = findLoginRoute(ctx);
  if (!route) return [];

  let fastestMs = Infinity;
  for (let i = 0; i < ATTEMPTS; i++) {
    let res: HttpResponse;
    try {
      res = await ctx.http(route.href, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: "{}",
      });
    } catch (err) {
      // Out of budget, disallowed, timed out: too little seen to say anything.
      if (err instanceof ScanHttpError) return [];
      throw err;
    }
    if (isThrottled(res, fastestMs) || !isLoginHandler(res, route)) return [];
    fastestMs = Math.min(fastestMs, res.elapsedMs);
  }

  return [
    {
      kind: "no_rate_limit",
      category: "missing_rate_limit",
      subject: route.pathname,
      detail:
        `${ATTEMPTS} requests in a row were not slowed or blocked. They were empty, with no username or password, ` +
        "so a limit that starts later or only counts real sign-in attempts would not show up here.",
      location: route.href,
    },
  ];
};

// --- Finding the route ---

/** The last path segment, lower-cased and without separators or extension. */
const LOGIN_SEGMENT = /^(?:user|users|admin|wp|member|customer|account|auth)?(?:login|signin|logon|authenticate)$/;

/**
 * Anywhere in the path, these rule a route out: a request could create an
 * account, send a message or end a session, or it belongs to another provider.
 * Matching is deliberately broad; a wrong match only skips a route.
 */
const EXCLUDED =
  /signup|regist|join|invite|create|delete|reset|forgot|recover|passw|magic|link|otp|onetime|code|verif|confirm|send|email|sms|phone|mfa|2fa|logout|logoff|signout|callback|oauth|oidc|saml|sso|token|refresh/;

function findLoginRoute(ctx: ScanContext): URL | undefined {
  const page = new URL(ctx.page.url);
  // The owner opted in for the target, not for wherever it redirects.
  if (bareHost(page) !== bareHost(ctx.target)) return undefined;

  let best: { url: URL; score: number } | undefined;
  for (const [reference, base] of references(ctx)) {
    const url = toLoginRoute(reference, new URL(base));
    if (!url) continue;
    const score = scoreRoute(url);
    if (!best || score > best.score) best = { url, score };
  }
  return best?.url;
}

function bareHost(url: URL): string {
  return url.host.replace(/^www\./, "");
}

/** Each reference, with the page address it is relative to. */
function* references(ctx: ScanContext): Generator<[reference: string, base: string]> {
  // Links and form actions may be relative or unquoted.
  const attribute = /\b(?:href|action|formaction)\s*=\s*(?:"([^"]{1,300})"|'([^']{1,300})'|([^\s"'>]{1,300}))/gi;
  for (const { url, body } of pagesOf(ctx)) {
    for (const m of body.matchAll(attribute)) yield [m[1] ?? m[2] ?? m[3], url];
  }

  // In code, only quoted strings that are clearly a path or a URL. The closing
  // quote may be escaped: frameworks embed JSON inside a script string.
  const quoted = /(["'`])((?:https?:\/)?\/[^"'`\s<>\\]{1,300})\\?\1/g;
  for (const { body } of [...pagesOf(ctx), ...ctx.bundles]) {
    for (const m of body.replaceAll("\\/", "/").matchAll(quoted)) yield [m[2], ctx.page.url];
  }
}

function toLoginRoute(reference: string, page: URL): URL | undefined {
  let url: URL;
  try {
    url = new URL(reference, page);
  } catch {
    return undefined;
  }
  if (url.origin !== page.origin) return undefined;
  // Plain paths only: no route templates, no encoded characters.
  if (!/^[\w\-./~]+$/.test(url.pathname)) return undefined;

  const segments = url.pathname.toLowerCase().split("/").filter(Boolean);
  // A very long segment may be an id or a token, which must not be reported.
  if (segments.some((s) => s.length > 40)) return undefined;
  const plain = segments.map((s) => s.replace(/\.(?:php|aspx?|jsp|do|cgi|json)$/, "").replace(/[^a-z0-9]/g, ""));
  if (plain.some((s) => EXCLUDED.test(s))) return undefined;
  if (!LOGIN_SEGMENT.test(plain.at(-1) ?? "")) return undefined;

  // Drops any query, fragment and user info.
  return new URL(url.pathname, page.origin);
}

/** An API route takes the sign-in itself; a bare `/login` is usually just the page. */
function scoreRoute(url: URL): number {
  const segments = url.pathname.toLowerCase().split("/");
  return (segments.includes("api") ? 2 : 0) + (segments.includes("auth") ? 1 : 0);
}

// --- Reading the answers ---

const THROTTLE_TEXT =
  /too many|rate.?limit|throttl|slow down|try again (?:later|in )|temporarily (?:locked|blocked)|captcha|unusual (?:traffic|activity)/i;

function isThrottled(res: HttpResponse, fastestMs: number): boolean {
  if (res.status === 429 || res.status >= 500) return true;
  // Any rate-limit header means a limiter exists, even one not yet used up.
  if (Object.keys(res.headers).some((h) => h === "retry-after" || /rate-?limit/.test(h))) return true;
  // Firewall challenges: Cloudflare, Vercel, AWS.
  if (["cf-mitigated", "x-vercel-mitigated", "x-amzn-waf-action"].some((h) => h in res.headers)) return true;
  if (THROTTLE_TEXT.test(res.body)) return true;
  return res.elapsedMs >= fastestMs * 2 && res.elapsedMs >= fastestMs + 500;
}

const CREDENTIAL_TEXT = /passw|credential|e-?mail|user_?name|log.?in|sign.?in/i;
const ERROR_TEXT = /error|invalid|incorrect|missing|required|fail|wrong|must|"(?:success|ok)"\s*:\s*false/i;
/** Turned away before the login code: CSRF, gateway key, unknown route. */
const REJECTED_EARLY_TEXT =
  /csrf|xsrf|api.?key|bearer|authorization header|cannot post|not allowed|unsupported|(?:route|endpoint|page|path|resource) not found/i;

/** Whether this answer reads like login code turning down an empty request. */
function isLoginHandler(res: HttpResponse, route: URL): boolean {
  if (res.url !== route.href) return false; // redirected
  if (/html/i.test(res.headers["content-type"] ?? "") || /^\s*</.test(res.body)) return false;
  if (REJECTED_EARLY_TEXT.test(res.body)) return false;

  const asksForCredentials = CREDENTIAL_TEXT.test(res.body);
  switch (res.status) {
    case 400:
    case 422:
      return asksForCredentials || isJsonObject(res.body);
    case 401:
      // A bare "Unauthorized" may come from middleware in front of every route.
      return asksForCredentials;
    case 200:
      return asksForCredentials && ERROR_TEXT.test(res.body);
    default:
      return false;
  }
}

function isJsonObject(body: string): boolean {
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === "object" && value !== null;
  } catch {
    return false;
  }
}
