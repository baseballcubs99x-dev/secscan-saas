import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { ScanHttpError } from "./context";
import type { HttpClient, HttpRequest, ScanMode } from "./context";
import { ALLOW_ALL, DISALLOW_ALL, isAllowed, parseRobots } from "./robots";
import type { RobotsPolicy } from "./robots";

/** The name robots.txt files can address us by. */
export const ROBOTS_AGENT = "SecScan";
export const USER_AGENT = `${ROBOTS_AGENT}/0.1 (automated website security scanner)`;

const DEFAULT_REQUESTS_PER_MINUTE = 30;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_ROBOTS_BYTES = 512 * 1024;
const ROBOTS_TTL_MS = 10 * 60_000;
/** The web app wants a passive result in about 15 seconds. */
const DEADLINE_MS: Record<ScanMode, number> = { passive: 13_000, active: 5 * 60_000 };

// ---------------------------------------------------------------- addresses

function blockList(type: "ipv4" | "ipv6", subnets: [string, number][]): net.BlockList {
  const list = new net.BlockList();
  for (const [address, prefix] of subnets) list.addSubnet(address, prefix, type);
  return list;
}

const BLOCKED_V4 = blockList("ipv4", [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT, and Alibaba Cloud metadata
  ["127.0.0.0", 8], // loopback
  ["168.63.129.16", 32], // Azure's host service, on an otherwise public address
  ["169.254.0.0", 16], // link-local, and most clouds' metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF, and Oracle Cloud metadata
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved and broadcast
]);

/** Everything outside this range is loopback, private, link-local, multicast or unassigned. */
const GLOBAL_V6 = blockList("ipv6", [["2000::", 3]]);
const BLOCKED_V6 = blockList("ipv6", [
  ["2001::", 23], // IETF, including Teredo tunnels
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4, which embeds an IPv4 address
  ["3fff::", 20], // documentation
]);

/** False for any address that isn't an ordinary public internet host. */
export function isPublicAddress(address: string): boolean {
  if (net.isIPv4(address)) return !BLOCKED_V4.check(address, "ipv4");
  if (!net.isIPv6(address) || address.includes("%")) return false;
  // The URL parser gives one canonical spelling, so "::ffff:127.0.0.1" and its hex forms look alike.
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
  if (mapped) {
    const [high, low] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)];
    return isPublicAddress([high >> 8, high & 255, low >> 8, low & 255].join("."));
  }
  return GLOBAL_V6.check(canonical, "ipv6") && !BLOCKED_V6.check(canonical, "ipv6");
}

// --------------------------------------------------------------- rate limit

/** At most `limit` requests per domain in any window. Bursts up to the limit are fine. */
export class DomainLimiter {
  private readonly taken = new Map<string, number[]>();

  constructor(
    private readonly limit: () => number = limitFromEnv,
    private readonly windowMs = 60_000,
  ) {}

  /** Takes a slot and returns 0, or returns the milliseconds until one frees up. */
  tryTake(domain: string): number {
    const now = performance.now();
    const limit = this.limit();
    const recent = (this.taken.get(domain) ?? []).filter((at) => at > now - this.windowMs);
    if (recent.length >= limit) {
      this.taken.set(domain, recent);
      return Math.max(1, Math.ceil(recent[recent.length - limit] + this.windowMs - now));
    }
    recent.push(now);
    this.taken.set(domain, recent);
    if (this.taken.size > 1_000) this.sweep(now);
    return 0;
  }

  private sweep(now: number) {
    for (const [domain, times] of this.taken) {
      if (times[times.length - 1] <= now - this.windowMs) this.taken.delete(domain);
    }
  }
}

export function limitFromEnv(): number {
  const value = Number(process.env.SCANNER_MAX_REQUESTS_PER_DOMAIN_PER_MIN);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_REQUESTS_PER_MINUTE;
}

/** The host a budget belongs to. "www." shares its parent's, other subdomains have their own. */
export function budgetDomain(url: URL): string {
  return url.hostname.replace(/\.$/, "").replace(/^www\./, "");
}

export type RobotsCache = Map<string, { policy: RobotsPolicy; expires: number }>;

