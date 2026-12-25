import { pagesOf } from "../context";
import type { Check, RawFinding } from "../context";

/**
 * Looks for an https page that loads a resource over plain http - mixed
 * content. No extra request is needed - this is pure HTML reading - but
 * it's wired to active mode only, the same as clickjacking.ts: this is
 * common enough on otherwise-fine sites that firing it on every
 * free/passive scan would swamp a report with one low-urgency finding
 * almost every time. Only applies on an https page: there's nothing
 * "mixed" to report on a plain http one.
 *
 * Graded by what the http resource can do once a network attacker rewrites
 * it in transit: a script or stylesheet runs as part of the page, so
 * tampering with it is a full page compromise - most browsers block these
 * outright, but a site that still links one has a page it can never again
 * assume is what it shipped. An image, video or audio source is swapped or
 * blocked at most (browsers show a "not secure" warning but still load
 * it): still worth fixing, but a smaller problem than code execution.
 */

interface TagSpec {
  attr: "src" | "href";
  requireRel?: RegExp;
}

const ACTIVE_TAGS: Record<string, TagSpec> = {
  script: { attr: "src" },
  iframe: { attr: "src" },
  link: { attr: "href", requireRel: /^stylesheet$/i },
};

const PASSIVE_TAGS: Record<string, TagSpec> = {
  img: { attr: "src" },
  source: { attr: "src" },
  video: { attr: "src" },
  audio: { attr: "src" },
  embed: { attr: "src" },
};

/** Stops at the next `<`, not just the next `>`: an unclosed tag otherwise makes this scan to the end of the page every time it's tried. */
const TAG = /<([a-z]+)\b([^<>]*)>/gi;

export const checkMixedContent: Check = async (ctx) => {
  const findings: RawFinding[] = [];
  const seen = new Set<string>();

  for (const page of pagesOf(ctx)) {
    if (protocolOf(page.url) !== "https:") continue;

    for (const match of page.body.matchAll(TAG)) {
      const tagName = match[1].toLowerCase();
      const attrs = match[2];
      const spec = ACTIVE_TAGS[tagName] ?? PASSIVE_TAGS[tagName];
      if (!spec) continue;
      if (spec.requireRel && !spec.requireRel.test(attrOf(attrs, "rel") ?? "")) continue;

      const value = attrOf(attrs, spec.attr);
      if (!value || !/^http:\/\//i.test(value.trim())) continue;

      const url = value.trim();
      const key = `${tagName}@${url}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const active = tagName in ACTIVE_TAGS;
      findings.push({
        kind: active ? "mixed_content_active" : "mixed_content_passive",
        category: "other",
        subject: url,
        detail: active
          ? `An https page loads a <${tagName}> from the plain http address ${quote(url)}. Anyone on the same network as a ` +
            "visitor can rewrite that response before it arrives, so this is really a script this site doesn't fully control - " +
            "the same as running attacker-supplied code on every page that includes it."
          : `An https page loads a <${tagName}> from the plain http address ${quote(url)}. A browser will warn or block it, ` +
            "and until it's fixed, anyone on the same network as a visitor can swap in a different image or clip, or simply see which one loaded.",
        location: page.url,
      });
    }
  }
  return findings;
};

function attrOf(attrsText: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, "i");
  const m = re.exec(attrsText);
  if (!m) return undefined;
  return m[1] ?? m[2] ?? m[3];
}

function protocolOf(url: string): string {
  try {
    return new URL(url).protocol;
  } catch {
    return "";
  }
}

function quote(text: string): string {
  return `\`${text}\``;
}
