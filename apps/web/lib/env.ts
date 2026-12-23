/**
 * Next.js sets `NODE_ENV=production` for `next build`/`next start`, and
 * `development` for `next dev`; both are set automatically and can't be
 * overridden in next.config. Anything else (unset, "test", …) is treated
 * as non-production so routes that gate on this fail closed by default.
 */
export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}
