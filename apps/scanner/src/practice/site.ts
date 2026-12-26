import { createHash, generateKeyPairSync } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A made-up bakery site for trying the scanner on. The leaky version has a hole
 * for every check that works over http; the fixed version is the same site done
 * right, so anything reported on it is a false alarm.
 *
 * Every key, person and order here is invented. The keys are built when the
 * site starts, so none is ever written in the repository.
 */

export type Version = "leaky" | "fixed";

/** Not a real project: practice runs send its address to `startDatabase` instead. */
export const DATABASE_HOST = "practiceproject00000.supabase.co";
const PROJECT = DATABASE_HOST.split(".")[0];

/** What the leaky version's database lets anyone count. */
const OPEN_TABLES: Record<string, number> = { users: 128, orders: 342 };

export interface PracticeServer {
  port: number;
  /** "GET /path" for every request received, in order. */
  requests: string[];
  close(): void;
}

export interface PracticeSite extends PracticeServer {
  /** Adds a tag to the home page's head, as an owner would to prove the site is theirs. */
  addToHead(html: string): void;
}

export async function startSite(version: Version, port = 0): Promise<PracticeSite> {
  const script = version === "leaky" ? leakyScript() : fixedScript();
  let head = "";
  let logins = 0;

  const server = await listen(port, (request, response) => {
    const path = (request.url ?? "/").split("?")[0];
    const send = (status: number, type: string, body: string) => {
      response.writeHead(status, { "content-type": `${type}; charset=utf-8` });
      response.end(body);
    };
    const json = (status: number, value: unknown) => send(status, "application/json", JSON.stringify(value));

    // Hole: a page's scripts can read the leaky version's login cookie.
    const cookie = "Path=/; SameSite=Lax";
    response.setHeader("set-cookie", [
      `bakery_session=${made("session", 24)}; ${cookie}${version === "leaky" ? "" : "; HttpOnly"}`,
      `theme=light; ${version === "leaky" ? "Path=/" : cookie}`,
      // Fine in both: the page's own script has to read this one.
      `csrftoken=${made("csrf", 24)}; ${cookie}`,
    ]);

    if (version === "fixed") {
      response.setHeader("content-security-policy", "frame-ancestors 'none'");
    } else if (request.headers.origin) {
      // Hole: any other site is trusted, along with the visitor's cookies.
      response.setHeader("access-control-allow-origin", request.headers.origin);
      response.setHeader("access-control-allow-credentials", "true");
    }

    if (path === "/app.js") return send(200, "text/javascript", script);
    if (path === "/api/health") return json(200, { status: "ok" });
    if (path === "/api/customers") {
      return version === "leaky" ? json(200, CUSTOMERS) : json(401, { error: "Sign in first" });
    }
    if (path === "/api/auth/login" && request.method === "POST") {
      logins++;
      if (version === "fixed" && logins > 3) {
        response.setHeader("retry-after", "60");
        return json(429, { error: "Too many attempts. Try again in a minute." });
      }
      return json(400, { error: "Email and password are required" });
    }
    if (version === "leaky") {
      if (path === "/.git/HEAD") return send(200, "text/plain", "ref: refs/heads/main\n");
      if (path === "/.env") return send(200, "text/plain", `DATABASE_URL=postgres://bakery:${made("db", 20)}@db.internal/bakery\n`);
      if (!(path in PAGES)) return send(404, "text/plain", "Not found");
    }
    // The fixed version answers every address with a page, as many real apps do.
    return send(200, "text/html", page(PAGES[path] ?? PAGES["/"], path === "/" ? head : "", version));
  });

  return { ...server, addToHead: (html) => void (head += html) };
}

/** Stands in for the site's hosted database. */
export function startDatabase(version: Version): Promise<PracticeServer> {
  return listen(0, (request, response) => {
    const table = /^\/rest\/v1\/(\w+)/.exec(request.url ?? "")?.[1] ?? "";
    const rows = version === "leaky" ? (OPEN_TABLES[table] ?? 0) : 0;
    if (!request.headers.apikey) response.writeHead(401);
    else response.writeHead(rows > 0 ? 206 : 200, { "content-range": rows > 0 ? `0-0/${rows}` : "*/0" });
    response.end();
  });
}

