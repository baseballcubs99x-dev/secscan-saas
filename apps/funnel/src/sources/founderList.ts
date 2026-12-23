import { readFileSync } from "node:fs";
import { isEmailAddress } from "../send";
import type { Launch } from "./productHunt";

const COLUMNS = ["name", "url", "email"] as const;

/**
 * Founders who asked us to check their site, from a CSV file with the columns
 * name, url and email (a spreadsheet's "Download as CSV"). Throws a list of
 * every problem, so nobody is scanned until the whole file is right.
 */
export function loadFounderList(path: string): Launch[] {
  return parseFounderList(readFileSync(path, "utf8"));
}

export function parseFounderList(csv: string): Launch[] {
  const [header = [], ...rows] = parseCsv(csv);
  const at = COLUMNS.map((column) => header.findIndex((cell) => cell.trim().toLowerCase() === column));
  const missing = COLUMNS.filter((_, i) => at[i] < 0);
  if (missing.length > 0) {
    throw new Error(`The first row must have the columns name, url and email. Missing: ${missing.join(", ")}`);
  }

  const problems: string[] = [];
  const launches: Launch[] = [];
  rows.forEach((cells, i) => {
    if (cells.every((cell) => !cell.trim())) return;
    const [name, url, email] = at.map((column) => (cells[column] ?? "").trim());
    const row = `row ${i + 2}`;
    if (!name) problems.push(`${row}: no name`);
    if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) {
      problems.push(`${row}: ${JSON.stringify(url)} isn't a full address like https://their-app.com`);
    }
    if (!isEmailAddress(email)) problems.push(`${row}: ${JSON.stringify(email)} isn't an email address`);
    launches.push({ name, url, contactEmail: email, requested: true });
  });
  if (problems.length > 0) throw new Error(`Fix the founder list first:\n  ${problems.join("\n  ")}`);
  if (launches.length === 0) throw new Error("The founder list has no founders in it");
  return launches;
}

/** Rows of cells. Handles quoted cells, which may hold commas, quotes and line breaks. */
function parseCsv(csv: string): string[][] {
  const rows: string[][] = [[]];
  for (const [, quoted, plain, end] of csv.replace(/^\uFEFF/, "").matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows[rows.length - 1].push(quoted?.replaceAll('""', '"') ?? plain);
    if (end === "") break;
    if (end !== ",") rows.push([]);
  }
  return rows;
}
