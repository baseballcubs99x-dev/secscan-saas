import { pagesOf, ScanHttpError } from "../context";
import type { Check, HttpResponse, RawFinding, ScanContext } from "../context";

/** Most GETs one scan sends to API routes. */
export const MAX_ROUTE_REQUESTS = 5;

/**
 * Finds `/api/...` paths the site's own page and scripts mention, sends one
 * plain GET to a few of them and reports those that answer with real data.
 * Active mode only. Response values never leave this file: a finding holds
 * the route, an item count and field names.
 */
export const checkRoutes: Check = async (ctx) => {
  if (ctx.mode !== "active") return [];
  const origin = scannedOrigin(ctx);
  if (!origin) return [];

  const findings: RawFinding[] = [];
  let sent = 0;
  for (const route of findRoutes(ctx, origin)) {
    if (sent >= MAX_ROUTE_REQUESTS) break;
    let response: HttpResponse;
    try {
      response = await ctx.http(origin + route, { method: "GET" });
    } catch (error) {
      if (!(error instanceof ScanHttpError)) throw error;
      if (error.code === "budget_exhausted") break;
      // Refused before anything was sent, so it doesn't use up a request.
      if (error.code !== "robots_disallowed" && error.code !== "blocked_address") sent++;
      continue;
    }
    sent++;
    if (response.status === 429) break;
    if (response.status !== 200 || originOf(response.url) !== origin) continue;

    const shape = describeData(response);
    if (!shape) continue;
    findings.push({
      kind: "unauthenticated_route",
      category: "missing_auth",
      subject: route,
      detail:
        `A plain GET without a login returned ${shape}. ` +
        "Some routes are meant to be public, so check whether this one should be.",
      location: route,
    });
  }
  return findings;
};

// --- Finding routes ---------------------------------------------------------

/**
 * Where relative paths lead: the page's origin after redirects. Null if the
 * redirect left the site that was opted in (http->https and www are fine).
 */
export function scannedOrigin(ctx: ScanContext): string | null {
  const page = parseUrl(ctx.page.url) ?? ctx.target;
  const bare = (host: string) => host.replace(/^www\./, "");
  return bare(page.hostname) === bare(ctx.target.hostname) ? page.origin : null;
}

/** A whole quoted string that starts at `/api/`, with or without an origin. */
const API_STRING =
  /(\\?["'`])((?:(?:https?:)?\/\/[^\s"'`\\\/]+)?\/api\/[^\s"'`\\]*)\1/g;

/** Longer than any real route; keeps the pattern checks below cheap. */
const MAX_PATH_LENGTH = 300;

/** Paths worth one GET, most sensitive-looking first. */
function findRoutes(ctx: ScanContext, origin: string): string[] {
  const routes = new Map<string, string>();
  for (const raw of [...pagesOf(ctx), ...ctx.bundles].map((source) => source.body)) {
    const source = raw.replace(/\\\/|\\u002f/gi, "/");
    for (const match of source.matchAll(API_STRING)) {
      const literal = match[2];
      const end = match.index + match[0].length;
      const before = source.slice(Math.max(0, match.index - 200), match.index);
      const after = source.slice(end, end + 400);

      const cut = literal.search(/[?#]/);
      const path = cut < 0 ? literal : literal.slice(0, cut);
      if (path.length > MAX_PATH_LENGTH || isUnresolved(path, cut >= 0, before, after)) continue;
      if (isWriteCall(before, after)) continue;

      const url = parseUrl(path, origin);
      if (!url || url.origin !== origin) continue;
      if (!/^\/api\/./.test(url.pathname)) continue;
      if (hasTokenLikeSegment(url.pathname)) continue;
      // The query is never sent, but it can show what the route is for.
      if (mayHaveSideEffect(url.pathname) || mayHaveSideEffect(literal.slice(path.length))) continue;

      const key = url.pathname.replace(/\/+$/, "");
      if (!routes.has(key)) routes.set(key, url.pathname);
    }
  }
  // Array.sort is stable, so ties keep the order they were found in.
  return [...routes.values()].sort((a, b) => sensitivity(b) - sensitivity(a));
}

/** True when the script builds the path from parts we can't see. */
function isUnresolved(path: string, hasQuery: boolean, before: string, after: string): boolean {
  if (/[{}[\]<>()*$|^]|\/:|%s|\.\.\.|\/(?:undefined|null)(?:\/|$)/.test(path)) return true;
  // Something in front, such as another service's base URL.
  if (/\+\s*$|\.concat\([^()]*$/.test(before)) return true;
  // Used to compare or match, not as a route.
  if (/\.(?:startsWith|endsWith|includes|indexOf|match|split)\(\s*$/.test(before)) return true;
  // Something added behind. Once a query has started, the path is complete.
  return !hasQuery && /^\s*[+.]/.test(after);
}

/**
 * True when this use sends something other than a GET. Handlers often forget
 * to check the method, so a GET could then do the same work. A route the site
 * also reads elsewhere is still found through that other use.
 */
function isWriteCall(before: string, after: string): boolean {
  if (/\.(?:post|put|patch|delete|del)\(\s*$/i.test(before)) return true;
  const otherMethod = /\bmethod\\?["']?\s*[:=]\s*(?!\\?["'`]?(?:GET|HEAD)\b)/i;
  const sameObject = before.slice(Math.max(...["{", "}", "(", ")", "<", ">"].map((c) => before.lastIndexOf(c))) + 1);
  return otherMethod.test(sameObject) || otherMethod.test(restOfCall(after));
}

