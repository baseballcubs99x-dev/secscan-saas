import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { HttpClient } from "@secscan/scanner/src/context";
import { createHttpClient, DomainLimiter } from "@secscan/scanner/src/http";
import { findContact } from "./contact";

const SITE = "https://app.example/";

/** Fake web: each URL is HTML, or a redirect when it starts with "->". */
function fakeWeb(pages: Record<string, string>) {
  const visited: string[] = [];
  const http: HttpClient = async (url) => {
    visited.push(url);
    const page = pages[url];
    if (page?.startsWith("->")) return http(page.slice(2));
    const headers = { "content-type": "text/html; charset=utf-8" };
    return { url, status: page === undefined ? 404 : 200, headers, body: page ?? "", truncated: false, elapsedMs: 1 };
  };
  return { visited, find: (url = SITE) => findContact(url, { http }) };
}

const fromHome = (html: string) => fakeWeb({ [SITE]: html }).find();

test("picks an address the site publishes as its own", async () => {
  const cases: [html: string, expected: string | undefined][] = [
    [`<a href="mailto:Hello@App.example?subject=Hi">Mail</a>`, "hello@app.example"],
    [`<a href='mailto:hi%40app.example'>Mail</a>`, "hi@app.example"],
    [`<p>Write to hi&#64;app.example.</p>`, "hi@app.example"],
    [`<a href="mailto:jo@gmail.com">Jo</a> team@app.example`, "team@app.example"],
    [`<a href="mailto:jo@gmail.com">Jo</a>`, "jo@gmail.com"],
    [`"Love it!" says jo@gmail.com`, undefined],
    [`<a href="mailto:dev@template-shop.example">Theme</a>`, undefined],
    [`<a href="mailto:noreply@app.example">x</a> privacy@app.example security@app.example`, undefined],
    [`<a href="mailto:%E0%A4%A">broken</a>`, undefined],
    [`<div id="root"></div>`, undefined],
  ];
  for (const [html, expected] of cases) assert.equal(await fromHome(html), expected, html);
});

test("follows at most three contact-like links on the same site", async () => {
  const home = `<a href="/pricing">P</a> <a href="https://other.example/contact">O</a> <a href="http://[bad">B</a>
    <a class="x" href="/about#us">A</a> <a href="/contact">C</a> <a href="/contact#form">C</a>
    <a href="/support">S</a> <a href="/team">T</a>`;
  const web = fakeWeb({ [SITE]: home, [`${SITE}support`]: "help@app.example" });
  assert.equal(await web.find(), "help@app.example");
  assert.deepEqual(web.visited, [SITE, `${SITE}about`, `${SITE}contact`, `${SITE}support`]);
});

test("uses the site it was redirected to", async () => {
  const web = fakeWeb({ [SITE]: "->https://www.new.example/", "https://www.new.example/": "hi@new.example" });
  assert.equal(await web.find(), "hi@new.example");
});

test("refuses private addresses, and names that resolve to them", async () => {
  for (const url of ["http://127.0.0.1/", "http://2130706433/", "http://[::1]/", "http://169.254.169.254/", "file:///etc/passwd"]) {
    assert.equal(await findContact(url), undefined, url);
  }
});

