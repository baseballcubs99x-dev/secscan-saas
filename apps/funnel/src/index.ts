import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { runFunnel } from "./pipeline";
import { reportSaver } from "./report";
import { passiveScan } from "./scan";
import { Ledger, printEmail } from "./send";
import { loadFounderList } from "./sources/founderList";
import type { Launch } from "./sources/productHunt";
import { sampleLaunches, sampleScan } from "./sources/sample";

/**
 * Dry run: sample launches and the mock report, with emails printed instead of
 * sent. It makes no network requests, unless you pass --save-reports to save
 * the reports in apps/web and get working links, --scan <url> to really scan one
 * site of your own, or --list <file.csv> to scan founders who asked for it. See
 * "Going live" in the README for what to swap in.
 */
async function main() {
  const envFile = join(__dirname, "../../../.env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const maxPerHour = Number(process.env.FUNNEL_MAX_EMAILS_PER_HOUR || 10);
  if (!Number.isInteger(maxPerHour) || maxPerHour < 1) {
    throw new Error("FUNNEL_MAX_EMAILS_PER_HOUR must be a whole number of at least 1");
  }

  const reportLink = process.argv.includes("--save-reports")
    ? reportSaver({
        webBaseUrl: process.env.FUNNEL_WEB_BASE_URL || "http://localhost:3000",
        secret: process.env.FUNNEL_INTERNAL_SECRET ?? "",
      })
    : async () => "http://localhost:3000/scan/SAMPLE-ID";

  const realLaunches = launchesToScan(process.argv);
  const results = await runFunnel({
    launches: realLaunches ?? sampleLaunches,
    scan: realLaunches ? passiveScan : sampleScan,
    reportLink,
    send: printEmail,
    ledger: new Ledger(),
    maxPerHour,
    postalAddress: process.env.FUNNEL_POSTAL_ADDRESS || "[FUNNEL_POSTAL_ADDRESS not set]",
  });

  console.log("Summary (dry run, nothing was sent)");
  for (const { launch, outcome, error } of results) {
    const label = outcome === "emailed" ? "would email" : outcome;
    console.log(`  ${launch.name}: ${label}${error ? ` (${error})` : ""}`);
  }
}

/** What to really scan, from --list or --scan. Undefined without either flag. */
function launchesToScan(args: string[]): Launch[] | undefined {
  const valueOf = (flag: string) => (args.includes(flag) ? (args[args.indexOf(flag) + 1] ?? "") : undefined);

  const list = valueOf("--list");
  if (list !== undefined) {
    if (!list || list.startsWith("--")) throw new Error("--list needs a file, like --list .data/founders.csv");
    // npm runs this in apps/funnel, but INIT_CWD is the folder the person typed the command in.
    const path = [process.env.INIT_CWD ?? "", ""].map((base) => resolve(base, list)).find(existsSync);
    if (!path) throw new Error(`Can't find ${list}`);
    return loadFounderList(path);
  }

  const url = valueOf("--scan");
  if (url === undefined) return undefined;
  if (!/^https?:\/\//.test(url) || !URL.canParse(url)) {
    throw new Error("--scan needs a full address, like --scan https://your-site.com");
  }
  return [{ name: new URL(url).hostname, url, contactEmail: "you@example.com" }];
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
