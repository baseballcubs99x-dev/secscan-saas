import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bundle, FindingKind, RawFinding, ScanContext } from "../context";
import { checkSecrets, MAX_SECRETS } from "./secrets";
import { readSecretName } from "./secretsFilters";

// Every key here is made up at runtime from a seeded generator, so no
// key-shaped string is ever committed.
const LOWER = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";
const BASE62 = LOWER.toUpperCase() + LOWER + DIGITS;
const BASE32 = LOWER.toUpperCase() + "234567";
const HEX = "0123456789abcdef";

let seed = 20261223;
function random(length: number, alphabet = BASE62): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    out += alphabet[(seed >>> 8) % alphabet.length];
  }
  return out;
}
const key = (...parts: string[]) => parts.join("");
/** The generic rule skips a few percent of random values by design; this shape is never one. */
const generic = (length: number) =>
  Array.from({ length }, (_, i) => random(1, [LOWER, LOWER.toUpperCase(), DIGITS][i % 3])).join("");
const jwt = (claims: object) =>
  [{ alg: "HS256", typ: "JWT" }, claims]
    .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
    .concat(random(43))
    .join(".");
const uuid = () => [8, 4, 4, 4, 12].map((n) => random(n, HEX)).join("-");

const PAGE = "https://site.test/";
function scan(bundles: Array<string | Bundle>, pageBody = "<html></html>"): Promise<RawFinding[]> {
  const ctx: ScanContext = {
    target: new URL(PAGE),
    mode: "passive",
    http: async () => assert.fail("the secrets check must not use the network"),
    page: { url: PAGE, status: 200, headers: {}, body: pageBody, truncated: false, elapsedMs: 1 },
    bundles: bundles.map((b, i) => (typeof b === "string" ? { url: `${PAGE}app-${i}.js`, body: b } : b)),
  };
  return checkSecrets(ctx);
}

/** No run of the random part longer than the four characters we may show. */
function assertHidden(findings: RawFinding[], raw: string, body: string) {
  const output = JSON.stringify(findings);
  assert.ok(!output.includes(raw), "raw key in output");
  for (let i = 0; i + 5 <= body.length; i++) {
    assert.ok(!output.includes(body.slice(i, i + 5)), "part of the key in output");
  }
  for (const { subject, location } of findings) {
    assert.ok(!`${subject} ${location}`.includes(body.slice(0, 4)), "part of the key in subject or location");
  }
}

const prefixed: Array<[string, FindingKind, string, () => string]> = [
  ["OpenAI project", "openai_key", key("sk-", "proj-"), () => key(random(74), "T3Blbk", "FJ", random(74))],
  ["OpenAI service account", "openai_key", key("sk-", "svcacct-"), () => key(random(58), "T3Blbk", "FJ", random(58))],
  ["OpenAI admin", "openai_key", key("sk-", "admin-"), () => key(random(58), "T3Blbk", "FJ", random(58))],
  ["OpenAI older", "openai_key", "sk-", () => key(random(20), "T3Blbk", "FJ", random(20))],
  ["Anthropic", "anthropic_key", key("sk-", "ant-", "api03-"), () => random(93) + "AA"],
  ["Anthropic admin", "anthropic_key", key("sk-", "ant-", "admin01-"), () => random(93) + "AA"],
  ["Stripe live", "stripe_live_key", key("sk_", "live_"), () => random(99)],
  ["Stripe live, short", "stripe_live_key", key("sk_", "live_"), () => random(24)],
  ["Stripe test", "stripe_test_key", key("sk_", "test_"), () => random(24)],
  ["Stripe restricted live", "stripe_live_key", key("rk_", "live_"), () => random(24)],
  ["Stripe restricted test", "stripe_test_key", key("rk_", "test_"), () => random(24)],
  ["Stripe organization", "stripe_live_key", key("sk_", "org_", "live_"), () => random(60)],
  ["Supabase secret", "supabase_service_role", key("sb_", "secret_"), () => `${random(22)}_${random(8)}`],
  ["AWS", "aws_access_key", key("AK", "IA"), () => random(16, BASE32)],
  ["AWS temporary", "aws_access_key", key("AS", "IA"), () => random(15, BASE32) + "7"],
];