test("reads a real server through the scanner's client, within its limits", async () => {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url!);
    if (req.url === "/robots.txt") return void res.end("User-agent: *\nDisallow: /about-staff");
    res.setHeader("content-type", "text/html");
    if (req.url === "/moved") return void res.writeHead(302, { location: "/" }).end();
    if (req.url === "/") return void res.end('<a href="/about-staff">A</a> <a href="/contact">C</a>');
    res.end("hi@127.0.0.1.example <a href=mailto:maker@gmail.com>Mail</a>");
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/moved`;
  const http = () => createHttpClient({ allowAddresses: ["127.0.0.1"], limiter: new DomainLimiter(() => 10), robots: new Map() });
  try {
    assert.equal(await findContact(url, { http: http() }), "maker@gmail.com");
    assert.deepEqual(requests, ["/robots.txt", "/moved", "/", "/contact"]);

    // The same name can answer with a private address the second time it's looked up.
    let lookups = 0;
    const rebinding = createHttpClient({
      limiter: new DomainLimiter(() => 10),
      robots: new Map(),
      resolve: async () => [{ address: lookups++ === 0 ? "10.0.0.5" : "127.0.0.1", family: 4 }],
    });
    requests.length = 0;
    assert.equal(await findContact(url.replace("127.0.0.1", "rebind.example"), { http: rebinding }), undefined);
    assert.deepEqual(requests, []);
  } finally {
    server.close();
  }
});

test("treats failures and other file types as no contact", async () => {
  const down: HttpClient = async () => {
    throw new Error("down");
  };
  assert.equal(await findContact(SITE, { http: down }), undefined);
  const pdf: HttpClient = async (url) => ({
    url, status: 200, headers: { "content-type": "application/pdf" }, body: "hi@app.example", truncated: false, elapsedMs: 1,
  });
  assert.equal(await findContact(SITE, { http: pdf }), undefined);
});

const ADDRESS = `<a href="mailto:hi@app.example">Mail</a>`;

test("skips a site that asks not to get marketing email", async () => {
  const notices = [
    "No unsolicited email.",
    "No unsolicited sales or marketing e-mails, please",
    "No unsolicited agency emails",
    "No solicitation",
    "No soliciting!",
    "No recruiters, agencies or cold emails.",
    "No cold calls or emails",
    "Please, no spam.",
    "Please do not send marketing emails.",
    "Please don't send us sales emails",
    "Do not send spam to this address",
    "Do not, under any circumstances, send us promotional messages.",
    "Kindly refrain from sending commercial offers.",
    "We ask that you do not email us with sales pitches.",
    "We love feedback, but do not send marketing emails.",
    "We don't send spam, so please don't send us marketing emails.",
    "Please don't contact us to sell SEO services",
    "Please don't cold-email me.",
    "Please don't spam us",
    "Do not spam.",
    "No SEO pitches please",
    "This form is not for sales pitches.",
    "Don't add us to your mailing list.",
    "Vendors: please do not contact us.",
    "We do not accept sales pitches.",
    "We do not accept cold emails",
    "I never respond to cold outreach.",
    "We are not interested in receiving marketing emails.",
    "Acme does not accept unsolicited commercial email.",
    "Unsolicited emails will be deleted.",
    "Sales emails are not welcome here.",
    "Email addresses on this site may not be used for marketing.",
    "These addresses may not be collected for spam",
    "Do not use hi@app.example for advertising.",
    "This email address is not for sales or marketing",
    "Do not harvest email addresses from this page.",
    "Harvesting of email addresses is strictly prohibited.",
    "We object to the use of contact details published here for sending unsolicited advertising.",
    "Acme will not give, sell, or otherwise transfer addresses maintained by this website to any other party.",
    "We never sell or share email addresses.",
  ];
  for (const notice of notices) {
    assert.equal(await fromHome(`${ADDRESS}<p>${notice}</p>`), undefined, notice);
  }
});

test("reads a notice through tags, line breaks and entities", async () => {
  const notices = [
    "NO\n\t  UNSOLICITED\r\n  EMAIL",
    "Please do <strong>not</strong> send<br/>us <a title='a > b' href='/x'>marketing</a>\n<em>emails</em>",
    "Please don&rsquo;t send&nbsp;us sales&#32;e&#8209;mails",
    "Please don\u2019t send us &#x73;ales emails",
    "No unsoli&shy;cited <!-- x -->e<!-- -->mail",
    "<div>We do not accept</div><div>(cold) emails</div>",
    "<p>Please do not send:</p><ul><li>Marketing emails</li></ul>",
    "<h2>Who we are</h2><p>Do not send marketing emails</p>",
    "<script>if (a < b) {}</script>No solicitation<style>p{}</style>",
  ];
  for (const notice of notices) assert.equal(await fromHome(ADDRESS + notice), undefined, notice);
});

test("doesn't mistake ordinary text for a notice", async () => {
  const texts = [
    // Promises to the visitor
    "Join our newsletter. No spam, unsubscribe anytime.",
    "No spam. Ever.",
    "No marketing emails, unsubscribe anytime.",
    "We never spam.",
    "We don't spam.",
    "We hate spam as much as you do.",
    "We don't send marketing emails.",
    "We respect your inbox and never send spam.",
    "We will never send you unsolicited email.",
    "We send no unsolicited email.",
    "Acme will never send promotional messages.",
    "We'll never share your email address.",
    "Your email address will not be used for marketing.",
    "We do not collect email addresses.",
    "We'll only email you about your account, not for marketing.",
    "If you do not want to receive marketing emails, change your settings.",
    // Products about spam, email or sales
    "MailShield blocks spam and unsolicited email before you see it.",
    "No more unsolicited emails. Stop spam for good.",
    "Say no to unsolicited email.",
    "Don't let spam emails reach your team.",
    "Write cold emails that people answer. Send marketing emails in minutes.",
    // Everyday copy
    "No credit card. No sales calls. No sales pitch.",
    "Please do not hesitate to contact us for sales questions.",
    "Don't email us, use the chat. Contact sales for a quote.",
    "No unsolicited resumes. No unsolicited agency CVs.",
    // Not visible
    "<script>const rule = 'No unsolicited email';</script>",
    "<style>.x::after { content: 'No solicitation' }</style>",
    "<!-- No solicitation --><template>No solicitation</template>",
    `<div data-help="<p>No solicitation</p>">Hello</div>`,
  ];
  for (const text of texts) assert.equal(await fromHome(`${ADDRESS}<p>${text}</p>`), "hi@app.example", text);
});

test("skips the site when the wording is unclear", async () => {
  const texts = [
    "No marketing emails.", // could be a newsletter's promise
    "Don't send cold emails, send warm ones.", // could be a product's pitch
    "Users may not send unsolicited email.", // could be a rule for the product
    "Unsolicited emails will be blocked.", // could be a spam filter
  ];
  for (const text of texts) assert.equal(await fromHome(`${ADDRESS}<p>${text}</p>`), undefined, text);
});

test("looks for a notice on the contact pages even when the home page has an address", async () => {
  const home = `${ADDRESS} <a href="/about">A</a> <a href="/contact">C</a> <a href="/team">T</a> <a href="/support">S</a>`;
  const refused = fakeWeb({ [SITE]: home, [`${SITE}contact`]: "No solicitation" });
  assert.equal(await refused.find(), undefined);
  assert.deepEqual(refused.visited, [SITE, `${SITE}about`, `${SITE}contact`]);

  // Without one, the home page's address wins, and missing pages don't matter.
  const fine = fakeWeb({ [SITE]: home, [`${SITE}contact`]: "team@app.example" });
  assert.equal(await fine.find(), "hi@app.example");
  assert.deepEqual(fine.visited, [SITE, `${SITE}about`, `${SITE}contact`, `${SITE}team`]);

  // A notice on the home page settles it without more requests.
  const early = fakeWeb({ [SITE]: `${home} No solicitation` });
  assert.equal(await early.find(), undefined);
  assert.deepEqual(early.visited, [SITE]);
});

test("stays fast on hostile pages", async () => {
  const pieces = [
    "a", " ", "<", "<a ", "<a href ", "<a =", `<a x="`, "<!--", "<script>", "<script></script ", "&#", "&amp;", ". ",
    "a@", "a.", "@a.a", "href=mailto:", "no ", "no a, ", "we ", "we do not ", "we do not accept ", "not accept sales ",
    "sales ", "sales or ", "cold / ", "unsolicited ", "do not send ", "do not, ", "do not use for ", "we and do not send spam ",
    "address not ", "address not used ", "use address ", "object to collect ", "not give ", "vendors ", "please ",
  ];
  for (const piece of pieces) {
    for (const page of [piece.repeat(1_000_000 / piece.length), `<a ${piece.repeat(999_000 / piece.length)}`]) {
      const start = performance.now();
      await fromHome(page);
      const ms = performance.now() - start;
      // Quadratic patterns take minutes here, so there's room for slow machines.
      assert.ok(ms < 5_000, `${JSON.stringify(piece)} took ${Math.round(ms)} ms`);
    }
  }
});
