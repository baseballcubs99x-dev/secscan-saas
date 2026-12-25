import { pagesOf } from "../context";
import type { Check, RawFinding } from "../context";

/**
 * Looks for client-side code that reads a redirect-looking query parameter
 * (`?redirect=`, `?next=`, `?return_to=`, `?url=` and close variants) and
 * hands it straight to a navigation sink - `location.href`, `location.assign`
 * /`replace`, or `window.open` - with nothing resembling a check in between.
 * If a visitor can be sent to such a link and the page jumps there with no
 * question asked, the same link works with any destination: useful for
 * phishing (a link to the real site that quietly bounces to a lookalike) and
 * for walking off with anything appended to the real target, such as an
 * OAuth code.
 *
 * Purely static and passive: this reads the page's own HTML and the scripts
 * already fetched for other checks, sends no extra request, and never
 * resolves, follows or submits anything it finds.
 *
 * A server-side version of the same bug - a route that reads one of these
 * params and answers with a 302 straight to it - would need a request built
 * with an attacker-controlled value to tell apart from a safe redirect to a
 * fixed set of pages, which is exactly the probe this check must not send.
 * It also can't be seen in what the engine already collected: every page in
 * `ctx` answered 2xx (collect() drops anything else), so a redirect response
 * never reaches a check at all. That half of the bug is left to active mode
 * or manual testing.
 */

/** Names whose value usually says where to send the visitor next. */
const REDIRECT_PARAM =
  /^(?:redirect(?:_?url|_?uri|_?to)?|next|return(?:_?to|_?url)?|url|dest(?:ination)?|continue|goto|target)$/i;

/**
 * A `.get("name")` or `["name"]` read, close enough to `URLSearchParams`/`query`/`params` to be the query string.
 * Every gap has a limit: without one, a script full of unclosed brackets makes this rescan the file each time.
 */
const PARAM_READ =
  /(?:URLSearchParams\s{0,5}\([^)]{0,200}\)|\b(?:query|params|searchParams)\b)[^;\n]{0,40}?(?:\.get\(\s*["'`]([\w-]+)["'`]\s*\)|\[\s*["'`]([\w-]+)["'`]\s*\])/g;

/**
 * A navigation sink: an assignment to `location`/`location.href`, or a call that jumps there.
 * A variable or another object's property that happens to be called `location` isn't one.
 */
const LOCATION_SINK =
  /(?<![\w$.]|\b(?:const|let|var)\s)(?:(?:window|document|self|top)\.)?location(?:\.href)?\s*=(?![=>])|\b(?:window\.)?location\.(?:assign|replace)\s*\(|\bwindow\.open\s*\(/g;

/** Text between the read and the sink that looks like it's checking the value first. */
const VALIDATION_HINT =
  /startsWith\(|\.origin\b|new URL\(|indexOf\(|===|!==|\.includes\(\s*location|allow[-_]?list|whitelist|safeRedirect|isSafeUrl|encodeURIComponent\(/i;

/** How far apart the read and the sink may be and still count as "directly". */
const MAX_GAP = 400;

export const checkOpenRedirect: Check = async (ctx) => {
  const findings: RawFinding[] = [];
  const seen = new Set<string>();

  for (const source of [...pagesOf(ctx), ...ctx.bundles]) {
    const match = findOpenRedirectPattern(source.body);
    if (!match) continue;
    const key = `${match.param}@${source.url}`;
    if (seen.has(key)) continue;
    seen.add(key);

    findings.push({
      kind: "open_redirect_pattern",
      category: "other",
      subject: `?${match.param}=`,
      detail:
        `This page's own code reads the \`${match.param}\` query parameter and passes it straight to ${match.sink}, ` +
        "with nothing in between that looks like a check against the site's own origin or a fixed list of pages. " +
        `A link such as \`?${match.param}=https://attacker.example\` starts at this site's real address and ends on another one - ` +
        "useful for phishing, and for walking off with anything appended to the real target, such as an OAuth token.",
      location: source.url,
    });
  }
  return findings;
};

interface Read {
  param: string;
  name?: string;
  index: number;
  end: number;
}

interface PatternMatch {
  param: string;
  sink: string;
}

function findOpenRedirectPattern(source: string): PatternMatch | undefined {
  const reads: Read[] = [];
  for (const m of source.matchAll(PARAM_READ)) {
    const param = m[1] ?? m[2];
    if (!param || !REDIRECT_PARAM.test(param)) continue;
    const end = m.index + m[0].length;
    const before = source.slice(Math.max(0, m.index - 80), m.index);
    const decl = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^=][\s\S]{0,40}$/.exec(before);
    reads.push({ param, name: decl?.[1], index: m.index, end });
  }
  if (reads.length === 0) return undefined;

  let first = 0; // Both lists are in page order, so reads too far back for one sink are too far for the rest.
  for (const sinkMatch of source.matchAll(LOCATION_SINK)) {
    const sinkStart = sinkMatch.index;
    const sinkEnd = sinkStart + sinkMatch[0].length;
    const argument = source.slice(sinkEnd, sinkEnd + 120).split(/[;\n)]/)[0] ?? "";

    while (first < reads.length && reads[first].end < sinkStart - MAX_GAP) first++;
    for (let i = first; i < reads.length && reads[i].index < sinkStart + MAX_GAP; i++) {
      const read = reads[i];
      const direct = read.index >= sinkEnd && read.index - sinkEnd < 60;
      const byName = Boolean(read.name) && new RegExp(`\\b${escapeRegExp(read.name as string)}\\b`).test(argument);
      if (!direct && !byName) continue;

      const gapStart = Math.min(read.end, sinkStart);
      const gapEnd = Math.max(read.end, sinkStart);
      const gap = source.slice(gapStart, gapEnd);
      if (gap.length > MAX_GAP || VALIDATION_HINT.test(gap)) continue;

      return { param: read.param, sink: describeSink(sinkMatch[0]) };
    }
  }
  return undefined;
}

function describeSink(sinkText: string): string {
  if (/open/i.test(sinkText)) return "window.open";
  if (/assign/i.test(sinkText)) return "location.assign";
  if (/replace/i.test(sinkText)) return "location.replace";
  return "location.href";
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