/**
 * Shared by every scan in the process. Kept on globalThis because Next.js can
 * load this module more than once, and each copy would get its own budget.
 */
const SHARED = Symbol.for("secscan.http.shared");
function sharedState(): { limiter: DomainLimiter; robots: RobotsCache } {
  const store = globalThis as { [SHARED]?: { limiter: DomainLimiter; robots: RobotsCache } };
  return (store[SHARED] ??= { limiter: new DomainLimiter(), robots: new Map() });
}

// ------------------------------------------------------------------- client

export type Resolver = (hostname: string) => Promise<{ address: string; family: number }[]>;

export interface HttpClientOptions {
  mode?: ScanMode;
  /** Longest one request may take, body included. */
  timeoutMs?: number;
  /** Longest the client may be used for, counted from its creation. */
  deadlineMs?: number;
  maxBodyBytes?: number;
  limiter?: DomainLimiter;
  robots?: RobotsCache;
  /** Tests only: stands in for DNS. Its answers are checked like real ones. */
  resolve?: Resolver;
  /** Tests only: exact addresses exempt from the public-address rule. */
  allowAddresses?: readonly string[];
}

interface RawResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
  elapsedMs: number;
  /** Where a redirect points, if this is one. */
  redirect?: URL;
}

interface RawRequest {
  method: string;
  headers: Record<string, string>;
  body?: string;
}

/** Create one per scan: its deadline starts now. */
export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const mode = options.mode ?? "passive";
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES;
  const deadline = performance.now() + (options.deadlineMs ?? DEADLINE_MS[mode]);
  const limiter = options.limiter ?? sharedState().limiter;
  const robotsCache = options.robots ?? sharedState().robots;
  const resolve = options.resolve ?? ((hostname) => dns.lookup(hostname, { all: true }));
  const isAllowedAddress = (address: string) =>
    options.allowAddresses?.includes(address) || isPublicAddress(address);
  const robotsInFlight = new Map<string, Promise<RobotsPolicy>>();

  async function takeBudget(url: URL) {
    for (;;) {
      const waitMs = limiter.tryTake(budgetDomain(url));
      if (waitMs === 0) return;
      if (mode === "passive" || performance.now() + waitMs >= deadline) {
        throw new ScanHttpError(
          "budget_exhausted",
          `Reached the request limit for ${url.hostname}. Try again in ${Math.ceil(waitMs / 1000)}s.`,
        );
      }
      await new Promise((wake) => setTimeout(wake, waitMs));
    }
  }

  /** One request, no redirects followed. Every byte this module sends goes through here. */
  async function send(url: URL, request: RawRequest, maxBytes: number): Promise<RawResponse> {
    checkUrl(url, isAllowedAddress);
    await takeBudget(url);
    const limitMs = Math.min(timeoutMs, deadline - performance.now());
    if (limitMs <= 0) throw new ScanHttpError("timeout", "The scan ran out of time.");
    return exchange(url, request, { limitMs, maxBytes, resolve, isAllowedAddress });
  }

  async function fetchRobots(origin: string): Promise<RobotsPolicy> {
    let url = new URL("/robots.txt", origin);
    for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
      const response = await send(url, { method: "GET", headers: {} }, MAX_ROBOTS_BYTES);
      if (response.redirect) {
        url = response.redirect;
        continue;
      }
      // 429 is the server asking us to back off, not a missing file.
      if (response.status >= 500 || response.status === 429) return DISALLOW_ALL;
      const found = response.status >= 200 && response.status < 300;
      const policy = found ? parseRobots(response.body, ROBOTS_AGENT) : ALLOW_ALL;
      const origins = [origin];
      // http -> https and apex -> www usually land on the next origin's own robots.txt: save a request.
      if (url.pathname === "/robots.txt" && !url.search) origins.push(url.origin);
      for (const each of origins) remember(robotsCache, each, policy);
      return policy;
    }
    return ALLOW_ALL; // RFC 9309: endless redirects count as a missing file.
  }

  function robotsFor(origin: string): Promise<RobotsPolicy> {
    const cached = robotsCache.get(origin);
    if (cached && cached.expires > Date.now()) return Promise.resolve(cached.policy);
    let pending = robotsInFlight.get(origin);
    if (!pending) {
      pending = fetchRobots(origin).catch((error) => {
        // A spent budget refills; any other failure stands for the rest of the scan.
        if (error.code === "budget_exhausted") robotsInFlight.delete(origin);
        throw error;
      });
      robotsInFlight.set(origin, pending);
    }
    return pending;
  }

  return async (rawUrl, request = {}) => {
    let url = parseUrl(rawUrl);
    let current = prepare(request);
    for (let hops = 0; ; hops++) {
      checkUrl(url, isAllowedAddress);
      if (!isAllowed(await robotsFor(url.origin), url)) {
        throw new ScanHttpError("robots_disallowed", `${url.hostname}'s robots.txt doesn't allow this request.`);
      }
      const { redirect, ...response } = await send(url, current, maxBodyBytes);
      if (!redirect || request.followRedirects === false) return { url: url.href, ...response };
      if (hops === MAX_REDIRECTS) {
        throw new ScanHttpError("network", `${url.hostname} redirected too many times.`);
      }
      current = redirected(current, response.status, url, redirect);
      url = redirect;
    }
  };
}