function listen(port: number, handler: http.RequestListener): Promise<PracticeServer> {
  const requests: string[] = [];
  const server = http.createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    handler(request, response);
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    // This computer only: the leaky version should never be reachable by others.
    server.listen(port, "127.0.0.1", () =>
      resolve({
        port: (server.address() as AddressInfo).port,
        requests,
        close() {
          server.closeAllConnections();
          server.close();
        },
      }),
    );
  });
}

// --- Pages --------------------------------------------------------------------

const PAGES: Record<string, string> = {
  "/": "<h1>Fresh bread, ordered online</h1><p>Baked this morning. Ready when you are.</p>",
  "/pricing": "<h1>Prices</h1><ul><li>Sourdough, $7</li><li>Six croissants, $15</li></ul>",
  "/login": '<h1>Sign in</h1><form action="/api/auth/login" method="post"><input name="email" placeholder="Email"> <input name="password" type="password" placeholder="Password"> <button>Sign in</button></form>',
  "/checkout": "<h1>Checkout</h1><p>Your basket is empty.</p>",
};

function page(content: string, head: string, version: Version): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Practice Bakery</title>
${head}
<style>
body { font: 17px/1.6 system-ui, sans-serif; max-width: 40rem; margin: 0 auto; padding: 1rem 1.25rem; color: #2b2118; background: #fffaf3; }
nav a { margin-right: 1rem; color: #8a3b12; }
.note { padding: .6rem .9rem; border-radius: .5rem; background: ${version === "leaky" ? "#fde2dc" : "#dff1e1"}; }
</style>
</head>
<body>
<p class="note">Practice site, ${version} version. Everything on it is made up.</p>
<nav><a href="/">Home</a><a href="/pricing">Prices</a><a href="/checkout">Checkout</a><a href="/login">Sign in</a></nav>
${content}
<script src="/app.js"></script>
</body>
</html>`;
}

const CUSTOMERS = [
  { id: 1, name: "Pat Example", email: "pat@example.com", phone: "555-0100" },
  { id: 2, name: "Sam Example", email: "sam@example.com", phone: "555-0101" },
];

// --- Scripts ------------------------------------------------------------------

/** What both versions may show: these values are meant to be public. */
function sharedScript(): string {
  return `
const databaseUrl = "https://${DATABASE_HOST}";
const databaseKey = "${databaseToken("anon")}";
const stripePublishableKey = "pk_live_${made("publishable", 24)}";
async function checkHealth() { return fetch("/api/health"); }
async function loadCustomers() { return (await fetch("/api/customers")).json(); }
async function signIn(form) { return fetch("/api/auth/login", { method: "POST", body: JSON.stringify(form) }); }
`;
}

function fixedScript(): string {
  return `${sharedScript()}
function afterSignIn() {
  const next = new URLSearchParams(window.location.search).get("next");
  const page = new URL(next || "/", window.location.origin);
  if (page.origin === window.location.origin) window.location.href = page.href;
}
`;
}

function leakyScript(): string {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  return `${sharedScript()}
const stripe = "sk_live_${made("stripe live", 24)}";
const stripeTest = "sk_test_${made("stripe test", 24)}";
const openai = "sk-proj-${made("openai", 64)}";
const anthropic = "sk-ant-api03-${made("anthropic", 80)}";
const databaseAdmin = "${databaseToken("service_role")}";
const aws = "AKIA${made("aws", 16, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")}";
const github = "ghp_${made("github", 36)}";
const slack = "xoxb-${made("slack team", 12, "123456789")}-${made("slack bot", 12, "123456789")}-${made("slack", 24)}";
const internalApiSecret = "${made("generic", 40)}";
const serviceAccount = ${JSON.stringify({ private_key: pem })};
function afterSignIn() {
  const next = new URLSearchParams(window.location.search).get("next");
  window.location.href = next;
}
`;
}

/** Random-looking text that is the same every run, so a practice run can't fail by chance. */
function made(
  name: string,
  length: number,
  alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
): string {
  let text = "";
  for (let block = 0; text.length < length; block++) {
    for (const byte of createHash("sha256").update(`practice ${name} ${block}`).digest()) {
      text += alphabet[byte % alphabet.length];
    }
  }
  return text.slice(0, length);
}

function databaseToken(role: "anon" | "service_role"): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = { iss: "supabase", ref: PROJECT, role, iat: 1_700_000_000, exp: 2_000_000_000 };
  return `${part({ alg: "HS256", typ: "JWT" })}.${part(claims)}.${made(`signature ${role}`, 43)}`;
}
