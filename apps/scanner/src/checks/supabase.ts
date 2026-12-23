import { pagesOf, ScanHttpError } from "../context";
import type { Check, HttpResponse, RawFinding, ScanContext } from "../context";

const TABLES = ["users", "profiles", "orders"];

/** Bound the work a page can cause by listing many projects or keys. */
const MAX_PROJECTS = 5;
const MAX_KEYS_PER_PROJECT = 2;
const MAX_MATCHES_PER_SOURCE = 100;

const REF = "[a-z0-9]{20}";
/** A slash as written in source: plain, or escaped in JSON (`\/`, `\u002F`). */
const SLASH = "(?:\\\\?/|\\\\u002[fF])";
const PROJECT_URL = new RegExp(
  `https:${SLASH}${SLASH}(${REF})\\.supabase\\.co(?![\\w@:-]|\\.\\w)`,
  "g",
);
const REF_ONLY = new RegExp(`^${REF}$`);
const JWT = /(?<![\w-])eyJ[\w-]{5,1000}\.(eyJ[\w-]{5,2000})\.[\w-]{10,1000}/g;
const PUBLISHABLE_KEY = /(?<![\w-])sb_publishable_[\w-]{20,200}/g;

interface PublicKey {
  value: string;
  isJwt: boolean;
  /** Where the key was found. */
  location: string;
}

interface Project {
  ref: string;
  keys: PublicKey[];
}

/**
 * Reports tables that anyone can read with the site's public Supabase key.
 * Sends only HEAD requests that ask for a row count, so no row is ever
 * fetched. Uses only public keys: service-role and secret keys are ignored
 * here and reported by the secrets check.
 */
export const checkSupabase: Check = async (ctx) => {
  if (ctx.mode !== "active") return [];

  const findings: RawFinding[] = [];

  for (const { ref, keys } of findProjects(ctx)) {
    for (const key of keys) {
      let refused = 0;

      for (const table of TABLES) {
        let response: HttpResponse;
        try {
          response = await countRows(ctx, ref, key, table);
        } catch (error) {
          if (!(error instanceof ScanHttpError)) throw error;
          if (error.code === "budget_exhausted") return findings;
          continue;
        }

        if (response.status === 429) return findings;
        if (response.status === 401) refused++;

        const rows = readableRows(response, ref);
        if (rows > 0) {
          findings.push({
            kind: "supabase_table_readable",
            category: "database_exposure",
            subject: table,
            detail:
              `Anyone can read ${rows} ${rows === 1 ? "row" : "rows"} of the "${table}" table ` +
              `in Supabase project ${ref} with the public key in the site's code.`,
            location: key.location,
          });
        }
      }

      // 401 for every table can mean that this key is disabled, so only then
      // is the project's next key worth trying.
      if (refused < TABLES.length) break;
    }
  }

  return findings;
};

function countRows(ctx: ScanContext, ref: string, key: PublicKey, table: string) {
  const headers: Record<string, string> = { apikey: key.value, prefer: "count=exact" };
  // Publishable keys are not JWTs and must not be sent as a bearer token.
  if (key.isJwt) headers.authorization = `Bearer ${key.value}`;
  return ctx.http(`https://${ref}.supabase.co/rest/v1/${table}?limit=1`, {
    method: "HEAD",
    headers,
  });
}

/**
 * The total from a `Content-Range` such as `0-0/42`. Zero when there is no
 * proof of readable rows: an empty table (`*` + `/0`) looks the same as one
 * whose rows are hidden by Row Level Security.
 */
function readableRows(response: HttpResponse, ref: string): number {
  // PostgREST answers 206 when the table has more rows than the limit.
  if (response.status !== 200 && response.status !== 206) return 0;
  if (new URL(response.url).origin !== `https://${ref}.supabase.co`) return 0;
  const total = /^(?:\d+-\d+|\*)\/(\d+)$/.exec(response.headers["content-range"]?.trim() ?? "");
  return total ? Number(total[1]) : 0;
}

/** Projects whose URL and public key both appear in the page or its scripts. */
function findProjects(ctx: ScanContext): Project[] {
  // Scripts first, so that a key's location names the script, not the page.
  const sources = [...ctx.bundles, ...pagesOf(ctx).map(({ url, body }) => ({ url, body }))].map((source) => ({
    ...source,
    urls: matches(source.body, PROJECT_URL).map((m) => ({ ref: m[1], index: m.index ?? 0 })),
  }));

  const projects = new Map<string, Project>();
  for (const { ref } of sources.flatMap((source) => source.urls)) {
    if (!projects.has(ref)) projects.set(ref, { ref, keys: [] });
  }
  const onlyRef = projects.size === 1 ? [...projects.keys()][0] : undefined;

  const addKey = (ref: string | undefined, key: PublicKey) => {
    const keys = ref === undefined ? undefined : projects.get(ref)?.keys;
    if (!keys || keys.length >= MAX_KEYS_PER_PROJECT) return;
    if (!keys.some((known) => known.value === key.value)) keys.push(key);
  };

  for (const { url: location, body, urls } of sources) {
    for (const match of matches(body, JWT)) {
      addKey(anonKeyRef(match[1]), { value: match[0], isJwt: true, location });
    }
    for (const match of matches(body, PUBLISHABLE_KEY)) {
      // These keys don't name their project: use the closest URL in the same
      // script, or else the site's only project.
      const index = match.index ?? 0;
      const [nearest] = [...urls].sort(
        (a, b) => Math.abs(a.index - index) - Math.abs(b.index - index),
      );
      addKey(nearest?.ref ?? onlyRef, { value: match[0], isJwt: false, location });
    }
  }

  return [...projects.values()].filter(({ keys }) => keys.length > 0).slice(0, MAX_PROJECTS);
}

function matches(body: string, pattern: RegExp): RegExpMatchArray[] {
  const found: RegExpMatchArray[] = [];
  for (const match of body.matchAll(pattern)) {
    if (found.push(match) >= MAX_MATCHES_PER_SOURCE) break;
  }
  return found;
}

/** The project ref in a JWT payload, only if the token's role is `anon`. */
function anonKeyRef(payload: string): string | undefined {
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof claims !== "object" || claims === null) return undefined;
    const { role, ref } = claims as Record<string, unknown>;
    return role === "anon" && typeof ref === "string" && REF_ONLY.test(ref) ? ref : undefined;
  } catch {
    return undefined;
  }
}