/** The text up to where the surrounding call, object or HTML tag ends. */
function restOfCall(after: string): string {
  let depth = 0;
  for (let i = 0; i < after.length; i++) {
    const c = after[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && --depth < 0) return after.slice(0, i);
    else if ((c === "<" || c === ";") && depth === 0) return after.slice(0, i);
  }
  return after;
}

/** An id or token in the path could itself be what grants access. */
function hasTokenLikeSegment(path: string): boolean {
  return path.split("/").some((s) => /^(?=.*\d)(?=.*[a-z])[\w.~%-]{20,}$/i.test(s));
}

/** Clear even inside a longer word, such as `deleteuser`. */
const SIDE_EFFECT_PART =
  /delete|remove|destroy|purge|logout|signout|signoff|log-out|sign-out|reset|revoke|cancel|refund|subscribe(?!r)|webhook|cron|callback|checkout|send|notify|trigger|execute|create|update|insert|upsert|upload|import|export|publish|deploy|migrate|generate|validate|activate|verify|confirm|register|signup|signin|login|authorize|oauth|csrf/;

/** Too common inside other words, so matched whole only. */
const SIDE_EFFECT_WORDS = new Set(
  (
    "accept add ai approve ask backup build buy charge chat clear completion completions connect " +
    "crawl decline disable disconnect draft drop edit email enable exec flush follow hook hooks " +
    "invite job jobs join leave like log mail mutate new pay ping preview process purchase queue " +
    "rebuild redeem refresh reindex reject restart restore run save scan scrape seed set share " +
    "shutdown sms start stop submit sync task token track transfer unfollow unlock vote worker write"
  ).split(" "),
);

function words(path: string): string[] {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Not valid percent-encoding: judge it as written.
  }
  return decoded
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** True when a GET might change something, send something or start work. */
function mayHaveSideEffect(path: string): boolean {
  const parts = words(path);
  return SIDE_EFFECT_PART.test(parts.join("-")) || parts.some((w) => SIDE_EFFECT_WORDS.has(w));
}

const SENSITIVITY: [RegExp, number][] = [
  [/admin|internal|private|secret|credential|password|apikey|^keys?$|^tokens$|^env$|debug/, 4],
  [/user|customer|account|profile|member|patient|client|employee|contact|lead|subscriber|^me$/, 3],
  [/order|payment|invoice|billing|transaction|subscription|message|^emails$|document|file|^logs$/, 2],
  [/health|status|version|session|providers|config|^og$|manifest|locale/, -1],
];

function sensitivity(path: string): number {
  const scores = words(path).flatMap((w) => SENSITIVITY.filter(([re]) => re.test(w)).map(([, n]) => n));
  return scores.length ? Math.max(...scores) : 0;
}

// --- Judging responses ------------------------------------------------------

type JsonObject = Record<string, unknown>;

const isObject = (v: unknown): v is JsonObject =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Keys, without case or separators, that say nothing about real records. */
const TRIVIAL_KEYS = new Set(
  (
    // status, health and errors
    "status statuscode statustext state ok success message msg code detail reason title description " +
    "health healthy uptime latency responsetime memory cpu ping pong version apiversion build commit " +
    "sha branch region host hostname service name env environment nodeenv time timestamp now date " +
    "datetime servertime requestid traceid " +
    // sessions
    "authenticated isauthenticated loggedin isloggedin expires expiresat csrftoken " +
    // paging
    "total totalcount totalpages count page pages pagesize perpage limit offset cursor nextcursor " +
    "next previous prev hasmore hasnext " +
    // public client config and API descriptions
    "theme locale locales language languages currency timezone maintenance maintenancemode features " +
    "featureflags flags appname sitename siteurl baseurl apiurl appurl publickey publishablekey " +
    "stripepublishablekey sitekey clientid measurementid supabaseurl supabaseanonkey anonkey " +
    "endpoints routes documentation docs links"
  ).split(" "),
);