for (const [name, kind, prefix, makeBody] of prefixed) {
  test(`finds and masks: ${name}`, async () => {
    const body = makeBody();
    const raw = prefix + body;
    for (const source of [`x("${raw}")`, `{a:'${raw}'}`, `"A=1\\n${raw}\\nB"`, `Bearer ${raw}`, raw]) {
      const findings = await scan([source]);
      assert.equal(findings.length, 1, "one finding");
      assert.equal(findings[0].kind, kind);
      assert.equal(findings[0].category, "exposed_secret");
      assert.equal(findings[0].location, `${PAGE}app-0.js`);
      assert.ok(findings[0].detail.includes(`${prefix}${body.slice(0, 4)}****`), "masked form shown");
      assertHidden(findings, raw, body);
    }
  });
}

test("finds a value assigned to OPENAI_API_KEY without a known prefix", async () => {
  for (const raw of [generic(40), random(32, HEX), key("sk-", random(32))]) {
    for (const source of [
      `{NEXT_PUBLIC_OPENAI_API_KEY:"${raw}"}`,
      `process.env.OPENAI_API_KEY||"${raw}"`,
      `env["OPENAI_API_KEY"] = '${raw}'`,
      `"{\\"OPENAI_API_KEY\\":\\"${raw}\\"}"`,
      `OPENAI_API_KEY=${raw}\n`,
    ]) {
      const findings = await scan([source]);
      assert.deepEqual(findings.map((f) => f.kind), ["openai_key"], "one OpenAI finding");
      assertHidden(findings, raw, raw.replace(/^sk-/, ""));
    }
  }
});

test("ignores OPENAI_API_KEY without a real value", async () => {
  const findings = await scan([
    `a=process.env.OPENAI_API_KEY;b={OPENAI_API_KEY:"your-openai-api-key-here"}`,
    `OPENAI_API_KEY=configuredOnTheServerSide;OPENAI_API_KEY:"settings.openai.apiKey"`,
    `if(!OPENAI_API_KEY)throw Error("OPENAI_API_KEY: missing environment variable")`,
  ]);
  assert.deepEqual(findings, []);
});

test("finds a Supabase service-role JWT by its role", async () => {
  const raw = jwt({ iss: "supabase", ref: random(20, LOWER), role: "service_role", iat: 1, exp: 2e9 });
  const findings = await scan([`createClient(u,"${raw}")`]);
  assert.deepEqual(findings.map((f) => f.kind), ["supabase_service_role"]);
  assert.ok(findings[0].detail.includes(`${raw.slice(0, 7)}****`));
  assertHidden(findings, raw, raw.slice(3));
});

test("finds generic secrets by name and shows at most four characters", async () => {
  const cases: Array<[string, string]> = [
    ["paymentApiKey", generic(40)],
    ["STRIPE_WEBHOOK_SECRET", generic(32)],
    ["client_secret", random(40, HEX)],
    ["x-api-key", random(36, LOWER + DIGITS)],
    ["secretAccessKey", key(random(18), "/", random(12), "+", random(8))],
    ["access_token", generic(24)],
    ["apikey", generic(32)],
    ["token", generic(40)],
  ];
  for (const [name, raw] of cases) {
    for (const source of [`{"${name}":"${raw}"}`, `"{\\"${name}\\":\\"${raw}\\"}"`, `${name}&quot;:&quot;${raw}&quot;`]) {
      const findings = await scan([source]);
      assert.deepEqual(findings.map((f) => f.kind), ["generic_secret"], name);
      assert.ok(findings[0].subject.includes(name));
      assert.ok(findings[0].detail.includes(`${raw.slice(0, 4)}****`));
      assertHidden(findings, raw, raw);
    }
  }
});

test("finds nearly all random generic keys", async () => {
  let hits = 0;
  for (let i = 0; i < 500; i++) hits += (await scan([`apiSecret:"${random(32)}"`])).length;
  assert.ok(hits >= 450, `${hits} of 500`);
});

test("misses almost no keys with a known prefix", async () => {
  let hits = 0;
  for (let i = 0; i < 2000; i++) hits += (await scan([`"${key("sk_", "live_")}${random(24)}"`])).length;
  assert.ok(hits >= 1990, `${hits} of 2000`);
});

