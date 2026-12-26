import { pagesOf } from "../context";
import type { Check, HttpResponse, RawFinding } from "../context";

/**
 * Looks for an https page that loads a resource over plain http - mixed
 * content. No extra request is needed - this is pure HTML reading - but
 * it's wired to active mode only, the same as clickjacking.ts: this is
 * common enough on otherwise-fine sites that firing it on every
 * free/passive scan would swamp a report with one low-urgency finding
 * almost every time. Only applies on an https page: there's nothing
 * "mixed" to report on a plain http one.
 *
 * Browsers already block an http script, stylesheet or frame on an https page,
 * so the usual harm is that part of the page silently doesn't work. An image,
 * video or audio file is upgraded to https, blocked or loaded with a warning,
 * depending on the browser, so it's graded lower.
 *
 * One finding per kind and site it loads from: a page with fifty old image
 * links has one thing to fix, not fifty.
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
    if (protocolOf(page.url) !== "https:" || upgradesToHttps(page)) continue;

    for (const match of withoutComments(page.body).matchAll(TAG)) {
      const tagName = match[1].toLowerCase();
      const attrs = match[2];
      const spec = ACTIVE_TAGS[tagName] ?? PASSIVE_TAGS[tagName];
      if (!spec) continue;
      if (spec.requireRel && !spec.requireRel.test(attrOf(attrs, "rel") ?? "")) continue;

      const value = attrOf(attrs, spec.attr);
      if (!value || !/^http:\/\//i.test(value.trim())) continue;

      // A query string can hold a token, so it never goes in a finding.
      const url = value.trim().split(/[?#]/)[0];
      const active = tagName in ACTIVE_TAGS;
      const key = `${active}@${hostOf(url)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      findings.push({
        kind: active ? "mixed_content_active" : "mixed_content_passive",
        category: "other",
        subject: url,
        detail: active
          ? `An https page loads a <${tagName}> from the plain http address ${quote(url)}. Browsers block this, so ` +
            "that part of the page most likely doesn't work. In a browser that doesn't block it, someone on the visitor's network could change it on the way."
          : `An https page loads a <${tagName}> from the plain http address ${quote(url)}. Depending on the browser it may not ` +
            "load, or it may load unencrypted, where someone on the visitor's network could see or swap it.",
        location: page.url,
      });
    }
  }
  return findings;
};

function attrOf(attrsText: string, name: string): string | undefined {
  const re = new RegExp(`(?<![\\w-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, "i");
  const m = re.exec(attrsText);
  if (!m) return undefined;
  return m[1] ?? m[2] ?? m[3];
}

/** Whether the page tells browsers to fetch every http address on it over https. */
function upgradesToHttps(page: HttpResponse): boolean {
  const UPGRADE = /upgrade-insecure-requests/i;
  if (UPGRADE.test(page.headers["content-security-policy"] ?? "")) return true;
  return [...page.body.matchAll(TAG)].some((tag) => /^meta$/i.test(tag[1]) && UPGRADE.test(tag[2]));
}

/** Browsers don't load anything in a comment. No regex: an unclosed `<!--` would make one rescan the page each time. */
function withoutComments(html: string): string {
  let kept = "";
  let from = 0;
  for (;;) {
    const start = html.indexOf("<!--", from);
    if (start < 0) return kept + html.slice(from);
    kept += html.slice(from, start);
    const end = html.indexOf("-->", start + 4);
    if (end < 0) return kept;
    from = end + 3;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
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
