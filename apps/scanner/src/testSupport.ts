import http from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import { DomainLimiter } from "./http";
import type { HttpClientOptions, Resolver } from "./http";

/** Shared helpers for the engine's tests. Nothing in the scanner itself imports this file. */

export interface TestServer {
  port: number;
  /** "GET /path" for every request received, in order. */
  requests: string[];
  headers: http.IncomingHttpHeaders[];
  count(path: string): number;
}

type Reply = string | { status?: number; headers?: http.OutgoingHttpHeaders; body?: string | Buffer };
export type Routes = Record<string, Reply | http.RequestListener>;

/** Serves `routes` on 127.0.0.1; anything else is a 404. Closes when the test ends. */
export async function serve(t: TestContext, routes: Routes): Promise<TestServer> {
  const requests: string[] = [];
  const headers: http.IncomingHttpHeaders[] = [];
  const server = http.createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    headers.push(request.headers);
    const route = routes[request.url ?? ""] ?? routes["*"] ?? { status: 404, body: "not found" };
    if (typeof route === "function") return route(request, response);
    const reply = typeof route === "string" ? { body: route } : route;
    response.writeHead(reply.status ?? 200, reply.headers);
    response.end(reply.body);
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return {
    port: (server.address() as AddressInfo).port,
    requests,
    headers,
    count: (path) => requests.filter((line) => line.endsWith(` ${path}`)).length,
  };
}

/** Every *.test name is this machine; any other name fails, so no test can reach a real site. */
export const localOnly: Resolver = async (hostname) => {
  if (hostname.endsWith(".test")) return [{ address: "127.0.0.1", family: 4 }];
  throw Object.assign(new Error("stub DNS"), { code: "ENOTFOUND" });
};

/** Client options that reach local servers, with a budget and robots cache of their own. */
export function local(limit = 100, windowMs = 60_000) {
  return {
    limiter: new DomainLimiter(() => limit, windowMs),
    robots: new Map(),
    resolve: localOnly,
    allowAddresses: ["127.0.0.1"],
  } satisfies HttpClientOptions;
}

export const html = (body: string) => ({ headers: { "content-type": "text/html" }, body });
export const js = (body: string) => ({ headers: { "content-type": "text/javascript" }, body });
export const redirectTo = (location: string, status = 302) => ({ status, headers: { location } });