const harmless: Array<[string, () => string]> = [
  ["Supabase anon key", () => `supabaseKey="${jwt({ iss: "supabase", role: "anon" })}"`],
  ["signed-in user JWT", () => `authToken="${jwt({ role: "authenticated" })}"`],
  ["JWT that only mentions the role", () => `apiKey="${jwt({ role: "anon", note: "service_role" })}"`],
  ["malformed JWT", () => `apiKey="eyJ${random(30)}.eyJ${random(30)}.${random(30)}"`],
  ["Supabase publishable key", () => `apiKey="${key("sb_", "publishable_")}${random(22)}_${random(8)}"`],
  ["Stripe publishable live key", () => `stripeKey="${key("pk_", "live_")}${random(99)}"`],
  ["Stripe publishable test key", () => `apiKey:"${key("pk_", "test_")}${random(24)}"`],
  ["Firebase web key", () => `{apiKey:"${key("AI", "za")}${random(35)}"}`],
  ["Google Analytics id", () => `trackingKey="G-${random(10, BASE32)}";analyticsToken="UA-12345678-1"`],
  ["PostHog project key", () => `apiKey:"${key("ph", "c_")}${random(43)}"`],
  ["Datadog client token", () => `authToken:"pub${random(32, HEX)}"`],
  ["Segment write key", () => `writeKey:"${random(32)}"`],
  ["reCAPTCHA site key", () => `siteKey:"6L${random(38)}",apiKey:"6L${random(38)}"`],
  ["MD5, SHA-1 and SHA-256 hashes", () => [32, 40, 64].map((n) => `apiKey:"${random(n, HEX)}"`).join()],
  ["named hash", () => `tokenHash="${random(44)}";hashKey="${random(44)}"`],
  ["UUID", () => `apiKey="${uuid()}";clientSecret="${uuid()}"`],
  ["integrity string", () => `integrity="sha384-${random(64)}" key="sha256-${random(43)}="`],
  ["CSRF token", () => `csrfToken:"${random(43)}"`],
  ["push public key", () => `vapidKey:"${random(87)}",applicationServerKey:"${random(87)}"`],
  ["cache and storage keys", () => `cacheKey:"${random(32)}",storageKey:"${random(32)}"`],
  ["key ids", () => `tokenId:"${random(32)}",keyName:"${random(32)}"`],
  ["ordinary words", () => `keyboard="${random(32)}";monkey="${random(32)}";tokenizer="${random(32)}"`],
  ["readable identifiers", () => `authKey:"auth.refreshTokenStorageKeyV2",tokenKey:"getUserById2FromStore3"`],
  ["alphabet table", () => `privateKey="${BASE62}+/="`],
  ["file names", () => `apiKey:"static/chunks/${random(20)}.js"`],
  ["reference, not a value", () => `apiKey:process.env.SECRET_KEY,secret:config.secret,token:t`],
  ["string comparison", () => `if(apiKey==="${random(32)}"){}`],
  ["non-key sk- text", () => `class="sk-circle-fade-dot sk-proj-list-item-title-and-long-description-text"`],
  ["ASIA text", () => `"${key("AS", "IA", "PACIFICREGIONSSS")}"`],
  ["signed S3 link", () => `src="https://b.test/a.png?X-Amz-Credential=${key("AK", "IA")}${random(16, BASE32)}%2F2026"`],
  ["AWS id shape inside a longer string", () => `"${random(20)}${key("AK", "IA")}${random(16, BASE32)}${random(20)}"`],
  ["AWS documentation id", () => `"${key("AK", "IA", "IOSFODNN7", "EXAMPLE")}"`],
  [
    "placeholders",
    () =>
      [
        `"${key("sk_", "live_")}${"x".repeat(24)}"`,
        `"${key("sk_", "test_")}yourStripeKeyGoesHere1"`,
        `"${key("sk-", "ant-", "api03-")}${"A".repeat(95)}"`,
        `"${key("sb_", "secret_")}replace_me_with_your_key"`,
        `apiSecret:"insert-your-api-secret-123"`,
        `apiKey:"abcdefghijklmnop1234567890"`,
      ].join(";"),
  ],
];

for (const [name, source] of harmless) {
  test(`does not flag: ${name}`, async () => {
    // Several rounds, so a lucky random value can't hide a false alarm.
    for (let i = 0; i < 25; i++) {
      const findings = await scan([source()]);
      assert.deepEqual(findings.map((f) => `${f.kind} ${f.subject}`), []);
    }
  });
}

test("rejects names that don't end in a credential word", () => {
  for (const name of ["keydown", "hockey", "tokenCount", "secretary", "publicKey", "nextPageToken"]) {
    assert.equal(readSecretName(name), undefined, name);
  }
  for (const name of ["apiKey", "API_KEY", "APIKey", "myAppSecret", "auth_token_prod", "key"]) {
    assert.ok(readSecretName(name), name);
  }
});

