import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIPv6 } from "node:net";

const MAX_EXTRA_PAGES = 3;
const MAX_REDIRECTS = 5;
const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 10_000;

const CONTACT_PATH = /contact|about|support|team|imprint|impressum/i;
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
/** Mailboxes that aren't meant for this kind of email. */
const WRONG_MAILBOX =
  /^(no-?reply|do-?not-?reply|abuse|security|postmaster|mailer-daemon|unsubscribe|privacy|legal|dmca|jobs|careers)\b/;
/** A mailto: link to one of these is plausibly the founder's own address. */
const PERSONAL_PROVIDERS = new Set([
  "gmail.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "yahoo.com",
  "proton.me",
  "protonmail.com",
]);

export interface ContactOptions {
  fetch?: typeof fetch;
  lookup?: (host: string) => Promise<{ address: string }[]>;
}

/**
 * Finds a contact address the site itself publishes: the home page, then up to
 * three pages it links to that look like contact or about pages. Reads plain
 * HTML only, so it finds nothing on sites that render everything in JavaScript.
 */
export async function findContact(siteUrl: string, options: ContactOptions = {}): Promise<string | undefined> {
  const home = await fetchPage(siteUrl, options);
  if (!home) return undefined;
  const found = pickEmail(home.html, home.url.hostname);
  if (found) return found;

  for (const url of contactLinks(home.html, home.url)) {
    const page = await fetchPage(url, options);
    const email = page && pickEmail(page.html, home.url.hostname);
    if (email) return email;
  }
  return undefined;
}

function pickEmail(html: string, siteHost: string): string | undefined {
  const text = html.replace(/&#64;|&#x40;|&commat;/gi, "@");
  const usable = (email: string) => !WRONG_MAILBOX.test(email);
  const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1);
  const host = siteHost.replace(/^www\./, "");
  const isOwn = (email: string) => {
    const domain = domainOf(email);
    return host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`);
  };

  const mailtos = [...text.matchAll(/href\s*=\s*["']?mailto:([^"'?\s>]+)/gi)]
    .flatMap(([, address]) => safeDecode(address).match(EMAIL) ?? [])
    .map((email) => email.toLowerCase())
    .filter(usable);
  const mentions = (text.match(EMAIL) ?? []).map((email) => email.toLowerCase()).filter(usable);

  // Other addresses are likely someone else's: a customer, a vendor, a template author.
  return (
    mailtos.find(isOwn) ??
    mentions.find(isOwn) ??
    mailtos.find((email) => PERSONAL_PROVIDERS.has(domainOf(email)))
  );
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function contactLinks(html: string, base: URL): string[] {
  const links = new Set<string>();
  for (const [, href] of html.matchAll(/<a\s[^>]*?href\s*=\s*["']?([^"'\s>]+)/gi)) {
    if (!URL.canParse(href, base)) continue;
    const url = new URL(href, base);
    url.hash = "";
    if (url.origin === base.origin && url.href !== base.href && CONTACT_PATH.test(url.pathname)) {
      links.add(url.href);
    }
  }
  return [...links].slice(0, MAX_EXTRA_PAGES);
}

/** Fetches an HTML page, or returns undefined if there isn't a usable one. */
async function fetchPage(
  address: string,
  { fetch: fetchFn = fetch, lookup = (host) => dnsLookup(host, { all: true }) }: ContactOptions,
): Promise<{ url: URL; html: string } | undefined> {
  try {
    let url = new URL(address);
    for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
      if (!(await isPublic(url, lookup))) return undefined;
      const res = await fetchFn(url, {
        redirect: "manual", // so every hop goes through isPublic()
        headers: { Accept: "text/html" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel();
        url = new URL(location, url);
        continue;
      }
      if (!res.ok || !res.headers.get("content-type")?.includes("html")) {
        await res.body?.cancel();
        return undefined;
      }
      return { url, html: await readLimited(res) };
    }
    return undefined;
  } catch {
    return undefined; // Unreachable site: same as having no contact.
  }
}

async function readLimited(res: Response): Promise<string> {
  const decoder = new TextDecoder();
  let html = "";
  let bytes = 0;
  // Leaving the loop early cancels the rest of the download.
  for await (const chunk of res.body ?? []) {
    html += decoder.decode(chunk, { stream: true });
    bytes += chunk.byteLength;
    if (bytes >= MAX_BYTES) break;
  }
  return html;
}

// Two lists, because Node matches every IPv4 address against ::ffff:0:0/96.
const privateV4 = new BlockList();
const privateV6 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  privateV4.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 96],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  privateV6.addSubnet(network, prefix, "ipv6");
}

/** Launch links are untrusted: never let one reach our own machine or network. */
async function isPublic(url: URL, lookup: NonNullable<ContactOptions["lookup"]>): Promise<boolean> {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ""));
  return (
    addresses.length > 0 &&
    addresses.every(({ address }) =>
      isIPv6(address) ? !privateV6.check(address, "ipv6") : !privateV4.check(address, "ipv4"),
    )
  );
}
