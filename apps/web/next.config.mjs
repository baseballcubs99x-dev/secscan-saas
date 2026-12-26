/** @type {import('next').NextConfig} */

// Content-Security-Policy is set per-request in middleware.ts instead of
// here, because it needs a fresh nonce on every request; these headers
// don't vary per request, so a static list is enough.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // No includeSubDomains until we've picked a domain and checked that everything
  // on it is HTTPS: browsers would refuse any other subdomain for a year.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig = {
  transpilePackages: ["@secscan/shared", "@secscan/scanner"],
  // This app never uses next/image, so there's no feature loss. Turns the
  // built-in image optimizer's /_next/image route into an inert passthrough,
  // closing two critical, unauthenticated RCEs in it (AVIF and SVG decoding)
  // that affect every Next 14.x release - there is no patched 14.x version,
  // only 15.5.28+/16.x. A real version upgrade is still needed eventually,
  // but this closes the live exposure today with zero functional risk.
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