function remember(cache: RobotsCache, origin: string, policy: RobotsPolicy) {
  if (cache.size >= 1_000) cache.clear();
  cache.set(origin, { policy, expires: Date.now() + ROBOTS_TTL_MS });
}

function parseUrl(value: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    throw new ScanHttpError("network", "That isn't a valid web address.");
  }
  // We never log in anywhere, and a fragment is never sent.
  if (url.username) url.username = "";
  if (url.password) url.password = "";
  url.hash = "";
  return url;
}

function checkUrl(url: URL, isAllowedAddress: (address: string) => boolean) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ScanHttpError("blocked_address", "Only http and https addresses can be scanned.");
  }
  // Node skips the DNS lookup, and so our check there, when the host is already an address.
  const host = bareHost(url);
  if (net.isIP(host) && !isAllowedAddress(host)) throw blockedAddress(url);
}

function bareHost(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "");
}

function blockedAddress(url: URL): ScanHttpError {
  return new ScanHttpError("blocked_address", `${url.hostname} isn't on the public internet.`);
}

/** Headers a check may not set: they belong to the client. */
const CLIENT_HEADERS = new Set([
  "accept-encoding",
  "connection",
  "content-length",
  "host",
  "transfer-encoding",
  "user-agent",
]);

function prepare(request: HttpRequest): RawRequest {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    if (!CLIENT_HEADERS.has(name.toLowerCase())) headers[name.toLowerCase()] = value;
  }
  return { method: request.method ?? "GET", headers, body: request.body };
}

/** The request to send after a redirect, following what browsers do. */
function redirected(request: RawRequest, status: number, from: URL, to: URL): RawRequest {
  let { method, headers, body } = request;
  if (method === "POST" && status <= 303) {
    method = "GET";
    body = undefined;
    const { "content-type": _dropped, ...rest } = headers;
    headers = rest;
  }
  if (from.origin !== to.origin) {
    if (method === "POST") {
      throw new ScanHttpError("network", `${from.hostname} redirected a POST to another site.`);
    }
    // Custom headers can carry a key (Supabase's apikey), meant for the first site only.
    headers = headers.accept ? { accept: headers.accept } : {};
  }
  return { method, headers, body };
}

interface ExchangeOptions {
  limitMs: number;
  maxBytes: number;
  resolve: Resolver;
  isAllowedAddress: (address: string) => boolean;
}

