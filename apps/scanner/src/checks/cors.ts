import { ScanHttpError } from "../context";
import type { Check, RawFinding } from "../context";

/** Never a real site - if this comes back unchanged, the origin was reflected, not validated. */
const PROBE_ORIGIN = "https://cors-probe.invalid";

/**
 * Sends one extra request to the home page with a fake Origin header. If the
 * response echoes that exact origin back in Access-Control-Allow-Origin
 * *and* allows credentials, any website can read this page's response while
 * a visitor is signed in - the origin isn't being checked against anything,
 * just reflected. Active mode only (an extra request); harmless to send,
 * since it only ever reads the response, never the page's real data.
 */
export const checkCors: Check = async (ctx) => {
  if (ctx.mode !== "active") return [];

  let response;
  try {
    response = await ctx.http(ctx.page.url, {
      method: "GET",
      headers: { origin: PROBE_ORIGIN },
      followRedirects: false,
    });
  } catch (error) {
    if (!(error instanceof ScanHttpError)) throw error;
    return [];
  }

  if (response.status >= 300 && response.status < 400) return [];

  const allowOrigin = response.headers["access-control-allow-origin"];
  const allowCredentials = response.headers["access-control-allow-credentials"];
  if (allowOrigin !== PROBE_ORIGIN || allowCredentials?.toLowerCase() !== "true") return [];

  return [
    {
      kind: "reflected_cors_origin",
      category: "other",
      subject: ctx.page.url,
      detail:
        "A request with an unrelated Origin header got it reflected straight back in " +
        "Access-Control-Allow-Origin, together with Access-Control-Allow-Credentials: true. " +
        "The origin isn't being checked against an allow-list, just copied back, so another website " +
        "may be able to read this response as a signed-in visitor. Browsers block that when the login " +
        "cookie is SameSite=Lax or Strict, so check how the site's cookies are set.",
      location: ctx.page.url,
    },
  ];
};
