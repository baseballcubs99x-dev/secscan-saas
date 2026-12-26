import type { FindingKind } from "../context";
import {
  isPlaceholder,
  isPublicValue,
  isUuid,
  looksIssued,
  looksLikeGenericSecret,
  readSecretName,
} from "./secretsFilters";

/** Holds a raw secret. Must never leave the secrets check. */
export interface SecretMatch {
  kind: FindingKind;
  /** Plain-words label, safe to show. */
  label: string;
  raw: string;
  masked: string;
}

const STARS = "********";

/** `prefix` must be the provider's fixed text, never part of the random body. */
function mask(raw: string, prefix: string): string {
  return raw.slice(0, prefix.length + 4) + STARS;
}

/*
 * Speed: every expression below begins with fixed text and uses only bounded,
 * un-nested repeats, so one attempt costs a small constant and the whole scan
 * is linear. START also stops a new attempt inside a run already looked at.
 * It accepts a key straight after an escaped line break (`\nsk_live_...`).
 */
const START = String.raw`(?:(?<![A-Za-z0-9_-])|(?<=\\[nrt]))`;
const QUOTE = "(?:\\\\{0,3}[\"'`]|&quot;|&#34;|&#39;)";
const ASSIGN = String.raw`${QUOTE}?\]?\s{0,5}(?:=|:|\|\||\?\?)\s{0,5}`;

interface KnownPattern {
  regex: RegExp;
  /** Turns a match into a finding, or undefined when it isn't a real secret. */
  read(match: RegExpExecArray, text: string): SecretMatch | undefined;
}

const KNOWN: KnownPattern[] = [
  {
    // sk-ant-api03-..., sk-ant-admin01-..., sk-ant-oat01-...
    regex: new RegExp(`${START}(sk-ant-(?:[a-z]{2,10}\\d{2}-)?)([A-Za-z0-9_-]{20,250})(?![A-Za-z0-9_-])`, "g"),
    read: ([raw, prefix, body]) =>
      looksIssued(body)
        ? { kind: "anthropic_key", label: "Anthropic API key", raw, masked: mask(raw, prefix) }
        : undefined,
  },
  {
    regex: new RegExp(
      `${START}(sk-(?:proj|svcacct|admin|None)-)([A-Za-z0-9_-]{40,250})(?![A-Za-z0-9_-])`,
      "g",
    ),
    read: ([raw, prefix, body]) => (looksIssued(body) ? openAi(raw, prefix) : undefined),
  },
  {
    // Older keys: sk- and exactly 48 characters.
    regex: new RegExp(`${START}(sk-)([A-Za-z0-9]{48})(?![A-Za-z0-9_-])`, "g"),
    read: ([raw, prefix, body]) => (looksIssued(body) ? openAi(raw, prefix) : undefined),
  },
  {
    regex: new RegExp(`${START}((sk_org|sk|rk)_(live|test)_)([A-Za-z0-9]{16,250})(?![A-Za-z0-9])`, "g"),
    read: ([raw, prefix, type, mode, body]) => {
      if (!looksIssued(body)) return undefined;
      const name = { sk: "secret", rk: "restricted", sk_org: "organization" }[type];
      return {
        kind: mode === "live" ? "stripe_live_key" : "stripe_test_key",
        label: `Stripe ${mode} ${name} key`,
        raw,
        masked: mask(raw, prefix),
      };
    },
  },
  {
    regex: new RegExp(`${START}(sb_secret_)([A-Za-z0-9_-]{20,250})(?![A-Za-z0-9_-])`, "g"),
    read: ([raw, prefix, body]) =>
      looksIssued(body)
        ? { kind: "supabase_service_role", label: "Supabase secret key", raw, masked: mask(raw, prefix) }
        : undefined,
  },
  {
    regex: new RegExp(
      `${START}eyJ[A-Za-z0-9_-]{10,1000}\\.(eyJ[A-Za-z0-9_-]{10,4000})\\.[A-Za-z0-9_-]{10,1000}`,
      "g",
    ),
    read: ([raw, payload]) =>
      jwtRole(payload) === "service_role"
        ? {
            kind: "supabase_service_role",
            label: "Supabase service-role key",
            raw,
            masked: mask(raw, "eyJ"),
          }
        : undefined,
  },
  {
    // AKIA: long-term key id. ASIA: temporary key id.
    regex: /(?:(?<![A-Za-z0-9+/_-])|(?<=\\[nrt]))(AKIA|ASIA)([A-Z2-7]{16})(?![A-Za-z0-9+_-])/g,
    read: (match, text) => {
      const [raw, prefix, body] = match;
      if (isPlaceholder(body) || new Set(body).size < 6) return undefined;
      if (prefix === "ASIA" && !/\d/.test(body)) return undefined; // "ASIAPACIFIC..."
      // Signed S3 links carry the key id by design.
      const before = text.slice(Math.max(0, match.index - 24), match.index);
      if (/(?:Credential|AWSAccessKeyId)(?:=|%3D)$/i.test(before)) return undefined;
      return { kind: "aws_access_key", label: "AWS access key ID", raw, masked: mask(raw, prefix) };
    },
  },
  {
    // Classic PATs (ghp_), OAuth (gho_), app user (ghu_), server (ghs_), refresh (ghr_):
    // fixed-length. Fine-grained PATs (github_pat_) are longer and self-delimited
    // by an underscore before the random part, same shape as sk_org_live_ above.
    regex: new RegExp(
      `${START}(gh[oprsu]_)([A-Za-z0-9]{36,255})(?![A-Za-z0-9_-])|${START}(github_pat_)([A-Za-z0-9_]{20,255})(?![A-Za-z0-9_-])`,
      "g",
    ),
    read: (match) => {
      const [raw, prefix1, body1, prefix2, body2] = match;
      const [prefix, body] = prefix1 ? [prefix1, body1] : [prefix2, body2];
      return looksIssued(body)
        ? { kind: "github_token", label: "GitHub token", raw, masked: mask(raw, prefix) }
        : undefined;
    },
  },
  {
    // Bot (xoxb-), user (xoxp-), app-level (xoxa-/xapp-), refresh (xoxr-) tokens.
    // Segments are digits and a random suffix, joined by hyphens Slack itself puts there.
    regex: new RegExp(`${START}(xox[abpr]-|xapp-)([A-Za-z0-9-]{10,255})(?![A-Za-z0-9-])`, "g"),
    read: ([raw, prefix, body]) =>
      looksIssued(body.replace(/-/g, ""))
        ? { kind: "slack_token", label: "Slack token", raw, masked: mask(raw, prefix) }
        : undefined,
  },
];

