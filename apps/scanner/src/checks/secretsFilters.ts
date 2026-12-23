/**
 * Decides whether a string looks like a real credential, and whether a
 * variable name suggests one. When in doubt these say no: a false alarm in a
 * paid report costs more than a missed generic match.
 */

const PLACEHOLDER =
  /your|example|placeholder|change_?-?me|replace|dummy|sample|insert|redacted|secret_?-?here|key_?-?here|x{4}|\*{3}|(.)\1{5}|abcdefgh|12345678|01234567/i;

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const HEX = /^(?:0x)?[0-9a-f]+$/i;

/** Values that providers design to be public, or that aren't credentials. */
const PUBLIC_VALUE = [
  /^pk[_.-]/, // Stripe, Clerk, Mapbox
  /^sb_publishable_/,
  /^AIza/, // Firebase and Google browser keys
  /^eyJ/, // JWTs and base64 JSON; service-role JWTs have their own rule
  /^phc_/, // PostHog project key
  /^pub[0-9a-f]{32}$/, // Datadog client token
  /^(?:G|GT|GTM|UA|AW|DC)-[A-Z0-9-]+$/, // Google analytics and tag ids
  /^ca-pub-/,
  /^sha(?:1|256|384|512)-/i, // integrity strings
  /\.[a-z]{2,5}$/, // file and host names
];

export function isPlaceholder(value: string): boolean {
  return PLACEHOLDER.test(value);
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function isPublicValue(value: string): boolean {
  return PUBLIC_VALUE.some((pattern) => pattern.test(value));
}

/** Shannon entropy in bits per character. */
export function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const share = count / value.length;
    bits -= share * Math.log2(share);
  }
  return bits;
}

/** Shares of letters in readable words, and of digits, ignoring punctuation. */
function makeUp(value: string): { words: number; digits: number } {
  const letters = value.replace(/[^A-Za-z0-9]/g, "");
  if (letters.length === 0) return { words: 1, digits: 0 };
  const inWords = (letters.match(/[A-Z][a-z]+|[a-z]{2,}/g) ?? []).join("").length;
  const digits = letters.replace(/[^0-9]/g, "").length;
  return { words: inWords / letters.length, digits: digits / letters.length };
}

/** Loose test, for values whose prefix or name already identifies them. */
export function looksIssued(value: string): boolean {
  const { words, digits } = makeUp(value);
  return (
    !isPlaceholder(value) &&
    !(words > 0.9 && digits === 0) && // text such as `myStripeKeyGoesHere`
    new Set(value).size >= 7 &&
    (/\d/.test(value) || (/[a-z]/.test(value) && /[A-Z]/.test(value)))
  );
}

/** Strict test, for values identified only by the name next to them. */
export function looksLikeGenericSecret(value: string, name: SecretName): boolean {
  if (isPublicValue(value) || isUuid(value) || !looksIssued(value)) return false;
  // Readable identifiers such as `auth.tokenStorageKey2`.
  const { words, digits } = makeUp(value);
  if (words > 0.75 && digits < 0.15) return false;
  // Site and secret reCAPTCHA keys look the same; only the name tells them apart.
  if (/^6L[\w-]{38}$/.test(value) && !name.saysSecret) return false;
  // Every character different: an alphabet table, not a key.
  if (value.length >= 40 && new Set(value).size === value.length) return false;
  if (HEX.test(value)) {
    // Hashes and public project ids are hex too, so the name must say "secret".
    return name.saysSecret && value.length >= 32 && entropy(value) >= 3;
  }
  if (!/[a-z]/.test(value) || !/\d/.test(value)) return false;
  if (name.bare) return value.length >= 32 && entropy(value) >= 4.2;
  return entropy(value) >= (value.length >= 32 ? 4 : 3.6);
}

export interface SecretName {
  /** Just `key`, `secret` or `token`, which says little by itself. */
  bare: boolean;
  saysSecret: boolean;
}

const CREDENTIAL_WORD =
  /^(?:(?:api|access|secret|private|auth|client|service|app|encryption|signing|bearer)*(?:key|secret|token)s?)$/;
const TRAILING_WORD = /^(?:value|val|prod|production|live|dev|default|base64|v?\d+)$/;

/** Name parts that mark a public value, a lookup key or a visitor's own token. */
const PUBLIC_WORDS = new Set(
  (
    "public publishable pub anon anonymous site vapid client csrf xsrf nonce hash integrity checksum digest " +
    "cache query storage store object file image primary foreign partition sort route i18n translation locale " +
    "idempotency license licence write search tracking analytics measurement page cursor continuation session " +
    "visitor request design react row column index"
  ).split(" "),
);

/** Reads a variable or property name; undefined when it doesn't suggest a credential. */
export function readSecretName(name: string): SecretName | undefined {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  while (words.length > 1 && TRAILING_WORD.test(words[words.length - 1])) words.pop();

  const last = words[words.length - 1];
  if (last === undefined || !CREDENTIAL_WORD.test(last)) return undefined;

  const saysSecret = words.some((word) => word.includes("secret"));
  const joined = words.join("");
  const isPublic =
    words.some((word) => PUBLIC_WORDS.has(word) && !(word === "client" && saysSecret)) ||
    /applicationserver|^client(?:key|token)/.test(joined);
  if (isPublic) return undefined;

  return { bare: words.length === 1 && /^(?:key|secret|token)s?$/.test(last), saysSecret };
}