test("reports a key once across scripts and counts the other places", async () => {
  const raw = key("sk_", "live_") + random(24);
  const findings = await scan([`a="${raw}";b="${raw}"`, `apiKey:"${raw}"`, `c('${raw}')`], `<i>${raw}</i>`);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "stripe_live_key");
  assert.match(findings[0].detail, /3 other places/);
});

test("reports a generic value once, and different keys separately", async () => {
  const [a, b] = [generic(32), generic(32)];
  const findings = await scan([`apiSecret:"${a}"`, `apiSecret:"${a}",otherToken:"${b}"`]);
  assert.equal(findings.length, 2);
});

test("points at the inline script rather than the page that holds it", async () => {
  const raw = key("sk_", "live_") + random(24);
  const script = `k="${raw}"`;
  const findings = await scan([{ url: `${PAGE}#inline-0`, body: script }], `<script>${script}</script>`);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].location, `${PAGE}#inline-0`);
  assert.doesNotMatch(findings[0].detail, /other place/);
});

test("finds a key that is only in the page", async () => {
  const raw = generic(32);
  const findings = await scan([], `<div data-api-key="${raw}"></div>`);
  assert.deepEqual(findings.map((f) => f.location), [PAGE]);
  assertHidden(findings, raw, raw);
});

test("keeps keys in a script's address out of the location", async () => {
  const raw = key("sk_", "live_") + random(24);
  for (const url of [`${PAGE}a.js?key=${raw}`, `${PAGE}${raw}/a.js`, `https://u:${raw}@site.test/a.js`]) {
    const findings = await scan([{ url, body: `"${raw}"` }]);
    assert.equal(findings.length, 1);
    assertHidden(findings, raw, raw.slice(8));
  }
});

test("returns nothing for empty input", async () => {
  assert.deepEqual(await scan(["", "var a=1"], ""), []);
});

test("stays fast on large and hostile scripts", async (t) => {
  const size = 5_000_000;
  const fill = (unit: string) => unit.repeat(Math.ceil(size / unit.length));
  const raw = key("sk_", "live_") + random(24);
  const inputs: Record<string, string> = {
    minified: fill(`function a(b,c){return b.key===c?{key:"x",token:d.token,apiKey:e}:null}var f="${random(60)}";`),
    "one long run": fill("a"),
    "repeated name": fill("key"),
    "repeated name and spaces": fill("secret     =     "),
    "repeated JWT start": fill("eyJ"),
    "separated JWT starts": fill("eyJabcdefghijk."),
    "repeated sk-": fill("sk-"),
    "repeated Anthropic prefix": fill(key("sk-", "ant-")),
    "unclosed values": fill(`apiKey:"${random(190)} `),
    backslashes: fill("key\\\\\\"),
  };
  for (const [name, body] of Object.entries(inputs)) {
    const started = performance.now();
    const findings = await scan([`${body};"${raw}"`]);
    const elapsed = performance.now() - started;
    t.diagnostic(`${name}: ${Math.round(elapsed)} ms for 5 MB`);
    assert.ok(findings.some((f) => f.kind === "stripe_live_key"), `${name}: key at the end found`);
    assert.ok(elapsed < 3000, `${name} took ${Math.round(elapsed)} ms`);
  }
});

test("caps the number of keys, so a page full of fake ones stays fast", async () => {
  const known = Array.from({ length: 40_000 }, () => `"${key("sk_", "live_")}${random(24)}"`);
  const named = Array.from({ length: 40_000 }, () => `apiSecret="${generic(30)}"`);
  const started = performance.now();
  const findings = await scan([[...named, ...known].join(";")]);
  const elapsed = performance.now() - started;
  assert.equal(findings.length, MAX_SECRETS);
  assert.ok(findings.every((f) => f.kind === "stripe_live_key"), "known formats come first");
  assert.ok(elapsed < 3000, `took ${Math.round(elapsed)} ms`);
});

// Appended at the end of the file, after every other test: this file's
// random() draws from one seeded counter shared across the whole run, so
// adding draws anywhere earlier would shift every later test's values.

