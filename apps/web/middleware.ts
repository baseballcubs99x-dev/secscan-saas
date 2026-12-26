import { NextRequest, NextResponse } from "next/server";

/**
 * CSP needs a fresh nonce per request so Next.js can tag its own inline
 * bootstrap/hydration scripts with it (it reads the nonce back out of the
 * response's Content-Security-Policy header) — a static policy from
 * next.config.mjs's headers() can't do that, which is why this lives in
 * middleware instead. style-src keeps 'unsafe-inline': the app uses React
 * inline style={{}} attributes throughout, and a nonce only covers <style>
 * elements, not style="" attributes.
 */
export function middleware(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");

  // `next dev` runs its code with eval; without this no page becomes
  // interactive locally. Never sent by a real build.
  const devOnly = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devOnly}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' https://*.supabase.co",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
