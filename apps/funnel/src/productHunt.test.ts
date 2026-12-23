import assert from "node:assert/strict";
import { test } from "node:test";
import { getTodaysProductHuntLaunches } from "./sources/productHunt";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const PH = "https://www.producthunt.com";

/** Fake Product Hunt: pages of posts, plus the redirects their website links follow. */
function fakeProductHunt(pages: { name: string; website: string }[][], redirects: Record<string, string> = {}) {
  const queries: { postedAfter: string; first: number; after: string | null }[] = [];
  const visited: string[] = [];
  const fake = (async (input: string | URL, init: RequestInit) => {
    const url = String(input);
    if (init.method === "POST") {
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer t0ken");
      const { variables } = JSON.parse(init.body as string);
      queries.push(variables);
      const index = Number(variables.after ?? 0);
      const hasNextPage = index + 1 < pages.length;
      return Response.json({
        data: {
          posts: {
            edges: pages[index].slice(0, variables.first).map((node) => ({ node })),
            pageInfo: { hasNextPage, endCursor: hasNextPage ? String(index + 1) : null },
          },
        },
      });
    }
    visited.push(url);
    if (redirects[url] === "throw") throw new Error("network down");
    const headers: Record<string, string> = redirects[url] ? { location: redirects[url] } : {};
    return new Response(null, { status: redirects[url] ? 302 : 403, headers });
  }) as typeof fetch;
  return { fake, queries, visited };
}

const get = (fake: typeof fetch, maxLaunches?: number) =>
  getTodaysProductHuntLaunches({ token: "t0ken", now: NOW, fetch: fake, maxLaunches });

test("reads every page and resolves links without visiting the founder's site", async () => {
  const { fake, queries, visited } = fakeProductHunt(
    [[{ name: "One", website: `${PH}/r/1` }], [{ name: "Two", website: `${PH}/r/2` }]],
    {
      [`${PH}/r/1`]: "https://one.example/app?ref=producthunt&utm_source=ph&plan=pro",
      [`${PH}/r/2`]: "/r/2b",
      [`${PH}/r/2b`]: "https://two.example/",
    },
  );
  assert.deepEqual(await get(fake), [
    { name: "One", url: "https://one.example/app?plan=pro" },
    { name: "Two", url: "https://two.example/" },
  ]);
  assert.deepEqual(queries.map((q) => q.after), [null, "1"]);
  assert.equal(queries[0].postedAfter, "2026-12-22T12:00:00.000Z");
  assert.ok(visited.every((url) => url.startsWith(PH)));
});

test("skips links that fail, loop, or have no site of their own", async (t) => {
  t.mock.method(console, "warn", () => {});
  const names = ["blocked", "down", "loop", "github", "script", "good"];
  const { fake } = fakeProductHunt(
    [names.map((name) => ({ name, website: `${PH}/r/${name}` }))],
    {
      [`${PH}/r/down`]: "throw",
      [`${PH}/r/loop`]: `${PH}/r/loop`,
      [`${PH}/r/github`]: "https://github.com/some/repo",
      [`${PH}/r/script`]: "javascript:alert(1)",
      [`${PH}/r/good`]: "https://good.example/",
    },
  );
  assert.deepEqual(await get(fake), [{ name: "good", url: "https://good.example/" }]);
});

test("stops at maxLaunches", async () => {
  const page = Array.from({ length: 20 }, (_, i) => ({ name: `App ${i}`, website: `https://app${i}.example/` }));
  const { fake, queries } = fakeProductHunt([page, page, page]);
  assert.equal((await get(fake, 25)).length, 25);
  assert.deepEqual(queries.map((q) => q.first), [20, 5]);
});

test("a missing token and API errors stop with a clear message", async () => {
  const reply = (res: Response) => (async () => res) as unknown as typeof fetch;
  await assert.rejects(getTodaysProductHuntLaunches({ token: "" }), /PRODUCT_HUNT_TOKEN/);
  await assert.rejects(
    get(reply(new Response("", { status: 429, headers: { "x-rate-limit-reset": "60" } }))),
    /resets in 60s/,
  );
  await assert.rejects(get(reply(new Response("", { status: 401 }))), /returned 401/);
  await assert.rejects(get(reply(Response.json({ errors: [{ message: "bad query" }] }))), /bad query/);
});
