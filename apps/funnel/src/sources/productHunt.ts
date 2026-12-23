export interface Launch {
  name: string;
  url: string;
  /** Public address for the founder, if we have one. */
  contactEmail?: string;
  /** They asked for this check, so they get their results even if we find nothing. */
  requested?: boolean;
}

const ENDPOINT = "https://api.producthunt.com/v2/api/graphql";
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 20;
const TIMEOUT_MS = 15_000;

/** Launches that link here have no site of their own for us to check. */
const PLATFORM_HOSTS = new Set([
  "github.com",
  "apps.apple.com",
  "play.google.com",
  "chromewebstore.google.com",
]);

const QUERY = `
  query Launches($postedAfter: DateTime!, $first: Int!, $after: String) {
    posts(order: RANKING, postedAfter: $postedAfter, first: $first, after: $after) {
      edges { node { name website } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

interface Post {
  name: string;
  website: string;
}

interface PostsPage {
  edges: { node: Post }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

export interface ProductHuntOptions {
  token: string;
  /** Highest-ranked launches come first, so this keeps the most visible ones. */
  maxLaunches?: number;
  now?: number;
  fetch?: typeof fetch;
}

/**
 * Launches from the last 24 hours, from Product Hunt's public API.
 *
 * Their docs don't allow commercial use of the API without permission, so
 * don't connect this in index.ts until we have it. See the README.
 */
export async function getTodaysProductHuntLaunches({
  token,
  maxLaunches = 50,
  now = Date.now(),
  fetch: fetchFn = fetch,
}: ProductHuntOptions): Promise<Launch[]> {
  if (!token) throw new Error("PRODUCT_HUNT_TOKEN is not set");

  const postedAfter = new Date(now - DAY_MS).toISOString();
  const posts: Post[] = [];
  let after: string | null = null;
  do {
    const first = Math.min(PAGE_SIZE, maxLaunches - posts.length);
    const page: PostsPage = await fetchPage(fetchFn, token, { postedAfter, first, after });
    posts.push(...page.edges.map((edge) => edge.node));
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after && posts.length < maxLaunches);

  const launches: Launch[] = [];
  for (const post of posts) {
    const url = await resolveWebsite(fetchFn, post.website);
    if (url) launches.push({ name: post.name, url });
    else console.warn(`Product Hunt: skipped ${JSON.stringify(post.name)}, no website of its own found`);
  }
  return launches;
}

async function fetchPage(
  fetchFn: typeof fetch,
  token: string,
  variables: { postedAfter: string; first: number; after: string | null },
): Promise<PostsPage> {
  const res = await fetchFn(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query: QUERY, variables }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 429) {
    const reset = res.headers.get("x-rate-limit-reset");
    throw new Error(`Product Hunt rate limit reached${reset ? `, resets in ${reset}s` : ""}`);
  }
  if (!res.ok) throw new Error(`Product Hunt API returned ${res.status}`);

  // GraphQL reports errors in the body of a 200 response.
  const body = (await res.json()) as { data?: { posts?: PostsPage }; errors?: unknown };
  if (body.errors || !body.data?.posts) {
    throw new Error(`Product Hunt API error: ${JSON.stringify(body.errors ?? body)}`);
  }
  return body.data.posts;
}

/**
 * `website` is a producthunt.com link that redirects to the real site. Follow
 * it only as far as Product Hunt itself, so we never request the founder's site.
 */
async function resolveWebsite(fetchFn: typeof fetch, website: string): Promise<string | null> {
  try {
    let url = new URL(website);
    for (let hops = 0; isProductHunt(url); hops++) {
      if (hops === 5) return null;
      const res = await fetchFn(url, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const location = res.headers.get("location");
      if (!location) return null;
      url = new URL(location, url);
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (PLATFORM_HOSTS.has(url.hostname.replace(/^www\./, ""))) return null;

    // Drop referral tags, so the email shows a clean link.
    for (const key of [...url.searchParams.keys()]) {
      if (key === "ref" || key.startsWith("utm_")) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return null; // One bad link shouldn't lose the other launches.
  }
}

const isProductHunt = (url: URL) =>
  url.hostname === "producthunt.com" || url.hostname.endsWith(".producthunt.com");
