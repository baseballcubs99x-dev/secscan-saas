/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@secscan/shared", "@secscan/scanner"],
  // This app never uses next/image, so there's no feature loss. Turns the
  // built-in image optimizer's /_next/image route into an inert passthrough,
  // closing two critical, unauthenticated RCEs in it (AVIF and SVG decoding)
  // that affect every Next 14.x release - there is no patched 14.x version,
  // only 15.5.28+/16.x. A real version upgrade is still needed eventually,
  // but this closes the live exposure today with zero functional risk.
  images: { unoptimized: true },
};

export default nextConfig;
