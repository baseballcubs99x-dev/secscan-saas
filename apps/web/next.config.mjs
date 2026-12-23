/** @type {import('next').NextConfig} */

// Content-Security-Policy is set per-request in middleware.ts instead of
// here, because it needs a fresh nonce on every request; these headers
// don't vary per request, so a static list is enough.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
];

const nextConfig = {
  transpilePackages: ["@secscan/shared", "@secscan/scanner"],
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
