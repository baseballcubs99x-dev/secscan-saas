import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIPv6 } from "node:net";

const MAX_EXTRA_PAGES = 3;
const MAX_REDIRECTS = 5;
const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 10_000;

const CONTACT_PATH = /contact|about|support|team|imprint|impressum/i;
// The lookbehind keeps this linear: a long run of letters is only tried once.
const EMAIL = /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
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
 *
 * Returns nothing if any of those pages asks not to get marketing email. That's
 * why it reads all of them even when the home page already has an address: the
 * notice is often on the contact page.
 */
export async function findContact(siteUrl: string, options: ContactOptions = {}): Promise<string | undefined> {
  const home = await fetchPage(siteUrl, options);
  if (!home || hasNoMarketingNotice(home.html)) return undefined;
  let found = pickEmail(home.html, home.url.hostname);

  for (const url of contactLinks(home.html, home.url)) {
    const page = await fetchPage(url, options);
    if (!page) continue;
    if (hasNoMarketingNotice(page.html)) return undefined;
    found ??= pickEmail(page.html, home.url.hostname);
  }
  return found;
}

// Building blocks for the notice patterns. They run on lowercase text with single
// spaces, one sentence at a time. Every gap has a maximum length and the repeats
// are capped, so a hostile page can't make them slow.
const MAIL = "e[- ]?mails?";
const KIND = "(?:marketing|promotional|advertising|commercial|sales|cold|bulk|mass|seo)";
const NOUN = `(?:${MAIL}|mail|mailings?|messages?|pitches|outreach|offers?|inquir(?:y|ies)|enquir(?:y|ies)|correspondence|communications?|newsletters?|proposals?|materials?|requests?|services)`;
/** Unwanted email by any name except plain "spam", which is mostly used in promises. */
const UNWANTED =
  // "No unsolicited resumes" is about job applications, not marketing.
  "\\b(?:unsolicited\\b(?! (?:(?:agency|job) )?(?:r[eé]sum|cvs?\\b|applications?|submissions?|manuscripts?|ideas?))" +
  `|solicitations?\\b|soliciting\\b` +
  `|${KIND}(?:(?:, |,? (?:and|or|nor|&) | ?/ ?| )(?:${KIND}|spam|calls?|business)){0,4}(?:,? (?:and|or|nor|&) | ?/ ?|[ -])${NOUN}\\b)`;
const PURPOSE = "(?:unsolicited|marketing|promotion|advertis|commercial|sales|sell|solicit|spam|bulk|seo\\b|cold\\b|mailing list)";
const ADDRESS = `(?:\\baddress(?:es)?\\b|\\b${MAIL}\\b|\\bmailbox|\\bcontact (?:details|data|info)|@)`;
const COLLECT = "(?:collect|harvest|scrap|gather|extract)";
const NOT = "(?:do not|don't|dont|does not|doesn't|did not|will not|won't|cannot|can't|are not|aren't|am not|not|never|no longer)";

const NOTICES = [
  // "No unsolicited email", but not "no more unsolicited email" (a spam filter's
  // pitch) or "no marketing emails, unsubscribe anytime" (a newsletter's promise).
  `(?<!\\b(?:sends?|sending|receive|get|say) )\\bno (?!(?:more|longer|to|need|one|matter|code)\\b)(?:[\\w'-]+,? ){0,4}?${UNWANTED}(?!.{0,40}\\bunsubscribe)`,
  "\\bplease,? no (?:spam|junk)\\b|\\bno (?:spam|junk)(?: mail)?,? please\\b",
  // "We do not accept sales pitches"
  `(?:\\b(?:we|i)\\b(?:(?! you\\b).){0,25}?\\b${NOT}|\\bdoesn't|(?<!\\bdo )\\bnot) (?:[a-z]+ly )?(?:accept|want|wish|welcom|respond|reply|answer|read|entertain|consider|consent|agree|allow|permit|authori[sz]|tak(?:e|ing)|appreciate|tolerate|like|engage|interested|open to|looking for|for).{0,60}?(?:${UNWANTED}|\\b(?:sales|cold) pitch\\b)`,
  `\\b(?:we|i) (?:[a-z]+ly )?(?:refuse|decline|ignore)\\b.{0,40}?${UNWANTED}`,
  // "Unsolicited email will be deleted"
  `${UNWANTED}.{0,60}?\\b(?:unwelcome|unwanted|prohibited|forbidden|banned|rejected|refused|not (?:be )?(?:[a-z]+ly )?(?:accepted|welcome|wanted|allowed|permitted|authori[sz]ed|tolerated|appreciated|considered|answered|read|responded|replied)|will be (?:[a-z]+ly )?(?:ignored|deleted|discarded|reported|blocked|marked|treated))\\b`,
  // "We object to the use of our contact details for sending unsolicited advertising"
  `\\b(?:objects? to|prohibits?|forbids?)\\b.{0,150}?(?:${UNWANTED}|\\b${COLLECT}.{0,60}?${ADDRESS})`,
  `\\b(?:do not|don't|dont|never) (?:add|put|subscribe|sign|include) (?:us|me|this|these|our|my)\\b.{0,60}?\\b(?:lists?|newsletters?|database)\\b`,
  `\\b(?:sales ?(?:people|persons?|reps?)|marketers|telemarketers|spammers|agencies|vendors)\\b.{0,30}?(?<!\\bwe )\\b(?:do not|don't|need not) (?:apply|contact|call|write|reach out|${MAIL})\\b(?! you\\b)`,
  // The wording in the CAN-SPAM Act itself, whoever's addresses it is about.
  `\\b(?:not|never|won't)\\b.{0,20}?\\bgive,? sell,? (?:and|or) otherwise transfer\\b`,
].map((source) => new RegExp(source));

