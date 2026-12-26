import type { FindingCategory } from "@secscan/shared/types";

/**
 * Internal contract between the engine, the checks and scoring.
 * Every check is `(ctx) => Promise<RawFinding[]>`; `scoring.ts` turns raw
 * findings into the public `Finding` shape.
 */

/**
 * passive: only reads the page, a few key pages it links to and their
 * same-origin scripts (the default).
 * active: also probes the database, API routes and login routes. Only for
 * sites whose owner has opted in.
 */
export type ScanMode = "passive" | "active";

export interface HttpRequest {
  method?: "GET" | "HEAD" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /** False returns a redirect as it is, so the request can't reach another site. */
  followRedirects?: boolean;
}

export interface HttpResponse {
  /** Final URL after redirects. */
  url: string;
  status: number;
  /** Lower-case header names. */
  headers: Record<string, string>;
  /** Text, cut at the engine's size cap. Never log it or put it in a finding. */
  body: string;
  truncated: boolean;
  elapsedMs: number;
}

/**
 * The only way a check may touch the network. The engine's implementation
 * blocks private addresses (also after redirects), respects robots.txt and
 * applies the per-domain request limit, a timeout and a size cap.
 * Rejects with a ScanHttpError when a request is refused or fails.
 */
export type HttpClient = (url: string, request?: HttpRequest) => Promise<HttpResponse>;

export type ScanHttpErrorCode =
  | "blocked_address"
  | "robots_disallowed"
  | "budget_exhausted"
  | "timeout"
  | "network";

export class ScanHttpError extends Error {
  constructor(
    readonly code: ScanHttpErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ScanHttpError";
  }
}

export interface Bundle {
  /** Absolute URL, or `<page url>#inline-<n>` for an inline script. */
  url: string;
  body: string;
}

export interface ScanContext {
  target: URL;
  mode: ScanMode;
  http: HttpClient;
  page: HttpResponse;
  /** Key pages the first one links to, such as login or checkout. Same origin as `page`. */
  extraPages?: HttpResponse[];
  /** Scripts of every page read. */
  bundles: Bundle[];
}

/** Every page read, the one asked for first. */
export function pagesOf(ctx: ScanContext): HttpResponse[] {
  return [ctx.page, ...(ctx.extraPages ?? [])];
}

export type FindingKind =
  // checks/secrets.ts
  | "openai_key"
  | "anthropic_key"
  | "stripe_live_key"
  | "stripe_test_key"
  | "supabase_service_role"
  | "aws_access_key"
  | "github_token"
  | "slack_token"
  | "private_key_pem"
  | "generic_secret"
  // checks/supabase.ts
  | "supabase_table_readable"
  // checks/routes.ts
  | "unauthenticated_route"
  // checks/rateLimit.ts
  | "no_rate_limit"
  // checks/exposedFiles.ts
  | "exposed_git_directory"
  | "exposed_env_file"
  // checks/clickjacking.ts
  | "no_clickjacking_protection"
  // checks/cors.ts
  | "reflected_cors_origin"
  // checks/insecureCookies.ts
  | "insecure_session_cookie"
  | "cookie_missing_attributes"
  // checks/hsts.ts
  | "missing_hsts"
  // checks/openRedirect.ts
  | "open_redirect_pattern"
  // checks/mixedContent.ts
  | "mixed_content_active"
  | "mixed_content_passive";

export interface RawFinding {
  kind: FindingKind;
  category: FindingCategory;
  /** What it is about, never a secret: a table name, a route, a key's label. */
  subject: string;
  /** Already masked. Never a raw secret and never row contents. */
  detail: string;
  location?: string;
}

export type Check = (ctx: ScanContext) => Promise<RawFinding[]>;
