import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteAccountScans } from "./deleteScans";

type Row = { id: string; user_id: string | null; verified_by: string | null };
type Db = Parameters<typeof deleteAccountScans>[0];

/** Just enough of Supabase to run the queries on a list; like SQL, neq never matches null. */
function fakeDb(rows: Row[], failOn?: "update" | "delete") {
  const db = { rows };
  const query = (kind: "update" | "delete", apply: (row: Row) => Row | null) => {
    const filters: ((row: Row) => boolean)[] = [];
    const q = {
      eq: (key: keyof Row, value: string) => (filters.push((r) => r[key] === value), q),
      neq: (key: keyof Row, value: string) => (filters.push((r) => r[key] !== null && r[key] !== value), q),
      is: (key: keyof Row, value: null) => (filters.push((r) => r[key] === value), q),
      then: (resolve: (result: { error: { message: string } | null }) => void) => {
        if (kind === failOn) return resolve({ error: { message: "database is down" } });
        db.rows = db.rows.flatMap((r) => (filters.every((f) => f(r)) ? (apply(r) ?? []) : r));
        resolve({ error: null });
      },
    };
    return q;
  };
  const client = {
    from: () => ({
      update: (values: Partial<Row>) => query("update", (r) => ({ ...r, ...values })),
      delete: () => query("delete", () => null),
    }),
  } as unknown as Db;
  return { db, client };
}

test("deletes the account's scans, but keeps one another customer verified", async () => {
  const { db, client } = fakeDb([
    { id: "mine", user_id: "me", verified_by: null },
    { id: "mine, verified by me", user_id: "me", verified_by: "me" },
    { id: "made before signing in, verified by me", user_id: null, verified_by: "me" },
    { id: "mine, verified by them", user_id: "me", verified_by: "them" },
    { id: "theirs, verified by me", user_id: "them", verified_by: "me" },
    { id: "nobody's", user_id: null, verified_by: null },
  ]);
  await deleteAccountScans(client, "me");
  assert.deepEqual(db.rows, [
    { id: "mine, verified by them", user_id: null, verified_by: "them" },
    { id: "theirs, verified by me", user_id: "them", verified_by: "me" },
    { id: "nobody's", user_id: null, verified_by: null },
  ]);
});

test("a failed step throws; nothing is deleted if keeping the other customer's scan failed", async () => {
  const rows: Row[] = [{ id: "mine, verified by them", user_id: "me", verified_by: "them" }];
  const { db, client } = fakeDb(rows, "update");
  await assert.rejects(deleteAccountScans(client, "me"), /database is down/);
  assert.deepEqual(db.rows, rows);
  await assert.rejects(deleteAccountScans(fakeDb(rows, "delete").client, "me"), /database is down/);
});