/**
 * A PEM-encoded private key block. Unlike the patterns above, its body is
 * base64 wrapped across lines, not a single quoted token, so it needs its
 * own shape rather than fitting ASSIGN/QUOTE. The body stops at the next
 * BEGIN: without that, a page of BEGINs with no END takes many seconds, and
 * the scan's own time limit can't interrupt a regular expression.
 */
const PEM_BLOCK =
  /-----BEGIN ([A-Z0-9 ]{0,30}PRIVATE KEY)-----((?:(?!-----BEGIN)[\s\S]){1,20000}?)-----END \1-----/g;

/**
 * Whether a block holds real base64. The placeholder words used for other keys
 * don't work here: a long random body can contain `xxxx` by chance, and every
 * OpenSSH key has a run of A's.
 */
function isPemBody(body: string): boolean {
  const base64 = body
    .replace(/(?:Proc-Type|DEK-Info): [^\n\\]*/g, "")
    // Line breaks, real or escaped, and the quotes of a string split over lines.
    // One backslash at a time: `\\+` here is slow on a long run of them.
    .replace(/\\[nrt]|[\s"'`\\,]/g, "");
  return /^[A-Za-z0-9+/]{56,}={0,2}\+?$/.test(base64) && !/x{8}/i.test(base64) && new Set(base64).size >= 20;
}

export function findPemKeys(text: string): SecretMatch[] {
  const found: SecretMatch[] = [];
  for (const match of text.matchAll(PEM_BLOCK)) {
    const [raw, label, body] = match;
    if (!isPemBody(body)) continue;
    found.push({
      kind: "private_key_pem",
      label: `${label.replace(/\s*PRIVATE KEY$/, "") || "Private"} key`.trim() + " (PEM)",
      raw,
      masked: `-----BEGIN ${label}-----${STARS}-----END ${label}-----`,
    });
  }
  return found;
}

function openAi(raw: string, prefix: string): SecretMatch {
  return { kind: "openai_key", label: "OpenAI API key", raw, masked: mask(raw, prefix) };
}

function jwtRole(payload: string): unknown {
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return claims && typeof claims === "object" ? (claims as { role?: unknown }).role : undefined;
  } catch {
    return undefined;
  }
}

/** Keys whose own format identifies them. */
export function findKnownKeys(text: string): SecretMatch[] {
  const found: SecretMatch[] = [];
  for (const { regex, read } of KNOWN) {
    for (const match of text.matchAll(regex)) {
      const secret = read(match, text);
      if (secret) found.push(secret);
    }
  }
  return found;
}

const OPENAI_ASSIGNMENT = new RegExp(
  `OPENAI_API_KEY${ASSIGN}(?:${QUOTE}([\\w.~+/=-]{16,250})${QUOTE}|([\\w-]{20,250})(?![\\w.(\\[-]))`,
  "g",
);

const NAMED_VALUE = new RegExp(
  `(?:key|secret|token)[\\w-]{0,20}${ASSIGN}${QUOTE}([\\w.~+/=-]{20,200})${QUOTE}`,
  "gi",
);
const NAME_LOOKBACK = 60;
const NAME_SHOWN = 40;

/** Values identified only by the name they are assigned to. */
export function findNamedSecrets(text: string): SecretMatch[] {
  const found: SecretMatch[] = [];

  for (const match of text.matchAll(OPENAI_ASSIGNMENT)) {
    const raw = match[1] ?? match[2];
    if (isPublicValue(raw) || isUuid(raw) || !looksIssued(raw)) continue;
    found.push({
      kind: "openai_key",
      label: "OpenAI API key",
      raw,
      masked: raw.startsWith("sk-") ? mask(raw, "sk-") : mask(raw, ""),
    });
  }

  for (const match of text.matchAll(NAMED_VALUE)) {
    const raw = match[1];
    const before = text.slice(Math.max(0, match.index - NAME_LOOKBACK), match.index);
    const name = before.match(/[\w$-]*$/)![0] + match[0].match(/^[\w-]+/)![0];
    const meaning = readSecretName(name);
    if (!meaning || !looksLikeGenericSecret(raw, meaning)) continue;
    found.push({
      kind: "generic_secret",
      label: name.length <= NAME_SHOWN ? `Value named "${name}"` : "Secret-looking value",
      raw,
      masked: mask(raw, ""),
    });
  }

  return found;
}
