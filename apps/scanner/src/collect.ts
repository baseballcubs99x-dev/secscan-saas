import { ScanHttpError } from "./context";
import type { ScanCoverage } from "@secscan/shared/types";
import type { Bundle, HttpClient, HttpResponse, ScanContext, ScanMode } from "./context";

const CONCURRENCY = 6;
/** Active scans wait for budget, so scripts mustn't use up all the time the probes need. */
const MAX_SCRIPTS: Record<ScanMode, number> = { passive: 50, active: 20 };
const MAX_TOTAL_SCRIPT_CHARS = 25 * 1024 * 1024;

export interface Collected {
  context: ScanContext;
  coverage: ScanCoverage;
}

/** Fetches the page and its same-origin scripts. Rejects if the page itself can't be read. */
export async function collect(target: URL, mode: ScanMode, http: HttpClient): Promise<Collected> {
  const page = await http(target.href);
  if (page.status < 200 || page.status >= 300) {
    throw new ScanHttpError(
      "network",
      `${new URL(page.url).hostname} answered with status ${page.status}, so there was no page to scan.`,
    );
  }

  const { scripts, inline } = findScripts(page.body, page.url);
  const bundles: Bundle[] = inline.map((body, index) => ({
    url: `${page.url}#inline-${index + 1}`,
    body,
  }));
  const { bundles: fetched, cutShort } = await fetchScripts(scripts.slice(0, MAX_SCRIPTS[mode]), new URL(page.url).origin, http);

  return {
    // `target` stays the address that was asked for; `page.url` is where it led.
    context: { target, mode, http, page, bundles: [...bundles, ...fetched] },
    coverage: {
      complete: fetched.length === scripts.length && cutShort === 0 && !page.truncated,
      scriptsFound: scripts.length,
      scriptsChecked: fetched.length - cutShort,
    },
  };
}

async function fetchScripts(
  urls: string[],
  origin: string,
  http: HttpClient,
): Promise<{ bundles: Bundle[]; cutShort: number }> {
  const results: (Bundle | undefined)[] = new Array(urls.length);
  let next = 0;
  let totalChars = 0;
  let cutShort = 0;

  async function worker() {
    while (next < urls.length && totalChars < MAX_TOTAL_SCRIPT_CHARS) {
      const index = next++;
      try {
        const response = await http(urls[index]);
        if (!isScript(response, origin)) continue;
        totalChars += response.body.length;
        if (response.truncated) cutShort++;
        results[index] = { url: urls[index], body: response.body };
      } catch {
        // One missing script shouldn't cost the rest of the scan; collect() counts it as skipped.
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { bundles: results.filter((bundle) => bundle !== undefined), cutShort };
}

function isScript(response: HttpResponse, origin: string): boolean {
  if (response.status < 200 || response.status >= 300) return false;
  if (new URL(response.url).origin !== origin) return false;
  // Single-page apps answer a missing file with their HTML page.
  return !/^\s*text\/html/i.test(response.headers["content-type"] ?? "");
}

// ------------------------------------------------------------- HTML reading

/** Library code by its usual file names. Fetched last, since the app's own code is likelier to leak. */
const LIBRARY_FILE = /(^|[-_.])(polyfills?|framework|webpack|runtime|vendors?)[-_.]/i;

/**
 * Same-origin script URLs, likeliest to matter first, and inline script
 * bodies in page order. JSON data blocks count as inline scripts: frameworks
 * put page props there.
 */
export function findScripts(html: string, pageUrl: string): { scripts: string[]; inline: string[] } {
  const origin = new URL(pageUrl).origin;
  const inline: string[] = [];
  const wanted: string[] = [];
  const later: string[] = [];
  let base = pageUrl;
  let baseSeen = false;

  const add = (reference: string, isFallback: boolean) => {
    const url = resolveUrl(reference, base);
    if (!url || url.origin !== origin) return;
    url.hash = "";
    const file = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
    (isFallback || LIBRARY_FILE.test(file) ? later : wanted).push(url.href);
  };

  for (const { name, attributes, text } of readTags(html)) {
    if (name === "base" && !baseSeen && attributes.has("href")) {
      baseSeen = true;
      base = resolveUrl(attributes.get("href")!, pageUrl)?.href ?? pageUrl;
    } else if (name === "script") {
      const src = attributes.get("src");
      if (src !== undefined) add(src, attributes.has("nomodule"));
      else if (text.trim()) inline.push(text);
    } else if (name === "link" && attributes.get("href")) {
      const rel = (attributes.get("rel") ?? "").toLowerCase().split(/\s+/);
      const preloadsScript = rel.includes("preload") && attributes.get("as")?.toLowerCase() === "script";
      if (rel.includes("modulepreload") || preloadsScript) add(attributes.get("href")!, false);
    }
  }
  return { scripts: [...new Set([...wanted, ...later])], inline };
}

function resolveUrl(reference: string, base: string): URL | undefined {
  try {
    return new URL(reference, base);
  } catch {
    return undefined;
  }
}

interface Tag {
  name: string;
  attributes: Map<string, string>;
  /** What's between the tags, for elements whose content isn't HTML. */
  text: string;
}

const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);

/** Reads start tags in order, skipping comments and text that only looks like a tag. */
export function* readTags(html: string): Generator<Tag> {
  let position = 0;
  while ((position = html.indexOf("<", position)) >= 0) {
    if (html.startsWith("<!--", position)) {
      const end = html.indexOf("-->", position + 4);
      if (end < 0) return;
      position = end + 3;
      continue;
    }
    const tagName = /<([a-z][^\s/>]*)/iy;
    tagName.lastIndex = position;
    const opening = tagName.exec(html);
    if (!opening) {
      position++;
      continue;
    }

    const name = opening[1].toLowerCase();
    const attributes = new Map<string, string>();
    const attribute = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
    position = attribute.lastIndex = tagName.lastIndex;
    for (let match; (match = attribute.exec(html)); position = attribute.lastIndex) {
      const key = match[1].toLowerCase();
      if (!attributes.has(key)) attributes.set(key, decodeEntities(match[2] ?? match[3] ?? match[4] ?? ""));
    }
    const close = html.indexOf(">", position);
    if (close < 0) return;
    position = close + 1;

    let text = "";
    if (RAW_TEXT.has(name)) {
      const closing = new RegExp(`</${name}(?=[\\s/>])`, "gi");
      closing.lastIndex = position;
      const end = closing.exec(html)?.index ?? html.length;
      text = html.slice(position, end);
      position = end;
    }
    yield { name, attributes, text };
  }
}

/** The entities that turn up in script URLs. */
function decodeEntities(value: string): string {
  return value.replace(/&(?:amp|#38|#x26);/gi, "&").replace(/&(?:#47|#x2f);/gi, "/");
}
