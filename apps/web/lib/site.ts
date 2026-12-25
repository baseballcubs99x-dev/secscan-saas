/**
 * Set NEXT_PUBLIC_SITE_URL to the real deployed origin (e.g.
 * https://secscan.app) once one exists — used for Open Graph / Twitter
 * card image URLs, the sitemap and robots.txt. Falls back to localhost
 * so none of that breaks in dev before it's set.
 */
export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