function exchange(url: URL, request: RawRequest, options: ExchangeOptions): Promise<RawResponse> {
  return new Promise((resolvePromise, rejectPromise) => {
    const started = performance.now();
    let clientRequest: http.ClientRequest | undefined;

    const cleanUp = () => {
      clearTimeout(timer);
      clientRequest?.destroy();
    };
    const succeed = (response: Omit<RawResponse, "elapsedMs">) => {
      resolvePromise({ ...response, elapsedMs: Math.round(performance.now() - started) });
      cleanUp();
    };
    // Also runs for errors that destroy() causes after we've settled; those are no-ops.
    const fail = (error: unknown) => {
      rejectPromise(toScanError(error, url));
      cleanUp();
    };
    const timer = setTimeout(
      () => fail(new ScanHttpError("timeout", `${url.hostname} took too long to answer.`)),
      options.limitMs,
    );

    // Node connects to the addresses this returns, without a second lookup,
    // so a name can't pass the check and then resolve somewhere else.
    const lookup: net.LookupFunction = (hostname, lookupOptions, callback) => {
      options.resolve(hostname).then(
        (found) => {
          const allowed = found.filter(({ address }) => options.isAllowedAddress(address));
          if (allowed.length === 0) callback(blockedAddress(url), "", 0);
          else if (lookupOptions.all) callback(null, allowed);
          else callback(null, allowed[0].address, allowed[0].family);
        },
        (error) => callback(error, "", 0),
      );
    };

    try {
      clientRequest = (url.protocol === "https:" ? https : http).request({
        protocol: url.protocol,
        host: bareHost(url),
        port: url.port || undefined,
        path: url.pathname + url.search,
        method: request.method,
        headers: {
          accept: "*/*",
          ...request.headers,
          "user-agent": USER_AGENT,
          "accept-encoding": "gzip, br",
        },
        agent: false,
        lookup,
        maxHeaderSize: 64 * 1024,
      });
    } catch (error) {
      fail(error);
      return;
    }

    clientRequest.on("error", fail);
    clientRequest.on("socket", (socket) => {
      // Second line of defence: look at who we reached before anything is sent.
      socket.once("connect", () => {
        if (!socket.remoteAddress || !options.isAllowedAddress(socket.remoteAddress)) {
          fail(blockedAddress(url));
        }
      });
    });
    clientRequest.on("response", (response) => {
      response.on("error", fail);
      const status = response.statusCode ?? 0;
      const headers = flattenHeaders(response.headers);

      if ([301, 302, 303, 307, 308].includes(status) && headers.location) {
        try {
          const redirect = parseUrl(headers.location, url);
          succeed({ status, headers, body: "", truncated: false, redirect });
        } catch (error) {
          fail(error);
        }
        return;
      }

      const hasBody = request.method !== "HEAD" && status !== 204 && status !== 304;
      const stream = hasBody ? decompress(response, headers["content-encoding"]) : response;
      if (!stream) {
        fail(new ScanHttpError("network", `${url.hostname} used an unsupported compression.`));
        return;
      }
      if (stream !== response) stream.on("error", fail);

      // The cap counts decompressed bytes, so a small compressed bomb can't get past it.
      const chunks: Buffer[] = [];
      let size = 0;
      const finish = (truncated: boolean) =>
        succeed({ status, headers, truncated, body: decode(Buffer.concat(chunks), headers["content-type"]) });
      let done = false;
      stream.on("data", (chunk: Buffer) => {
        if (done) return;
        const room = options.maxBytes - size;
        chunks.push(chunk.subarray(0, room));
        size += chunk.length;
        if (chunk.length > room) {
          done = true;
          finish(true);
        }
      });
      stream.on("end", () => {
        if (!done) finish(false);
      });
    });
    clientRequest.end(request.body);
  });
}

function flattenHeaders(headers: http.IncomingHttpHeaders): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined) flat[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return flat;
}

function decompress(response: http.IncomingMessage, encoding = "identity"): Readable | undefined {
  switch (encoding.trim().toLowerCase()) {
    case "":
    case "identity":
      return response;
    case "gzip":
    case "x-gzip":
      return response.pipe(createGunzip());
    case "deflate":
      return response.pipe(createInflate());
    case "br":
      return response.pipe(createBrotliDecompress());
    default:
      return undefined;
  }
}

function decode(body: Buffer, contentType = ""): string {
  const charset = /charset\s*=\s*"?([^\s;"]+)/i.exec(contentType)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

/** Keeps only the error's code: Node's messages can quote what was sent. */
function toScanError(error: unknown, url: URL): ScanHttpError {
  if (error instanceof ScanHttpError) return error;
  const code = (error as { code?: unknown } | undefined)?.code;
  return new ScanHttpError(
    "network",
    `Couldn't get an answer from ${url.hostname} (${typeof code === "string" ? code : "connection failed"}).`,
  );
}