const STATUS_WORD =
  /^(?:ok|okay|up|down|alive|healthy|unhealthy|pass|fail|running|ready|online|offline|connected|disconnected|operational|degraded|error|success|true|false|none|null|guest|anonymous|unauthenticated|unauthorized|forbidden|pong)$/i;

/** Deeper than any real envelope; also stops hostile nesting. */
const MAX_DEPTH = 8;

function isErrorObject(o: JsonObject): boolean {
  const filled = (v: unknown) => Boolean(v) && !(Array.isArray(v) && v.length === 0);
  return (
    filled(o.error) ||
    filled(o.errors) ||
    o.success === false ||
    o.ok === false ||
    Number(o.statusCode) >= 400 ||
    /^(?:error|fail|failed|unauthorized|forbidden|unauthenticated)$/i.test(String(o.status))
  );
}

/** Whether there is anything here beyond status, config, errors or blanks. */
function hasData(value: unknown, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  if (typeof value === "number") return true;
  if (typeof value === "string") return value.trim() !== "" && !STATUS_WORD.test(value.trim());
  if (Array.isArray(value)) return value.some((v) => hasData(v, depth + 1));
  if (!isObject(value)) return false;
  if (isErrorObject(value) || "openapi" in value || "swagger" in value) return false;
  return Object.entries(value).some(([k, v]) => isDataField(k, v, depth));
}

function isDataField(key: string, value: unknown, depth: number): boolean {
  return !TRIVIAL_KEYS.has(key.toLowerCase().replace(/[^a-z0-9]/g, "")) && hasData(value, depth + 1);
}

/** The data's shape in words, without any value; null if there is no real data. */
function describeData(response: HttpResponse): string | null {
  let data = parseJson(response.body, response.truncated);
  if (!hasData(data)) return null;

  // Step into envelopes such as { data: { users: [...] }, total: 3 }.
  for (let depth = 0; depth < MAX_DEPTH && isObject(data); depth++) {
    const filled = Object.entries(data).filter(([k, v]) => isDataField(k, v, 0));
    if (filled.length !== 1 || typeof filled[0][1] !== "object") break;
    data = filled[0][1];
  }

  if (Array.isArray(data)) {
    const count = `${response.truncated ? "at least " : ""}${data.length} item${data.length === 1 ? "" : "s"}`;
    return `a JSON list of ${count}${fieldText(data.filter(isObject).slice(0, 20))}`;
  }
  return `a JSON object${fieldText([data as JsonObject])}`;
}

/**
 * Field names, minus any that could be data: JSON is also used as a map keyed
 * by e-mail, id or user name, so a key that holds an object is only counted.
 */
function fieldText(records: JsonObject[]): string {
  const names = new Set<string>();
  const unnamed = new Set<string>();
  for (const record of records) {
    for (const [key, value] of Object.entries(record)) {
      const nameable = /^[a-z_][a-z_-]*\d{0,2}$/i.test(key) && key.length <= 30 && !isObject(value);
      (nameable ? names : unnamed).add(key);
    }
  }
  for (const key of unnamed) names.delete(key);
  const shown = [...names].slice(0, 12);
  const rest = names.size - shown.length + unnamed.size;
  if (!shown.length) return rest ? ` with ${rest} field${rest === 1 ? "" : "s"}` : "";
  return ` with the fields ${shown.join(", ")}${rest ? ` and ${rest} more` : ""}`;
}

function parseJson(body: string, truncated: boolean): unknown {
  const text = body.replace(/^\uFEFF/, "").trim();
  if (!/^[[{]/.test(text)) return undefined;
  try {
    return JSON.parse(truncated ? closeCutJson(text) : text);
  } catch {
    return undefined;
  }
}

/** Drops the unfinished last value of JSON cut at the size cap and closes it. */
function closeCutJson(text: string): string {
  const closers: string[] = [];
  let inString = false;
  let end = 0;
  let endDepth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{" || c === "[") closers.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") {
      closers.pop();
      end = i + 1;
      endDepth = closers.length;
    } else if (c === ",") {
      end = i;
      endDepth = closers.length;
    }
  }
  // Levels below endDepth were open at `end` and still are: anything that
  // closed later would have moved `end`.
  return text.slice(0, end) + closers.slice(0, endDepth).reverse().join("");
}

// --- URLs -------------------------------------------------------------------

function parseUrl(url: string, base?: string): URL | null {
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}

const originOf = (url: string) => parseUrl(url)?.origin;
