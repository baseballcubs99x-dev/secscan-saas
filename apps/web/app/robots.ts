import type { MetadataRoute } from "next";

// Keeps account pages, API routes and scan results (which carry a user's
// own URL) out of search indexes. The homepage stays crawlable.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/account", "/scan/"],
    },
  };
}
