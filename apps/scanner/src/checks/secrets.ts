import type { Check, RawFinding } from "../context";
import { findKnownKeys, findNamedSecrets, type SecretMatch } from "./secretsPatterns";

/**
 * Most distinct keys one scan reports. Real sites leak a handful; without a cap
 * a hostile page full of fake keys could tie up the server for minutes.
 */
export const MAX_SECRETS = 100;

interface Source {
  url: string;
  body: string;
}

/**
 * Finds secret keys in the page and its scripts. Makes no network requests.
 * Raw values stay inside this function; findings only carry the masked form.
 */
export const checkSecrets: Check = async (ctx) => {
  // Scripts first: an inline script is also in the page, and its own location
  // is the more useful one.
  const sources: Source[] = [...ctx.bundles, { url: ctx.page.url, body: ctx.page.body }];

  const found = new Map<string, { secret: SecretMatch; places: Set<string> }>();
  const add = (secret: SecretMatch, place: string) => {
    const entry = found.get(secret.raw);
    if (entry) entry.places.add(place);
    else if (found.size < MAX_SECRETS) found.set(secret.raw, { secret, places: new Set([place]) });
  };

  for (const { url, body } of sources) {
    for (const secret of findKnownKeys(body)) add(secret, url);
  }
  // Known formats win: don't report the same value again under its name.
  const known = [...found.keys()];
  for (const { url, body } of sources) {
    for (const secret of findNamedSecrets(body)) {
      if (!known.some((raw) => raw.includes(secret.raw) || secret.raw.includes(raw))) {
        add(secret, url);
      }
    }
  }

  const raws = [...found.keys()];
  return [...found.values()].map(({ secret, places }): RawFinding => {
    const urls = [...places];
    // The page repeats its inline scripts, so it isn't a second place.
    const inline = urls.some((url) => url.startsWith(`${ctx.page.url}#inline-`));
    const others = urls.filter((url) => !(inline && url === ctx.page.url)).length - 1;
    const repeats =
      others > 0 ? ` It also appears in ${others} other ${others === 1 ? "place" : "places"}.` : "";
    return {
      kind: secret.kind,
      category: "exposed_secret",
      subject: withoutSecrets(secret.label, raws),
      detail: `${withoutSecrets(secret.label, raws)} ${secret.masked} is readable in the site's public code.${repeats}`,
      location: withoutSecrets(publicLocation(urls[0]), raws),
    };
  });
};

/** Drops the query string and any login from a URL; both can hold secrets. */
function publicLocation(url: string): string {
  try {
    const { protocol, host, pathname, hash } = new URL(url);
    return `${protocol}//${host}${pathname}${/^#inline-\d+$/.test(hash) ? hash : ""}`;
  } catch {
    return "";
  }
}

function withoutSecrets(text: string, raws: string[]): string {
  return raws.reduce((result, raw) => result.replaceAll(raw, "[hidden]"), text);
}
