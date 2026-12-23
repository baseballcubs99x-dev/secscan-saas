import { existsSync } from "node:fs";
import { join } from "node:path";
import { runFunnel } from "./pipeline";
import { reportSaver } from "./report";
import { passiveScan } from "./scan";
import { Ledger, printEmail } from "./send";
import { sampleLaunches, sampleScan } from "./sources/sample";

/**
 * Dry run: sample launches and the mock report, with emails printed instead of
 * sent. It makes no network requests, unless you pass --save-reports to save
 * the reports in apps/web and get working links, or --scan <url> to really scan
 * one site of your own. See "Going live" in the README for what to swap in.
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

  const scanUrl = ownSiteToScan(process.argv);
  const results = await runFunnel({
    launches: scanUrl
      ? [{ name: new URL(scanUrl).hostname, url: scanUrl, contactEmail: "you@example.com" }]
      : sampleLaunches,
    scan: scanUrl ? passiveScan : sampleScan,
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

/** The address after --scan, or undefined when the flag isn't used. */
function ownSiteToScan(args: string[]): string | undefined {
  const at = args.indexOf("--scan");
  if (at < 0) return undefined;
  const url = args[at + 1];
  if (!url || !/^https?:\/\//.test(url) || !URL.canParse(url)) {
    throw new Error("--scan needs a full address, like --scan https://your-site.com");
  }
  return url;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
