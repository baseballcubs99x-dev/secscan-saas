import { createHmac } from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import type { ScanReport } from "@secscan/shared/types";
import { ScanHttpError } from "./context";
import { parseTarget, scan } from "./engine";
import { budgetDomain, createHttpClient } from "./http";
import type { HttpClientOptions } from "./http";

/**
 * Proves that a customer controls a site before it gets an active scan.
 *
 * The customer publishes a code in a file or a DNS record. Both are public, so
 * the code is tied to one account and one host: copying another customer's
 * code, or pointing at their proof, proves nothing.
 */

const PROOF_PATH = "/.well-known/secscan.txt";
const PROOF_LABEL = "_secscan";
const MIN_SECRET_LENGTH = 32;
const MAX_PROOF_BYTES = 4 * 1024;

export interface OwnershipRequest {
  url: string;
  /** The signed-in user's id, taken from the session and never from the request body. */
  accountId: string;
}

/** What to show the customer. They need only one of the two. */
export interface OwnershipInstructions {
  host: string;
  file: { url: string; content: string };
  dns: { type: "TXT"; name: string; value: string };
}

export type OwnershipResult =
  | { verified: true; host: string; method: "file" | "dns" }
  /** Why each way failed, in words a customer can act on. */
  | { verified: false; host: string; problems: { file: string; dns: string } };

export class OwnershipError extends Error {
  constructor(readonly result: Extract<OwnershipResult, { verified: false }>) {
    super(`Ownership of ${result.host} isn't proven, so it can't get an active scan.`);
    this.name = "OwnershipError";
  }
}

/** Tests only, and not exported from the package. */
export interface OwnershipDeps {
  http?: Omit<HttpClientOptions, "mode">;
  resolveTxt?: (name: string) => Promise<string[][]>;
  allowPort?: boolean;
}

export function ownershipInstructions(
  { url, accountId }: OwnershipRequest,
  deps: OwnershipDeps = {},
): OwnershipInstructions {
  const target = parseTarget(url);
  const host = target.hostname.replace(/\.$/, "");
  if (net.isIP(host.replace(/^\[|\]$/g, ""))) {
    throw new Error("Use the site's domain name, not an IP address.");
  }
  // Another port can belong to someone else on the same machine.
  if (target.port && !deps.allowPort) throw new Error("Use the site's address without a port number.");

  const proof = `secscan-verification=${code(accountId, host)}`;
  return {
    host,
    file: { url: new URL(PROOF_PATH, target.origin).href, content: proof },
    dns: { type: "TXT", name: `${PROOF_LABEL}.${host}`, value: proof },
  };
}

/** Looks for the proof now. Sites change hands, so never store the answer for later scans. */
export async function verifyOwnership(
  request: OwnershipRequest,
  deps: OwnershipDeps = {},
): Promise<OwnershipResult> {
  const { host, file, dns: record } = ownershipInstructions(request, deps);
  const [fileProblem, dnsProblem] = await Promise.all([
    checkFile(file.url, file.content, deps),
    checkDns(record.name, record.value, deps),
  ]);
  if (!fileProblem) return { verified: true, host, method: "file" };
  if (!dnsProblem) return { verified: true, host, method: "dns" };
  return { verified: false, host, problems: { file: fileProblem, dns: dnsProblem } };
}

/** An active scan that can't run without proof. Rejects with an OwnershipError when there is none. */
export async function runVerifiedScan(
  request: OwnershipRequest,
  deps: OwnershipDeps = {},
): Promise<ScanReport> {
  const result = await verifyOwnership(request, deps);
  if (!result.verified) throw new OwnershipError(result);
  return scan(request.url, { mode: "active", exactHost: true, http: deps.http });
}

function code(accountId: string, host: string): string {
  const secret = process.env.SCANNER_OWNERSHIP_SECRET ?? "";
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`Set SCANNER_OWNERSHIP_SECRET to at least ${MIN_SECRET_LENGTH} random characters.`);
  }
  // Without this, every signed-out visitor would share one code.
  if (typeof accountId !== "string" || !accountId.trim()) throw new Error("An account id is needed.");
  return createHmac("sha256", secret)
    .update(JSON.stringify(["ownership-v1", accountId, host]))
    .digest("base64url");
}

/** Undefined when the proof is there, otherwise what's wrong. */
async function checkFile(url: string, proof: string, deps: OwnershipDeps): Promise<string | undefined> {
  try {
    const http = createHttpClient({ ...deps.http, maxBodyBytes: MAX_PROOF_BYTES });
    const response = await http(url);
    // A forwarded address says who runs the other site, not this one.
    if (budgetDomain(new URL(response.url)) !== budgetDomain(new URL(url))) {
      return "The file's address redirects to a different site.";
    }
    if (response.status !== 200) return `The file isn't there yet (status ${response.status}).`;
    // One line per account, so an owner and their agency can both have one.
    const lines = response.body.split(/\r?\n/).map((line) => line.trim());
    return lines.includes(proof) ? undefined : "The file is there, but doesn't contain this code.";
  } catch (error) {
    if (!(error instanceof ScanHttpError)) throw error;
    if (error.code === "robots_disallowed") {
      return "The site's robots.txt doesn't let us read the file. Allow it, or use the DNS record.";
    }
    return error.message;
  }
}

async function checkDns(name: string, proof: string, deps: OwnershipDeps): Promise<string | undefined> {
  const resolver = new dns.Resolver({ timeout: 2_000, tries: 2 });
  try {
    const records = await (deps.resolveTxt ?? ((each) => resolver.resolveTxt(each)))(name);
    // Long values arrive in pieces.
    if (records.some((pieces) => pieces.join("").trim() === proof)) return undefined;
    return "The DNS record is there, but doesn't contain this code.";
  } catch (error) {
    const reason = (error as { code?: unknown } | undefined)?.code;
    if (reason === "ENOTFOUND" || reason === "ENODATA") {
      return "The DNS record isn't there yet. New records can take a while to appear.";
    }
    return "Couldn't look up the DNS record. Try again in a minute.";
  }
}
