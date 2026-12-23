import { existsSync } from "node:fs";
import { join } from "node:path";
import { runFunnel } from "./pipeline";
import { reportSaver } from "./report";
import { Ledger, printEmail } from "./send";
import { sampleLaunches, sampleScan } from "./sources/sample";

/**
 * Dry run: sample launches and the mock report, with emails printed instead of
 * sent. It makes no network requests, unless you pass --save-reports to save
 * the sample reports in apps/web and get working links. See "Going live" in the
 * README for what to swap in.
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

  const results = await runFunnel({
    launches: sampleLaunches,
    scan: sampleScan,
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

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
