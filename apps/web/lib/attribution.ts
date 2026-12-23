/**
 * Acquisition sources the marketing checklist is tracking for the $29
 * unlock flow. Anything outside this list falls back to "direct" so an
 * arbitrary `?src=` value can't land in Stripe Checkout metadata.
 */
const ALLOWED_SOURCES = [
  "outreach-email",
  "badge",
  "ph-launch",
  "seo",
  "twitter",
] as const;

export type AttributionSource = (typeof ALLOWED_SOURCES)[number] | "direct";

export function getAttributionSource(src: string | null | undefined): AttributionSource {
  if (src && (ALLOWED_SOURCES as readonly string[]).includes(src)) {
    return src as AttributionSource;
  }
  return "direct";
}