/** About addresses, so these only count when it isn't the visitor's own address. */
const ADDRESS_NOTICES = [
  // "Addresses on this site may not be used for marketing"
  `${ADDRESS}.{0,80}?\\b(?:not|never|cannot)\\b.{0,30}?\\b(?:us(?:e|ed|ing)\\b|add|sent|send|${COLLECT}|for\\b).{0,60}?\\b${PURPOSE}`,
  `${ADDRESS}.{0,80}?\\b(?:(?:may|must|should) not|cannot|not to) be ${COLLECT}`,
  `\\b(?:use|using|${COLLECT}(?:ion|p?ing))\\b.{0,80}?${ADDRESS}.{0,100}?\\b(?:prohibited|forbidden|not (?:permitted|allowed|authori[sz]ed))\\b`,
  `\\bno (?:[\\w'-]+ ){0,2}${COLLECT}p?ing\\b.{0,40}?${ADDRESS}`,
  // "We will not sell or share addresses"
  `\\b(?:not|never|won't|don't)\\b.{0,20}?\\b(?:give|sell|share|rent|transfer|disclose|trade)\\b.{0,60}?\\baddresses\\b`,
].map((source) => new RegExp(source));
const VISITORS_ADDRESS =
  /\byour (?:e[- ]?mail|address|contact|personal|information|data|details)|\byou (?:provide|enter|give|submit|share|leave)\b|mail you\b/;

/** "Do not send us marketing email". From "we", the same words are a promise. */
const REQUEST = new RegExp(
  "\\b(?:do not|don't|dont|never|not to|(?:must|may|should) not|refrain from)(?:, .{1,40}?,| (?:ever|please|kindly|try to|attempt to))? " +
    `(?:(?:send|submit|forward|contact|call|write|message|approach|reach|us(?:e|ing)\\b|${MAIL})(?:ing)?(?! you\\b).{0,60}?` +
    `(?:${UNWANTED}|\\b(?:spam|junk|advertis|promotions|pitch)|\\b(?:for|with|about|to|regarding) (?:[\\w'-]+,? ){0,4}?${PURPOSE})` +
    `|${COLLECT}.{0,60}?${ADDRESS}|solicit(?:ing)?\\b|(?:spam|pitch|(?:cold|mass)[- ](?:call|message|pitch|${MAIL})) (?:us|me|this|here)\\b)` +
    "|\\b(?:do not|don't|dont) spam\\b(?! your\\b)",
  "g",
);
const PROMISE_BEFORE =
  /\b(?:we|i)(?:'ll|'d)?(?: [a-z]+ly)? $|\b(?:will|would|promise to) $|\b(?:we|i)\b(?!.*\b(?:ask|request|please|you)\b).* and $/;

/**
 * Whether a page asks not to be sent marketing email, or not to have its
 * addresses collected. A best-effort check of common English phrasings. When
 * the wording is unclear it says yes: skipping a site costs us one launch.
 */
function hasNoMarketingNotice(html: string): boolean {
  return visibleText(html)
    .split(/[.!?]+ /)
    .some(
      (sentence) =>
        NOTICES.some((notice) => notice.test(sentence)) ||
        (!VISITORS_ADDRESS.test(sentence) && ADDRESS_NOTICES.some((notice) => notice.test(sentence))) ||
        [...sentence.matchAll(REQUEST)].some(
          ({ index }) => !PROMISE_BEFORE.test(sentence.slice(Math.max(0, index - 80), index)),
        ),
    );
}

const ENTITIES: Record<string, string> = { amp: "&", apos: "'", rsquo: "'", lsquo: "'", commat: "@", ndash: "-", mdash: "-", shy: "" };

/** Lowercase text without tags, scripts, styles and comments, for the patterns above. */
function visibleText(html: string): string {
  return (
    html
      // Anything left open runs to the end of the page, as in a browser. That also
      // means no part of the page is scanned twice.
      .replace(
        /<!--(?:-?>|[^]*?(?:--!?>|$))|<(script|style|template)\b[^]*?(?:<\/\1\b[^>]*(?:>|$)|$)|<(\/?[a-z][a-z0-9]*)(?:[^>=]|=\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$))?)*(?:>|$)/gi,
        (match, _hidden, tag?: string) => {
          if (match.startsWith("<!--") || tag?.toLowerCase() === "wbr") return "";
          // These end a sentence even without a full stop.
          return tag && /^\/(?:h[1-6]|p|title|button|nav)$/i.test(tag) ? " . " : " ";
        },
      )
      .replace(/&(?:#(\d{1,7}|x[0-9a-f]{1,6})|([a-z]{2,10}));/gi, (_match, code?: string, name?: string) => {
        if (!code) return ENTITIES[name!.toLowerCase()] ?? " ";
        const point = Number(code.replace(/^x/i, "0x"));
        return point <= 0x10ffff ? String.fromCodePoint(point) : " ";
      })
      .toLowerCase()
      .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, "")
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .replace(/[\u2010-\u2015]/g, "-")
      .replace(/[^\p{L}\p{N}'@.,:;!?&/-]+/gu, " ")
      // "Please do not send:" carries on in the next paragraph.
      .replaceAll(": . ", ": ")
  );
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
  for (const [, href] of html.matchAll(/<a\s[^<>]*?href\s*=\s*["']?([^"'\s>]+)/gi)) {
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
