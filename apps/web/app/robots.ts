import type { MetadataRoute } from "next";
import { siteUrl } from "../lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Individual scan results are per-visitor, transient and often
        // mid-purchase — not something a search engine should index.
        disallow: "/scan/",
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
