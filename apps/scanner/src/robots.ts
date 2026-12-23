/** robots.txt parsing and matching (RFC 9309). Fetching lives in http.ts. */

interface Rule {
  allow: boolean;
  pattern: string;
}

export interface RobotsPolicy {
  rules: Rule[];
}

export const ALLOW_ALL: RobotsPolicy = { rules: [] };
export const DISALLOW_ALL: RobotsPolicy = { rules: [{ allow: false, pattern: "/" }] };

/** Keeps the rules that apply to `agent` (a product token such as "SecScan"). */
export function parseRobots(text: string, agent: string): RobotsPolicy {
  const token = agent.toLowerCase();
  const own: Rule[] = [];
  const wildcard: Rule[] = [];
  let ownGroupSeen = false;

  let agents: string[] = [];
  let inRules = false;

  for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const line = rawLine.split("#", 1)[0];
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (field === "user-agent") {
      // Consecutive user-agent lines share one group; one after a rule starts a new group.
      if (inRules) agents = [];
      inRules = false;
      const name = value === "*" ? "*" : (/^[a-z_-]+/i.exec(value)?.[0].toLowerCase() ?? "");
      agents.push(name);
      if (name === token) ownGroupSeen = true;
    } else if (field === "allow" || field === "disallow") {
      inRules = true;
      if (value === "") continue; // An empty rule matches nothing.
      const rule = { allow: field === "allow", pattern: normalize(value) };
      if (agents.includes(token)) own.push(rule);
      if (agents.includes("*")) wildcard.push(rule);
    }
  }
  return { rules: ownGroupSeen ? own : wildcard };
}

/** The longest matching rule wins; on a tie, allow wins. */
export function isAllowed(policy: RobotsPolicy, url: URL): boolean {
  if (url.pathname === "/robots.txt") return true;
  const path = normalize(url.pathname + url.search);
  let best: Rule | undefined;
  for (const rule of policy.rules) {
    const longer = !best || rule.pattern.length > best.pattern.length;
    const tieForAllow = best?.pattern.length === rule.pattern.length && rule.allow;
    if ((longer || tieForAllow) && matches(rule.pattern, path)) best = rule;
  }
  return best?.allow ?? true;
}

/** `*` matches anything, a final `$` anchors the end. No regex: the pattern is untrusted. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*");
  const first = parts[0];
  if (!path.startsWith(first)) return false;
  if (parts.length === 1) return !anchored || path.length === first.length;

  let position = first.length;
  const last = parts.length - 1;
  for (let i = 1; i < parts.length; i++) {
    if (i === last && anchored) {
      return path.length - parts[i].length >= position && path.endsWith(parts[i]);
    }
    const found = path.indexOf(parts[i], position);
    if (found < 0) return false;
    position = found + parts[i].length;
  }
  return true;
}

/** Makes equivalent percent-encodings compare equal. */
function normalize(value: string): string {
  return value
    .replace(/[^\x00-\x7f]+/g, (text) =>
      [...Buffer.from(text)].map((byte) => `%${byte.toString(16)}`).join(""),
    )
    .replace(/%[0-9a-f]{2}/gi, (escape) => {
      const char = String.fromCharCode(parseInt(escape.slice(1), 16));
      return /[A-Za-z0-9\-._~]/.test(char) ? char : escape.toUpperCase();
    });
}
