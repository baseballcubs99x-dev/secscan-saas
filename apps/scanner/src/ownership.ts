import { createHmac } from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import type { ScanReport } from "@secscan/shared/types";
import { readTags } from "./collect";
import { ScanHttpError } from "./context";
import type { HttpClient, HttpResponse } from "./context";
import { parseTarget, scan } from "./engine";
import { budgetDomain, createHttpClient } from "./http";
import type { HttpClientOptions } from "./http";

/**
 * Proves that a customer controls a site before it gets an active scan.
 *
 * The customer publishes a code in a tag on their home page, a file or a DNS
 * record. All are public, so
 * the code is tied to one account and one host: copying another customer's
 * code, or pointing at their proof, proves nothing.
 */

const PROOF_PATH = "/.well-known/secscan.txt";
const PROOF_LABEL = "_secscan";
const TAG_NAME = "secscan-verification";
const MIN_SECRET_LENGTH = 32;
/** Plenty for a page's head, which is all we read of it. */
const MAX_PROOF_BYTES = 512 * 1024;

export interface OwnershipRequest {
  url: string;
  /** The signed-in user's id, taken from the session and never from the request body. */
  accountId: string;
}

/** What to show the customer. They need only one of the three. */
export interface OwnershipInstructions {
  host: string;
  /** The easy way: `prompt` is ready to paste into the AI tool that built the site. */
  tag: { html: string; prompt: string };
  file: { url: string; content: string };
  dns: { type: "TXT"; name: string; value: string };
}

export type OwnershipResult =
  | { verified: true; host: string; method: "tag" | "file" | "dns" }
  /** Why each way failed, in words a customer can act on. */
  | { verified: false; host: string; problems: { tag: string; file: string; dns: string } };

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

  const value = code(accountId, host);
  const proof = `${TAG_NAME}=${value}`;
  const html = `<meta name="${TAG_NAME}" content="${value}">`;
  return {
    host,
    tag: { html, prompt: tagPrompt(host, html) },
    file: { url: new URL(PROOF_PATH, target.origin).href, content: proof },
    dns: { type: "TXT", name: `${PROOF_LABEL}.${host}`, value: proof },
  };
}

/** Looks for the proof now. Sites change hands, so never store the answer for later scans. */
export async function verifyOwnership(
  request: OwnershipRequest,
  deps: OwnershipDeps = {},
): Promise<OwnershipResult> {
  const { host, tag, file, dns: record } = ownershipInstructions(request, deps);
  const http = createHttpClient({ ...deps.http, maxBodyBytes: MAX_PROOF_BYTES });
  const [tagProblem, fileProblem, dnsProblem] = await Promise.all([
    checkTag(new URL("/", file.url).href, tag.html, http),
    checkFile(file.url, file.content, http),
    checkDns(record.name, record.value, deps),
  ]);
  if (!tagProblem) return { verified: true, host, method: "tag" };
  if (!fileProblem) return { verified: true, host, method: "file" };
  if (!dnsProblem) return { verified: true, host, method: "dns" };
  return { verified: false, host, problems: { tag: tagProblem, file: fileProblem, dns: dnsProblem } };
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

function tagPrompt(host: string, html: string): string {
  return [
    `Add this tag to the home page of my site, ${host}, so that SecScan can confirm the site is mine:`,
    "",
    html,
    "",
    "- Put it inside <head>, exactly as written, and keep any similar tag that is already there.",
    "- It must be in the HTML the server sends, not added later by JavaScript. In a Vite or plain HTML project, put it in index.html. In a Next.js app, add it through the root layout's metadata.",
    "- The code is safe to make public. Don't change anything else.",
    "- Then tell me to publish the site.",
  ].join("\n");
}

/** Each check gives undefined when the proof is there, otherwise what's wrong. */
type Problem = string | undefined;

async function checkTag(url: string, html: string, http: HttpClient): Promise<Problem> {
  const wanted = /content="([^"]+)"/.exec(html)![1];
  return readProof(url, http, "home page", (response) => {
    if (response.status !== 200) return `The home page answered with status ${response.status}.`;
    const codes = headCodes(response.body);
    if (codes.includes(wanted)) return undefined;
    return codes.length > 0
      ? "The tag is on the home page, but with a different code."
      : "The tag isn't on the home page yet. Publish the site after adding it, and check that it's in the page's HTML, not added by JavaScript.";
  });
}

const HEAD_TAGS = new Set(["html", "head", "meta", "title", "link", "script", "style", "base", "noscript"]);

/** Codes in the page's head only: visitors can sometimes put their own HTML in the body. */
function headCodes(body: string): string[] {
  const codes: string[] = [];
  for (const { name, attributes } of readTags(body)) {
    if (!HEAD_TAGS.has(name)) break; // Anything else starts the body, as in a browser.
    if (name === "meta" && attributes.get("name")?.toLowerCase() === TAG_NAME) {
      codes.push((attributes.get("content") ?? "").trim());
    }
  }
  return codes;
}

async function checkFile(url: string, proof: string, http: HttpClient): Promise<Problem> {
  return readProof(url, http, "file", (response) => {
    if (response.status !== 200) return `The file isn't there yet (status ${response.status}).`;
    // One line per account, so an owner and their agency can both have one.
    const lines = response.body.split(/\r?\n/).map((line) => line.trim());
    return lines.includes(proof) ? undefined : "The file is there, but doesn't contain this code.";
  });
}

async function readProof(
  url: string,
  http: HttpClient,
  what: string,
  judge: (response: HttpResponse) => Problem,
): Promise<Problem> {
  try {
    const response = await http(url);
    // A forwarded address says who runs the other site, not this one.
    if (budgetDomain(new URL(response.url)) !== budgetDomain(new URL(url))) {
      return `The ${what} redirects to a different site.`;
    }
    return judge(response);
  } catch (error) {
    if (!(error instanceof ScanHttpError)) throw error;
    if (error.code === "robots_disallowed") {
      return `The site's robots.txt doesn't let us read the ${what}. Allow it, or use the DNS record.`;
    }
    return error.message;
  }
}

async function checkDns(name: string, proof: string, deps: OwnershipDeps): Promise<Problem> {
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