const laterPrefixed: Array<[string, FindingKind, string, () => string]> = [
  ["GitHub classic PAT", "github_token", "ghp_", () => random(36)],
  ["GitHub OAuth", "github_token", "gho_", () => random(36)],
  ["GitHub app user", "github_token", "ghu_", () => random(36)],
  ["GitHub fine-grained PAT", "github_token", "github_pat_", () => random(22) + "_" + random(59)],
  [
    "Slack bot token",
    "slack_token",
    "xoxb-",
    () => random(12, DIGITS) + "-" + random(12, DIGITS) + "-" + random(24),
  ],
  [
    "Slack user token",
    "slack_token",
    "xoxp-",
    () => random(12, DIGITS) + "-" + random(12, DIGITS) + "-" + random(24),
  ],
];

for (const [name, kind, prefix, makeBody] of laterPrefixed) {
  test(`finds and masks: ${name}`, async () => {
    const body = makeBody();
    const raw = prefix + body;
    for (const source of [`x("${raw}")`, `{a:'${raw}'}`, `"A=1\\n${raw}\\nB"`, `Bearer ${raw}`, raw]) {
      const findings = await scan([source]);
      assert.equal(findings.length, 1, "one finding");
      assert.equal(findings[0].kind, kind);
      assert.equal(findings[0].category, "exposed_secret");
      assert.equal(findings[0].location, `${PAGE}app-0.js`);
      assert.ok(findings[0].detail.includes(`${prefix}${body.slice(0, 4)}****`), "masked form shown");
      assertHidden(findings, raw, body);
    }
  });
}

function pemBody(lines: number): string {
  return Array.from({ length: lines }, () => random(64, BASE62 + "+/")).join("\n");
}

test("finds a PEM-encoded private key, of any kind", async () => {
  for (const label of ["RSA PRIVATE KEY", "PRIVATE KEY", "EC PRIVATE KEY", "OPENSSH PRIVATE KEY"]) {
    const raw = `-----BEGIN ${label}-----\n${pemBody(4)}\n-----END ${label}-----`;
    const findings = await scan([raw]);
    assert.deepEqual(findings.map((f) => f.kind), ["private_key_pem"], label);
    assert.equal(findings[0].category, "exposed_secret");
    assert.ok(findings[0].detail.includes(`-----BEGIN ${label}-----`), "shows which kind, not the body");
    assertHidden(findings, raw, pemBody(1).slice(0, 20));
  }
});

test("a PEM block that never ends is not reported (so one attempt stays bounded)", async () => {
  const findings = await scan([`-----BEGIN PRIVATE KEY-----\n${pemBody(4)}`]);
  assert.deepEqual(findings, []);
});

test("a PEM block whose body is a placeholder is not reported", async () => {
  const findings = await scan([
    "-----BEGIN PRIVATE KEY-----\nyour-private-key-here\n-----END PRIVATE KEY-----",
  ]);
  assert.deepEqual(findings, []);
});

test("finds private keys whose body looks like a placeholder by chance", async () => {
  // Every OpenSSH key starts with this, including the run of A's.
  const openSsh = "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW";
  for (const [label, start] of [["OPENSSH PRIVATE KEY", openSsh], ["PRIVATE KEY", "MIIExxxxYOUR"]]) {
    const raw = `-----BEGIN ${label}-----\n${start}\n${pemBody(4)}\n-----END ${label}-----\n`;
    for (const source of [raw, JSON.stringify({ private_key: raw }), JSON.stringify(JSON.stringify(raw))]) {
      const findings = await scan([source]);
      assert.deepEqual(findings.map((f) => f.kind), ["private_key_pem"], label);
      assertHidden(findings, raw, start);
    }
  }
});

test("masked-out example keys are not reported", async () => {
  for (const body of ["MIIE" + "x".repeat(200), "MIIEvQIBADANBg...", "A".repeat(200)]) {
    assert.deepEqual(await scan([`-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`]), []);
  }
});

test("a page of unfinished or junk private keys can't tie up the scanner", async () => {
  for (const piece of [
    "-----BEGIN PRIVATE KEY-----\n",
    "-----BEGIN PRIVATE KEY-----" + "A".repeat(20_000),
    "-----BEGIN PRIVATE KEY-----" + "\\".repeat(19_000) + "-----END PRIVATE KEY-----",
  ]) {
    const page = piece.repeat(Math.ceil((5 * 1024 * 1024) / piece.length));
    const started = performance.now();
    assert.deepEqual(await scan([page]), []);
    const elapsed = performance.now() - started;
    assert.ok(elapsed < 3000, `took ${Math.round(elapsed)} ms`);
  }
});
