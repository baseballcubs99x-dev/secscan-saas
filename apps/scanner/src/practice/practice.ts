import { randomBytes } from "node:crypto";
import http from "node:http";
import https from "node:https";
import type { ScanReport } from "@secscan/shared/types";
import type { FindingKind } from "../context";
import { DomainLimiter } from "../http";
import { ownershipInstructions, OwnershipError, runVerifiedScan } from "../ownership";
import type { OwnershipDeps } from "../ownership";
import { DATABASE_HOST, startDatabase, startSite } from "./site";
import type { Version } from "./site";

/**
 * How the report names each planted hole. A new FindingKind fails the type
 * check until it is listed here, so a new check can't be left out by accident.
 */
const PLANTED: Record<FindingKind, string[]> = {
  stripe_live_key: ["exposed_secret:stripe_live:1"],
  stripe_test_key: ["exposed_secret:stripe_test:1"],
  openai_key: ["exposed_secret:openai:1"],
  anthropic_key: ["exposed_secret:anthropic:1"],
  supabase_service_role: ["exposed_secret:supabase_service_role:1"],
  aws_access_key: ["exposed_secret:aws:1"],
  github_token: ["exposed_secret:github:1"],
  slack_token: ["exposed_secret:slack:1"],
  private_key_pem: ["exposed_secret:pem:1"],
  generic_secret: ["exposed_secret:generic:1"],
  supabase_table_readable: ["database_exposure:supabase:1", "database_exposure:supabase:2"],
  unauthenticated_route: ["missing_auth:route:1"],
  no_rate_limit: ["missing_rate_limit:login:1"],
  exposed_git_directory: ["other:git:1"],
  exposed_env_file: ["other:env:1"],
  no_clickjacking_protection: ["other:frame:1"],
  reflected_cors_origin: ["other:cors:1"],
  insecure_session_cookie: ["other:cookie:1"],
  cookie_missing_attributes: ["other:cookie_attr:1"],
  open_redirect_pattern: ["other:redirect:1"],
  // These only apply to https pages, and the practice site is plain http. Their own tests cover them.
  missing_hsts: [],
  mixed_content_active: [],
  mixed_content_passive: [],
};

export interface PracticeResult {
  /** Whether a full scan was refused before the owner added the tag. */
  refusedWithoutProof: boolean;
  report: ScanReport;
  /** Planted holes the scan didn't report. */
  missed: string[];
  /** Reported, but not planted. */
  falseAlarms: string[];
  /** Requests the site and its database received during the scan itself. */
  requests: string[];
  seconds: number;
}

/**
 * Does what a customer does: tries a full scan, proves ownership with the tag,
 * then scans. The request limit is the one real scans have by default.
 */
export async function practise(version: Version, requestsPerMinute = 30): Promise<PracticeResult> {
  process.env.SCANNER_OWNERSHIP_SECRET ||= randomBytes(32).toString("hex");
  const site = await startSite(version);
  const database = await startDatabase(version);
  const restore = sendDatabaseRequestsTo(database.port);
  try {
    const owner = { url: `http://bakery.test:${site.port}/`, accountId: "practice-owner" };
    const deps: OwnershipDeps = {
      allowPort: true,
      resolveTxt: async () => {
        throw Object.assign(new Error("no record"), { code: "ENOTFOUND" });
      },
      http: {
        limiter: new DomainLimiter(() => requestsPerMinute),
        robots: new Map(),
        allowAddresses: ["127.0.0.1"],
        // Only the two practice names exist, so a run can't reach a real site.
        resolve: async (name) => {
          if (name === "bakery.test" || name === DATABASE_HOST) return [{ address: "127.0.0.1", family: 4 }];
          throw Object.assign(new Error("not a practice address"), { code: "ENOTFOUND" });
        },
      },
    };

    const refusedWithoutProof = await runVerifiedScan(owner, deps).then(
      () => false,
      (error) => {
        if (error instanceof OwnershipError) return true;
        throw error;
      },
    );

    site.addToHead(ownershipInstructions(owner, deps).tag.html);
    site.requests.length = 0;
    const started = performance.now();
    const report = await runVerifiedScan(owner, deps);
    const found = report.findings.map(({ id }) => id);
    const planted = version === "leaky" ? Object.values(PLANTED).flat() : [];
    return {
      refusedWithoutProof,
      report,
      missed: planted.filter((id) => !found.includes(id)),
      falseAlarms: found.filter((id) => !planted.includes(id)),
      requests: [...site.requests, ...database.requests],
      seconds: (performance.now() - started) / 1000,
    };
  } finally {
    restore();
    site.close();
    database.close();
  }
}

/**
 * The scanner reaches Supabase only over https at its real address. This sends
 * those requests to the stand-in, and leaves the scanner's own code as it is.
 */
function sendDatabaseRequestsTo(port: number): () => void {
  const original = https.request;
  https.request = ((options: http.RequestOptions, ...rest: []) =>
    options.host === DATABASE_HOST
      ? http.request({ ...options, protocol: "http:", port }, ...rest)
      : original(options, ...rest)) as typeof https.request;
  return () => {
    https.request = original;
  };
}
